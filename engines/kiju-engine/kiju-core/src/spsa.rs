//! SPSA (Simultaneous Perturbation Stochastic Approximation) optimizer
//! for automated `.kiju-profile.json` hyperparameter tuning.

use crate::board::Board;
use crate::nnue::{EvalMode, KijuNnue};
use crate::profile::{CompiledProfileParams, PlayMode, ProfileSchema};
use crate::search::Searcher;
use crate::sprt::DIVERSIFIED_OPENING_MOVES;
use crate::time::{GoLimits, TimeManager};
use crate::tt::TranspositionTable;
use crate::types::KijuColor;
use std::sync::Arc;

#[derive(Copy, Clone, Debug)]
pub struct SpsaConfig {
    pub iterations: usize,
    pub pairs_per_iter: usize,
    pub depth: i8,
    pub max_plies: usize,
    pub c0: f64,
    pub a0: f64,
    pub big_a: f64,
    pub seed: u64,
    pub threads: usize,
}

impl Default for SpsaConfig {
    fn default() -> Self {
        Self {
            iterations: 20,
            pairs_per_iter: 4,
            depth: 4,
            max_plies: 120,
            c0: 1.0,
            a0: 1.0,
            big_a: 5.0,
            seed: 20261231,
            threads: 1,
        }
    }
}

#[derive(Copy, Clone, Debug)]
pub struct SpsaIterLog {
    pub iter: usize,
    pub wins: usize,
    pub losses: usize,
    pub draws: usize,
    pub win_rate: f64,
    pub c_k: f64,
    pub a_k: f64,
}

#[derive(Clone, Debug)]
pub struct SpsaReport {
    pub best_profile: ProfileSchema,
    pub history: Vec<SpsaIterLog>,
}

struct ParamSpec {
    min: i32,
    max: i32,
    scale: f64,
    get: fn(&ProfileSchema) -> i32,
    set: fn(&mut ProfileSchema, i32),
}

const TUNABLE_PARAMS: [ParamSpec; 8] = [
    ParamSpec {
        min: 40,
        max: 300,
        scale: 15.0,
        get: |p| p.search_params.rfp_margin_per_depth,
        set: |p, v| p.search_params.rfp_margin_per_depth = v,
    },
    ParamSpec {
        min: 40,
        max: 350,
        scale: 15.0,
        get: |p| p.search_params.futility_margin_per_depth,
        set: |p, v| p.search_params.futility_margin_per_depth = v,
    },
    ParamSpec {
        min: -200,
        max: 0,
        scale: 10.0,
        get: |p| p.search_params.qsearch_see_margin,
        set: |p, v| p.search_params.qsearch_see_margin = v,
    },
    ParamSpec {
        min: 10,
        max: 120,
        scale: 8.0,
        get: |p| p.search_params.aspiration_init_delta,
        set: |p, v| p.search_params.aspiration_init_delta = v,
    },
    ParamSpec {
        min: 50,
        max: 200,
        scale: 10.0,
        get: |p| p.king_safety_weight,
        set: |p, v| p.king_safety_weight = v,
    },
    ParamSpec {
        min: 50,
        max: 200,
        scale: 10.0,
        get: |p| p.mobility_weight,
        set: |p, v| p.mobility_weight = v,
    },
    ParamSpec {
        min: 50,
        max: 200,
        scale: 10.0,
        get: |p| p.connectivity_weight,
        set: |p, v| p.connectivity_weight = v,
    },
    ParamSpec {
        min: 50,
        max: 200,
        scale: 10.0,
        get: |p| p.idle_piece_penalty,
        set: |p, v| p.idle_piece_penalty = v,
    },
];

#[inline]
fn splitmix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    x = (x ^ (x >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    x ^ (x >> 31)
}

fn apply_theta(base: &ProfileSchema, theta: &[f64; 8]) -> ProfileSchema {
    let mut out = base.clone();
    for (idx, spec) in TUNABLE_PARAMS.iter().enumerate() {
        let clamped = (theta[idx].round() as i32).clamp(spec.min, spec.max);
        (spec.set)(&mut out, clamped);
    }
    out
}

fn play_single_profile_game(
    black: &CompiledProfileParams,
    white: &CompiledProfileParams,
    nnue: Option<&Arc<KijuNnue>>,
    opening_moves: &[&str],
    depth: i8,
    max_plies: usize,
    seed: u64,
) -> i8 {
    let mut board = Board::startpos();
    for mv_str in opening_moves {
        if let Some(mv) = board.parse_usi_move(mv_str) {
            board.make_move(mv);
        }
    }

    let mut tt_black = TranspositionTable::new(4);
    let mut tt_white = TranspositionTable::new(4);
    let eval_mode = if nnue.is_some() {
        EvalMode::Hybrid
    } else {
        EvalMode::Classical
    };
    let nnue_arc = nnue.cloned().unwrap_or_else(|| Arc::new(KijuNnue::builtin_default()));
    let limits = GoLimits {
        depth: Some(depth.max(1) as u8),
        ..Default::default()
    };

    for ply in 0..max_plies {
        let mut legal = Vec::with_capacity(64);
        board.generate_legal_moves(&mut legal);
        if legal.is_empty() {
            return if board.side_to_move() == KijuColor::Black {
                -1
            } else {
                1
            };
        }

        let is_black = board.side_to_move() == KijuColor::Black;
        let params = if is_black { black } else { white };
        let tt = if is_black { &mut tt_black } else { &mut tt_white };
        let game_seed = seed ^ ((ply as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15));
        let time_mgr = TimeManager::new(
            &limits,
            board.side_to_move(),
            0,
            0,
            false,
            100,
            depth.max(1) as u8,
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
            nnue_arc.clone(),
            eval_mode,
        );
        while !searcher.step(&mut board, tt, 4096, (ply as u64) * 10) {}
        let mv = searcher.best_move_result();
        let chosen = if mv.is_none() { legal[0] } else { mv };
        board.make_move(chosen);
    }

    0
}

/// Plays 2 color-swapped games between profile `a` and profile `b`,
/// returning `(a_wins, a_losses, draws)`.
pub fn play_profile_pair(
    a: &CompiledProfileParams,
    b: &CompiledProfileParams,
    nnue: Option<Arc<KijuNnue>>,
    opening_idx: usize,
    depth: i8,
    max_plies: usize,
    seed: u64,
) -> (usize, usize, usize) {
    let opening = DIVERSIFIED_OPENING_MOVES[opening_idx % DIVERSIFIED_OPENING_MOVES.len()];
    let mut wins = 0usize;
    let mut losses = 0usize;
    let mut draws = 0usize;

    match play_single_profile_game(a, b, nnue.as_ref(), opening, depth, max_plies, seed) {
        1 => wins += 1,
        -1 => losses += 1,
        _ => draws += 1,
    }
    match play_single_profile_game(b, a, nnue.as_ref(), opening, depth, max_plies, seed ^ 0xA5A5_5A5A) {
        -1 => wins += 1,
        1 => losses += 1,
        _ => draws += 1,
    }

    (wins, losses, draws)
}

fn evaluate_pairs(
    plus: &CompiledProfileParams,
    minus: &CompiledProfileParams,
    nnue: Option<Arc<KijuNnue>>,
    cfg: SpsaConfig,
    iter_idx: usize,
) -> (usize, usize, usize) {
    let pairs = cfg.pairs_per_iter.max(1);
    let base_seed = cfg.seed ^ ((iter_idx as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15));

    #[cfg(not(target_arch = "wasm32"))]
    if cfg.threads > 1 && pairs > 1 {
        let workers = cfg.threads.min(pairs);
        let chunk_size = (pairs + workers - 1) / workers;
        let mut total_w = 0usize;
        let mut total_l = 0usize;
        let mut total_d = 0usize;
        std::thread::scope(|s| {
            let mut handles = Vec::new();
            for w_idx in 0..workers {
                let start = w_idx * chunk_size;
                let end = ((w_idx + 1) * chunk_size).min(pairs);
                if start >= end {
                    continue;
                }
                let nnue_ref = nnue.clone();
                handles.push(s.spawn(move || {
                    let mut w = 0usize;
                    let mut l = 0usize;
                    let mut d = 0usize;
                    for p_idx in start..end {
                        let (pw, pl, pd) = play_profile_pair(
                            plus,
                            minus,
                            nnue_ref.clone(),
                            iter_idx * pairs + p_idx,
                            cfg.depth,
                            cfg.max_plies,
                            base_seed ^ (p_idx as u64),
                        );
                        w += pw;
                        l += pl;
                        d += pd;
                    }
                    (w, l, d)
                }));
            }
            for h in handles {
                if let Ok((w, l, d)) = h.join() {
                    total_w += w;
                    total_l += l;
                    total_d += d;
                }
            }
        });
        return (total_w, total_l, total_d);
    }

    let mut total_w = 0usize;
    let mut total_l = 0usize;
    let mut total_d = 0usize;
    for p_idx in 0..pairs {
        let (pw, pl, pd) = play_profile_pair(
            plus,
            minus,
            nnue.clone(),
            iter_idx * pairs + p_idx,
            cfg.depth,
            cfg.max_plies,
            base_seed ^ (p_idx as u64),
        );
        total_w += pw;
        total_l += pl;
        total_d += pd;
    }
    (total_w, total_l, total_d)
}

/// Runs SPSA tuning over `TUNABLE_PARAMS` starting from `base`.
pub fn run_spsa_tuning(
    base: &ProfileSchema,
    nnue: Option<Arc<KijuNnue>>,
    cfg: SpsaConfig,
) -> SpsaReport {
    let mut theta = [0.0f64; 8];
    for (idx, spec) in TUNABLE_PARAMS.iter().enumerate() {
        theta[idx] = (spec.get)(base).clamp(spec.min, spec.max) as f64;
    }

    let mut history = Vec::with_capacity(cfg.iterations);
    for k in 0..cfg.iterations {
        let k1 = (k + 1) as f64;
        let c_k = cfg.c0 / k1.powf(0.101);
        let a_k = cfg.a0 / (k1 + cfg.big_a).powf(0.602);

        let mut delta = [1.0f64; 8];
        let mut theta_plus = [0.0f64; 8];
        let mut theta_minus = [0.0f64; 8];
        for i in 0..8 {
            let r = splitmix64(cfg.seed ^ ((k as u64) << 8) ^ (i as u64));
            let d = if (r & 1) == 0 { 1.0 } else { -1.0 };
            delta[i] = d;
            let step = c_k * TUNABLE_PARAMS[i].scale * d;
            theta_plus[i] = (theta[i] + step).clamp(TUNABLE_PARAMS[i].min as f64, TUNABLE_PARAMS[i].max as f64);
            theta_minus[i] = (theta[i] - step).clamp(TUNABLE_PARAMS[i].min as f64, TUNABLE_PARAMS[i].max as f64);
        }

        let plus_compiled = apply_theta(base, &theta_plus).compile();
        let minus_compiled = apply_theta(base, &theta_minus).compile();
        let (wins, losses, draws) =
            evaluate_pairs(&plus_compiled, &minus_compiled, nnue.clone(), cfg, k);

        let total = (wins + losses + draws).max(1) as f64;
        let win_rate = (wins as f64 + 0.5 * (draws as f64)) / total;
        let y = win_rate - 0.5;

        for i in 0..8 {
            let g_i = y / (c_k * delta[i]);
            theta[i] = (theta[i] + a_k * g_i * TUNABLE_PARAMS[i].scale)
                .clamp(TUNABLE_PARAMS[i].min as f64, TUNABLE_PARAMS[i].max as f64);
        }

        history.push(SpsaIterLog {
            iter: k + 1,
            wins,
            losses,
            draws,
            win_rate,
            c_k,
            a_k,
        });
    }

    let best_profile = apply_theta(base, &theta);
    SpsaReport {
        best_profile,
        history,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spsa_perturbation_and_clamping_keep_profile_valid() {
        let base = ProfileSchema::default();
        let extreme = [9999.0, -9999.0, 9999.0, -9999.0, 9999.0, -9999.0, 9999.0, -9999.0];
        let tuned = apply_theta(&base, &extreme);
        assert!(tuned.validate().is_ok());
        assert_eq!(tuned.search_params.rfp_margin_per_depth, 300);
        assert_eq!(tuned.search_params.futility_margin_per_depth, 40);
        assert_eq!(tuned.search_params.qsearch_see_margin, 0);
        assert_eq!(tuned.search_params.aspiration_init_delta, 10);
    }

    #[test]
    fn spsa_single_iteration_runs_cleanly() {
        let base = ProfileSchema::default();
        let cfg = SpsaConfig {
            iterations: 1,
            pairs_per_iter: 1,
            depth: 1,
            max_plies: 20,
            threads: 1,
            ..Default::default()
        };
        let report = run_spsa_tuning(&base, None, cfg);
        assert_eq!(report.history.len(), 1);
        assert!(report.best_profile.validate().is_ok());
    }
}
