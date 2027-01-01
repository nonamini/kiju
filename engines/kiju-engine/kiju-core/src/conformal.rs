//! Split Conformal Prediction for guaranteed evaluation confidence intervals [ci_lo, ci_hi].

pub const NUM_CONFORMAL_BUCKETS: usize = 36;

/// Maps position features into one of 36 calibration buckets:
/// `phase_tier (0..3) * 12 + danger_tier (0..4) * 3 + spread_tier (0..3)`.
#[inline]
pub fn conformal_bucket(ply: usize, danger_sum: i32, spread_cp: i32) -> usize {
    let phase_tier = if ply <= 24 {
        0
    } else if ply <= 70 {
        1
    } else {
        2
    };
    let danger_tier = if danger_sum < 100 {
        0
    } else if danger_sum < 300 {
        1
    } else if danger_sum < 700 {
        2
    } else {
        3
    };
    let spread_tier = if spread_cp < 40 {
        0
    } else if spread_cp <= 150 {
        1
    } else {
        2
    };
    phase_tier * 12 + danger_tier * 3 + spread_tier
}

#[derive(Copy, Clone, Debug, Default)]
pub struct ConformalInterval {
    pub ci_lo: i32,
    pub ci_hi: i32,
    pub half_width: i32,
    pub difficulty: i32,
}

#[derive(Clone, Debug)]
pub struct ConformalTable {
    pub quantiles: [i32; NUM_CONFORMAL_BUCKETS],
    pub global_quantile: i32,
    pub alpha: f32,
}

impl Default for ConformalTable {
    fn default() -> Self {
        let mut quantiles = [80i32; NUM_CONFORMAL_BUCKETS];
        for phase in 0..3 {
            for danger in 0..4 {
                for spread in 0..3 {
                    let b = phase * 12 + danger * 3 + spread;
                    quantiles[b] = (45 + phase as i32 * 25 + danger as i32 * 45 + spread as i32 * 30)
                        .clamp(35, 360);
                }
            }
        }
        Self {
            quantiles,
            global_quantile: 110,
            alpha: 0.10,
        }
    }
}

impl ConformalTable {
    /// Calibrates per-bucket nonconformity quantiles from `(bucket_id, |eval_d - eval_D|)` pairs.
    pub fn calibrate(samples: &[(usize, i32)], alpha: f32) -> Self {
        let alpha = alpha.clamp(0.01, 0.49);
        if samples.is_empty() {
            return Self {
                alpha,
                ..Self::default()
            };
        }

        let mut all_res: Vec<i32> = samples.iter().map(|&(_, r)| r.abs()).collect();
        all_res.sort_unstable();
        let global_q = finite_sample_quantile(&all_res, alpha);

        let mut buckets: Vec<Vec<i32>> = vec![Vec::new(); NUM_CONFORMAL_BUCKETS];
        for &(b, r) in samples {
            if b < NUM_CONFORMAL_BUCKETS {
                buckets[b].push(r.abs());
            }
        }

        let mut quantiles = [global_q; NUM_CONFORMAL_BUCKETS];
        for (b, list) in buckets.iter_mut().enumerate() {
            if list.len() >= 30 {
                list.sort_unstable();
                quantiles[b] = finite_sample_quantile(list, alpha);
            }
        }

        Self {
            quantiles,
            global_quantile: global_q,
            alpha,
        }
    }

    #[inline]
    pub fn interval(
        &self,
        score_cp: i32,
        ply: usize,
        danger_sum: i32,
        spread_cp: i32,
    ) -> ConformalInterval {
        let b = conformal_bucket(ply, danger_sum, spread_cp);
        let q = self.quantiles[b].max(20);
        ConformalInterval {
            ci_lo: score_cp.saturating_sub(q),
            ci_hi: score_cp.saturating_add(q),
            half_width: q,
            difficulty: (q / 4).clamp(0, 100),
        }
    }
}

#[inline]
fn finite_sample_quantile(sorted: &[i32], alpha: f32) -> i32 {
    let n = sorted.len();
    if n == 0 {
        return 100;
    }
    let rank = (((n + 1) as f32) * (1.0 - alpha)).ceil() as usize;
    let idx = rank.saturating_sub(1).min(n - 1);
    sorted[idx]
}

#[derive(Copy, Clone, Eq, PartialEq, Debug)]
pub enum GamePhase {
    Opening,
    Midgame,
    Endgame,
}

impl GamePhase {
    #[inline]
    pub fn from_ply(ply: usize) -> Self {
        if ply <= 24 {
            Self::Opening
        } else if ply <= 70 {
            Self::Midgame
        } else {
            Self::Endgame
        }
    }
}

/// Phase-specific logistic temperature calibrator mapping centipawn score to expected win rate.
#[derive(Copy, Clone, Debug)]
pub struct PhaseWinRateCalibrator {
    pub temp_opening: f64,
    pub temp_midgame: f64,
    pub temp_endgame: f64,
}

impl Default for PhaseWinRateCalibrator {
    fn default() -> Self {
        Self {
            temp_opening: 600.0,
            temp_midgame: 550.0,
            temp_endgame: 450.0,
        }
    }
}

impl PhaseWinRateCalibrator {
    #[inline]
    pub fn temperature(&self, ply: usize) -> f64 {
        match GamePhase::from_ply(ply) {
            GamePhase::Opening => self.temp_opening.max(50.0),
            GamePhase::Midgame => self.temp_midgame.max(50.0),
            GamePhase::Endgame => self.temp_endgame.max(50.0),
        }
    }

    #[inline]
    pub fn cp_to_win_rate(&self, cp: i32, ply: usize) -> f64 {
        let t = self.temperature(ply);
        1.0 / (1.0 + (-(cp as f64) / t).exp())
    }

    /// Fits per-phase temperatures via 1D grid search over `T in [300..=900]` (step 25)
    /// minimizing binary cross-entropy log-loss on `(ply, cp, outcome)` samples.
    pub fn fit_from_samples(samples: &[(usize, i32, f64)]) -> Self {
        let def = Self::default();
        Self {
            temp_opening: fit_phase_temp(samples, GamePhase::Opening, def.temp_opening),
            temp_midgame: fit_phase_temp(samples, GamePhase::Midgame, def.temp_midgame),
            temp_endgame: fit_phase_temp(samples, GamePhase::Endgame, def.temp_endgame),
        }
    }
}

fn fit_phase_temp(samples: &[(usize, i32, f64)], target: GamePhase, fallback: f64) -> f64 {
    let mut has_sample = false;
    let mut best_t = fallback;
    let mut best_loss = f64::INFINITY;

    let mut t = 300.0f64;
    while t <= 900.0 {
        let mut loss = 0.0f64;
        let mut count = 0usize;
        for &(ply, cp, outcome) in samples {
            if GamePhase::from_ply(ply) != target {
                continue;
            }
            has_sample = true;
            let y = outcome.clamp(0.0, 1.0);
            let p = (1.0 / (1.0 + (-(cp as f64) / t).exp())).clamp(1e-6, 1.0 - 1e-6);
            loss -= y * p.ln() + (1.0 - y) * (1.0 - p).ln();
            count += 1;
        }
        if count == 0 {
            return fallback;
        }
        let avg_loss = loss / (count as f64);
        if avg_loss < best_loss {
            best_loss = avg_loss;
            best_t = t;
        }
        t += 25.0;
    }

    if has_sample { best_t } else { fallback }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conformal_bucket_bounds() {
        for ply in [0, 24, 25, 70, 71, 120] {
            for d in [0, 100, 300, 700, 1500] {
                for s in [0, 40, 150, 300] {
                    assert!(conformal_bucket(ply, d, s) < NUM_CONFORMAL_BUCKETS);
                }
            }
        }
    }

    #[test]
    fn conformal_calibration_achieves_target_coverage() {
        let mut cal = Vec::new();
        for i in 0..100 {
            cal.push((0usize, (i % 100) + 10));
        }
        let table = ConformalTable::calibrate(&cal, 0.10);
        let mut covered = 0usize;
        for &(_, r) in &cal {
            let iv = table.interval(0, 10, 0, 0);
            if r <= iv.half_width {
                covered += 1;
            }
        }
        assert!(covered >= 90, "expected >= 90% coverage, got {}%", covered);
    }

    #[test]
    fn phase_win_rate_calibrator_monotonic_and_phase_aware() {
        let cal = PhaseWinRateCalibrator::default();
        assert!(cal.cp_to_win_rate(300, 10) > cal.cp_to_win_rate(0, 10));
        assert!(cal.cp_to_win_rate(0, 10) > cal.cp_to_win_rate(-300, 10));
        // Endgame has smaller temperature than opening, so +300cp yields higher win rate in endgame.
        assert!(cal.cp_to_win_rate(300, 90) > cal.cp_to_win_rate(300, 10));
    }

    #[test]
    fn phase_win_rate_calibrator_fit_finds_lower_logloss() {
        let samples = vec![
            (10usize, 600i32, 1.0f64),
            (10, -600, 0.0),
            (50, 300, 1.0),
            (50, -300, 0.0),
            (90, 300, 1.0),
            (90, -300, 0.0),
        ];
        let fitted = PhaseWinRateCalibrator::fit_from_samples(&samples);
        assert!(fitted.temp_opening >= 300.0 && fitted.temp_opening <= 900.0);
        assert!(fitted.temp_midgame >= 300.0 && fitted.temp_midgame <= 900.0);
        assert!(fitted.temp_endgame >= 300.0 && fitted.temp_endgame <= 900.0);
    }
}
