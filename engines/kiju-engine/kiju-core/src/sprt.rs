//! Sequential Probability Ratio Test (SPRT) & diversified opening suite
//! for statistically sound engine evaluation.

use crate::board::Board;
use crate::nnue::{EvalMode, KijuNnue};
use crate::profile::{CompiledProfileParams, PlayMode};
use crate::search::Searcher;
use crate::time::{GoLimits, TimeManager};
use crate::tt::TranspositionTable;
use crate::types::KijuColor;
use std::sync::Arc;

#[derive(Copy, Clone, Debug)]
pub struct SprtConfig {
    pub elo0: f64,
    pub elo1: f64,
    pub alpha: f64,
    pub beta: f64,
}

impl Default for SprtConfig {
    fn default() -> Self {
        Self {
            elo0: 0.0,
            elo1: 10.0,
            alpha: 0.05,
            beta: 0.05,
        }
    }
}

#[derive(Copy, Clone, Eq, PartialEq, Debug)]
pub enum SprtStatus {
    Running,
    AcceptedH1,
    RejectedH0,
}

impl SprtStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Running => "RUNNING",
            Self::AcceptedH1 => "ACCEPTED_H1",
            Self::RejectedH0 => "REJECTED_H0",
        }
    }
}

#[derive(Copy, Clone, Debug)]
pub struct SprtResult {
    pub wins: usize,
    pub losses: usize,
    pub draws: usize,
    pub total: usize,
    pub win_rate: f64,
    pub elo_diff: f64,
    pub elo_error_95: f64,
    pub los: f64,
    pub llr: f64,
    pub lower_bound: f64,
    pub upper_bound: f64,
    pub status: SprtStatus,
}

#[inline]
pub fn elo_to_score(elo: f64) -> f64 {
    1.0 / (1.0 + 10.0f64.powf(-elo / 400.0))
}

#[inline]
pub fn score_to_elo(score: f64) -> f64 {
    let clamped = score.clamp(1e-4, 1.0 - 1e-4);
    -400.0 * ((1.0 / clamped) - 1.0).log10()
}

/// Computes trinomial-variance Wald SPRT, Elo difference (+/- 95% CI), and LOS.
pub fn compute_sprt(wins: usize, losses: usize, draws: usize, cfg: SprtConfig) -> SprtResult {
    let total = wins + losses + draws;
    let alpha = cfg.alpha.clamp(1e-4, 0.49);
    let beta = cfg.beta.clamp(1e-4, 0.49);
    let upper_bound = ((1.0 - beta) / alpha).ln();
    let lower_bound = (beta / (1.0 - alpha)).ln();

    if total == 0 {
        return SprtResult {
            wins,
            losses,
            draws,
            total: 0,
            win_rate: 0.5,
            elo_diff: 0.0,
            elo_error_95: 0.0,
            los: 0.5,
            llr: 0.0,
            lower_bound,
            upper_bound,
            status: SprtStatus::Running,
        };
    }

    let n = total as f64;
    let w = wins as f64;
    let l = losses as f64;
    let d = draws as f64;
    let s = (w + 0.5 * d) / n;

    let var = ((w * (1.0 - s).powi(2) + l * (0.0 - s).powi(2) + d * (0.5 - s).powi(2)) / n)
        .max(1e-6);
    let std_err = (var / n).sqrt();

    let s0 = elo_to_score(cfg.elo0);
    let s1 = elo_to_score(cfg.elo1);
    let llr = 0.5 * n * ((s - s0).powi(2) - (s - s1).powi(2)) / var;

    let elo_diff = score_to_elo(s);
    let elo_hi = score_to_elo((s + 1.95996 * std_err).min(0.9999));
    let elo_lo = score_to_elo((s - 1.95996 * std_err).max(0.0001));
    let elo_error_95 = (elo_hi - elo_lo) * 0.5;

    let z = (s - 0.5) / std_err.max(1e-6);
    let los = 0.5 * (1.0 + erf_approx(z / std::f64::consts::SQRT_2));

    let status = if llr >= upper_bound {
        SprtStatus::AcceptedH1
    } else if llr <= lower_bound {
        SprtStatus::RejectedH0
    } else {
        SprtStatus::Running
    };

    SprtResult {
        wins,
        losses,
        draws,
        total,
        win_rate: s,
        elo_diff,
        elo_error_95,
        los,
        llr,
        lower_bound,
        upper_bound,
        status,
    }
}

/// Clean-license 4-ply opening lines covering diverse Shogi opening families.
pub const DIVERSIFIED_OPENING_MOVES: &[&[&str]] = &[
    &["7g7f", "3c3d", "2g2f", "4c4d"],       // Bishop-closed / Ranging Rook
    &["7g7f", "8c8d", "2g2f", "8d8e"],       // Static Rook Aigakari
    &["7g7f", "3c3d", "2g2f", "8c8d"],       // Kakugawari / Yagura
    &["7g7f", "3c3d", "6g6f", "8c8d"],       // Yagura
    &["7g7f", "3c3d", "5g5f", "8c8d"],       // Central Rook
    &["7g7f", "3c3d", "7i6h", "4c4d"],       // Sente Ranging / Fourth-file
    &["2g2f", "3c3d", "7g7f", "4c4d"],       // 26-fu opening
    &["2g2f", "8c8d", "2f2e", "8d8e"],       // Double wing attack
    &["7g7f", "3c3d", "7i7h", "8b4b"],       // Third-file / Sangenbisha vs Fourth-file
    &["7g7f", "3c3d", "6g6f", "5c5d"],       // Gote Central Rook
    &["5g5f", "3c3d", "5i4h", "8c8d"],       // Sente Gokigen Central Rook
    &["7g7f", "4c4d", "2g2f", "8b4b"],       // Opposite Rook
];

/// Returns a diversified opening `Board` for paired game `pair_idx`.
pub fn opening_board_for_pair(pair_idx: usize) -> Board {
    let mut board = Board::startpos();
    let line = DIVERSIFIED_OPENING_MOVES[pair_idx % DIVERSIFIED_OPENING_MOVES.len()];
    for &mv_str in line {
        if let Some(mv) = board.parse_usi_move(mv_str) {
            if !board.make_move(mv) {
                break;
            }
        }
    }
    board
}

/// Plays a single paired evaluation game from `opening_board_for_pair(pair_idx)`.
/// Returns 1.0 for candidate win, 0.0 for candidate loss, 0.5 for draw.
pub fn play_paired_eval_game(
    cand_arc: Arc<KijuNnue>,
    base_arc: Arc<KijuNnue>,
    pair_idx: usize,
    cand_is_black: bool,
    search_depth: u8,
    max_plies: usize,
    seed: u64,
) -> f32 {
    let mut board = opening_board_for_pair(pair_idx);
    let mut tt_cand = TranspositionTable::new(1);
    let mut tt_base = TranspositionTable::new(1);
    let params = CompiledProfileParams::default();
    let mut result_cand: Option<f32> = None;

    for ply in 0..max_plies {
        let mut legal = Vec::with_capacity(64);
        board.generate_legal_moves(&mut legal);
        if legal.is_empty() {
            let black_won = board.side_to_move() == KijuColor::White;
            result_cand = Some(if black_won == cand_is_black { 1.0 } else { 0.0 });
            break;
        }

        let is_cand_turn = (board.side_to_move() == KijuColor::Black) == cand_is_black;
        let limits = GoLimits {
            depth: Some(search_depth.max(1)),
            ..GoLimits::default()
        };
        let game_seed = seed
            ^ ((pair_idx as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15))
            ^ (ply as u64);
        let time_mgr = TimeManager::new(
            &limits,
            board.side_to_move(),
            0,
            0,
            false,
            100,
            search_depth.max(1),
            0,
            None,
            ply + 4,
            PlayMode::Normal,
            params.human_time_pacing,
            false,
            game_seed,
        );
        let mut searcher = Searcher::new(
            &mut board,
            time_mgr,
            -2000,
            params.clone(),
            0,
            game_seed,
            1,
            if is_cand_turn {
                cand_arc.clone()
            } else {
                base_arc.clone()
            },
            EvalMode::Nnue,
        );
        let tt = if is_cand_turn { &mut tt_cand } else { &mut tt_base };
        let mut steps = 0usize;
        let max_steps = 4096usize;
        while !searcher.step(&mut board, tt, 4096, (steps as u64) * 5) && steps < max_steps {
            steps += 1;
        }
        let mv = searcher.best_move_result();
        let chosen = if mv.is_none() { legal[0] } else { mv };
        if !board.make_move(chosen) {
            break;
        }
    }

    result_cand.unwrap_or(0.5)
}

#[inline]
fn erf_approx(x: f64) -> f64 {
    let sign = if x < 0.0 { -1.0 } else { 1.0 };
    let x = x.abs();
    let t = 1.0 / (1.0 + 0.3275911 * x);
    let y = 1.0
        - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t
            + 0.254829592)
            * t
            * (-x * x).exp();
    sign * y
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sprt_accepts_h1_on_strong_wins() {
        let res = compute_sprt(200, 100, 40, SprtConfig::default());
        assert_eq!(res.status, SprtStatus::AcceptedH1);
        assert!(res.llr >= res.upper_bound);
        assert!(res.elo_diff > 50.0);
    }

    #[test]
    fn sprt_rejects_h0_on_losses() {
        let res = compute_sprt(60, 140, 40, SprtConfig::default());
        assert_eq!(res.status, SprtStatus::RejectedH0);
        assert!(res.llr <= res.lower_bound);
        assert!(res.elo_diff < -50.0);
    }

    #[test]
    fn diversified_openings_are_all_legal() {
        for (i, line) in DIVERSIFIED_OPENING_MOVES.iter().enumerate() {
            let mut b = Board::startpos();
            for &mv_str in *line {
                let mv = b.parse_usi_move(mv_str).unwrap_or_else(|| {
                    panic!("opening {} failed to parse move {}", i, mv_str)
                });
                assert!(
                    b.make_move(mv),
                    "opening {} failed to make move {}",
                    i,
                    mv_str
                );
            }
        }
    }
}
