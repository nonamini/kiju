//! Cooperative stepped PVS searcher (single-threaded Wasm friendly).
//! Supports Multi-PV, 2-stage root evaluation for HumanPractical / Entertain / WorstMove,
//! and capture-promotion move ordering.

use crate::board::{piece_material_cp, Board};
use crate::conformal::ConformalTable;
use crate::eval::{evaluate_breakdown, evaluate_with_params};
use crate::nnue::{EvalMode, KijuNnue, NnueAccumulator};
use crate::profile::{CompiledProfileParams, PlayMode};
use crate::time::{TimeManager, TimeScale};
use crate::tt::{Bound, TranspositionTable, SCORE_INF, SCORE_MATE};
use crate::types::{KijuMove, RepetitionStatus};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

const MAX_PLY: usize = 64;

#[derive(Copy, Clone, Eq, PartialEq)]
enum FramePhase {
    Init,
    NullMoveWait,
    GenerateMoves,
    IterateMoves,
    AfterChild,
}

struct SearchFrame {
    depth: i8,
    alpha: i32,
    orig_alpha: i32,
    beta: i32,
    ply: usize,
    pv_node: bool,
    in_check: bool,
    allow_null: bool,
    prev_to: usize,
    phase: FramePhase,
    tt_move: KijuMove,
    move_start: usize,
    move_end: usize,
    move_idx: usize,
    best_move: KijuMove,
    best_score: i32,
    child_is_pv: bool,
    child_is_reduced: bool,
    child_move: KijuMove,
}

#[derive(Clone)]
struct RootCandidate {
    mv: KijuMove,
    score: i32,
    pv: Vec<KijuMove>,
    is_obvious_blunder: bool,
    is_reversal: bool,
    tactical_sharpness: i32,
    naturalness_prior: i32,
    nodes_spent: u64,
}

/// Computes a Quantal Response / Cognitive Hierarchy naturalness prior `H(m)`
/// for `PlayMode::HumanPractical` (never called in `PlayMode::Normal`).
pub fn human_naturalness_prior(board: &Board, mv: KijuMove) -> i32 {
    use crate::types::KijuColor;
    let mut prior = 0i32;
    let to_sq = mv.to_sq();
    let is_capture = board.piece_at(to_sq).is_some();
    if is_capture {
        prior += 25;
    }

    if mv.is_drop() {
        prior += 15;
    } else {
        let from_rank = (mv.from_sq() % 9) as i32;
        let to_rank = (to_sq % 9) as i32;
        let advancing = match board.side_to_move() {
            KijuColor::Black => to_rank < from_rank,
            KijuColor::White => to_rank > from_rank,
        };
        if advancing {
            prior += 15;
        } else if !is_capture && to_rank != from_rank {
            prior -= 20;
        }
    }

    let opp_color = match board.side_to_move() {
        KijuColor::Black => KijuColor::White,
        KijuColor::White => KijuColor::Black,
    };
    if let Some(opp_king) = board.king_square(opp_color) {
        let df = ((to_sq / 9) as i32 - (opp_king / 9) as i32).abs();
        let dr = ((to_sq % 9) as i32 - (opp_king % 9) as i32).abs();
        if df.max(dr) <= 2 {
            prior += 20;
        }
    }

    prior
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct SearchTelemetry {
    pub sfen: String,
    pub completed_depth: u8,
    pub best_move: String,
    pub score_cp: i32,
    pub uncertainty_cp: i32,
    pub best_move_flips: u32,
    pub nodes: u64,
    pub tt_hit_rate: f32,
    pub lmr_research_rate: f32,
    pub depth_trace: Vec<(u8, i32, String, usize)>,
}

impl SearchTelemetry {
    pub fn to_json_line(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }
}

pub struct Searcher {
    stack: Vec<SearchFrame>,
    current_depth: u8,
    best_move: KijuMove,
    best_score: i32,
    prev_depth_score: i32,
    prev_best_move: KijuMove,
    best_pv: Vec<KijuMove>,
    completed_depth: u8,
    nodes: u64,
    seldepth: usize,
    time_mgr: TimeManager,
    killers: [[KijuMove; 2]; MAX_PLY],
    history: [[i32; 81]; 14],
    cmh: Vec<i16>,
    lmr_table: [[i8; 64]; 32],
    asp_alpha: i32,
    asp_beta: i32,
    asp_delta: i32,
    asp_active: bool,
    resign_threshold: i32,
    params: CompiledProfileParams,
    handicap_baseline_black_cp: i32,
    search_seed: u64,
    multi_pv: usize,
    nnue: Arc<KijuNnue>,
    eval_mode: EvalMode,
    acc_stack: Vec<NnueAccumulator>,
    acc_ply: usize,
    // Pre-allocated zero-alloc search buffers
    pv_table: Box<[[KijuMove; MAX_PLY]; MAX_PLY]>,
    pv_len: [usize; MAX_PLY],
    move_buf: Vec<(KijuMove, i32)>,
    raw_move_scratch: Vec<KijuMove>,
    // 2-stage root candidate state (used when multi_pv > 1 or play_mode != Normal)
    root_candidates: Vec<RootCandidate>,
    active_root_indices: Vec<usize>,
    root_cursor: usize,
    prev_active_count: usize,
    cand_start_nodes: u64,
    root_cand_null_probe: bool,
    root_cand_kth_score: i32,
    root_cand_force_full: bool,
    banned_root_moves: Vec<KijuMove>,
    uncertainty_cp: i32,
    ci_lo: i32,
    ci_hi: i32,
    difficulty: i32,
    conformal: ConformalTable,
    pv_changed: bool,
    best_move_flips: u32,
    tt_probes: u64,
    tt_hits: u64,
    lmr_searches: u64,
    lmr_researches: u64,
    depth_trace: Vec<(u8, i32, String, usize)>,
    mate_confirmed_waiting_delay: bool,
    finished: bool,
    stop_requested: bool,
    helper_id: usize,
    silent_helper: bool,
    shared_nodes: Option<Arc<AtomicU64>>,
    unflushed_shared_nodes: u64,
    shared_stop: Option<Arc<AtomicBool>>,
    pub output_lines: Vec<String>,
}

impl Searcher {
    pub fn new(
        board: &mut Board,
        mut time_mgr: TimeManager,
        resign_threshold: i32,
        params: CompiledProfileParams,
        handicap_baseline_black_cp: i32,
        search_seed: u64,
        multi_pv: usize,
        nnue: Arc<KijuNnue>,
        eval_mode: EvalMode,
    ) -> Self {
        board.reset_root_ply();
        if params.skill_level < 20 {
            let skill_cap = match params.skill_level {
                0..=2 => 1,
                3..=5 => 2,
                6..=9 => 3,
                10..=13 => 4,
                14..=16 => 5,
                17..=18 => 6,
                _ => 8,
            };
            time_mgr.max_depth = time_mgr.max_depth.min(skill_cap);
        }
        let mut s = Self {
            stack: Vec::with_capacity(MAX_PLY),
            current_depth: 1,
            best_move: KijuMove::NONE,
            best_score: 0,
            prev_depth_score: 0,
            prev_best_move: KijuMove::NONE,
            best_pv: Vec::new(),
            completed_depth: 0,
            nodes: 0,
            seldepth: 0,
            time_mgr,
            killers: [[KijuMove::NONE; 2]; MAX_PLY],
            history: [[0; 81]; 14],
            cmh: vec![0i16; 82 * 14 * 81],
            lmr_table: {
                let mut t = [[0i8; 64]; 32];
                let mut d = 1usize;
                while d < 32 {
                    let mut i = 1usize;
                    while i < 64 {
                        let r = 0.75 + (d as f32).ln() * (i as f32).ln() / 2.25;
                        t[d][i] = r.max(0.0) as i8;
                        i += 1;
                    }
                    d += 1;
                }
                t
            },
            asp_alpha: -SCORE_INF,
            asp_beta: SCORE_INF,
            asp_delta: 35,
            asp_active: false,
            resign_threshold,
            params,
            handicap_baseline_black_cp,
            search_seed,
            multi_pv: multi_pv.clamp(1, 10),
            nnue,
            eval_mode,
            acc_stack: vec![NnueAccumulator::default(); MAX_PLY + 4],
            acc_ply: 0,
            pv_table: vec![[KijuMove::NONE; MAX_PLY]; MAX_PLY]
                .into_boxed_slice()
                .try_into()
                .unwrap_or_else(|_| unreachable!()),
            pv_len: [0; MAX_PLY],
            move_buf: Vec::with_capacity(MAX_PLY * 128),
            raw_move_scratch: Vec::with_capacity(128),
            root_candidates: Vec::new(),
            active_root_indices: Vec::new(),
            root_cursor: 0,
            prev_active_count: 0,
            cand_start_nodes: 0,
            root_cand_null_probe: false,
            root_cand_kth_score: -SCORE_INF,
            root_cand_force_full: false,
            banned_root_moves: Vec::new(),
            uncertainty_cp: 0,
            ci_lo: -80,
            ci_hi: 80,
            difficulty: 20,
            conformal: ConformalTable::default(),
            pv_changed: false,
            best_move_flips: 0,
            tt_probes: 0,
            tt_hits: 0,
            lmr_searches: 0,
            lmr_researches: 0,
            depth_trace: Vec::new(),
            mate_confirmed_waiting_delay: false,
            finished: false,
            stop_requested: false,
            helper_id: 0,
            silent_helper: false,
            shared_nodes: None,
            unflushed_shared_nodes: 0,
            shared_stop: None,
            output_lines: Vec::new(),
        };
        s.nnue.refresh_accumulator(board, &mut s.acc_stack[0]);
        s
    }

    pub fn request_stop(&mut self) {
        self.stop_requested = true;
    }

    pub fn is_finished(&self) -> bool {
        self.finished
    }

    pub fn best_move_result(&self) -> KijuMove {
        self.best_move
    }

    pub fn best_score_result(&self) -> i32 {
        self.best_score
    }

    pub fn completed_depth_result(&self) -> u8 {
        self.completed_depth
    }

    pub fn attach_smp_main(&mut self, shared_nodes: Arc<AtomicU64>, shared_stop: Arc<AtomicBool>) {
        self.shared_nodes = Some(shared_nodes);
        self.shared_stop = Some(shared_stop);
    }

    pub fn configure_smp_helper(
        &mut self,
        helper_id: usize,
        shared_nodes: Arc<AtomicU64>,
        shared_stop: Arc<AtomicBool>,
    ) {
        self.helper_id = helper_id.max(1);
        self.silent_helper = true;
        self.current_depth = 1 + ((helper_id % 2) as u8);
        self.search_seed = self
            .search_seed
            .wrapping_add((helper_id as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15));
        self.shared_nodes = Some(shared_nodes);
        self.shared_stop = Some(shared_stop);
    }

    #[inline]
    fn bump_nodes(&mut self) {
        self.nodes += 1;
        if let Some(shared) = &self.shared_nodes {
            self.unflushed_shared_nodes += 1;
            if self.unflushed_shared_nodes >= 1024 {
                shared.fetch_add(self.unflushed_shared_nodes, Ordering::Relaxed);
                self.unflushed_shared_nodes = 0;
            }
        }
    }

    pub fn flush_shared_nodes(&mut self) {
        if self.unflushed_shared_nodes > 0 {
            if let Some(shared) = &self.shared_nodes {
                shared.fetch_add(self.unflushed_shared_nodes, Ordering::Relaxed);
            }
            self.unflushed_shared_nodes = 0;
        }
    }

    #[inline]
    pub fn total_reported_nodes(&self) -> u64 {
        match &self.shared_nodes {
            Some(shared) => shared
                .load(Ordering::Relaxed)
                .saturating_add(self.unflushed_shared_nodes)
                .max(self.nodes),
            None => self.nodes,
        }
    }

    pub fn nodes_searched(&self) -> u64 {
        self.total_reported_nodes()
    }

    pub fn telemetry_snapshot(&self, sfen: &str) -> SearchTelemetry {
        let tt_hit_rate = if self.tt_probes > 0 {
            self.tt_hits as f32 / self.tt_probes as f32
        } else {
            0.0
        };
        let lmr_research_rate = if self.lmr_searches > 0 {
            self.lmr_researches as f32 / self.lmr_searches as f32
        } else {
            0.0
        };
        SearchTelemetry {
            sfen: sfen.to_string(),
            completed_depth: self.completed_depth,
            best_move: self.best_move.to_usi(),
            score_cp: self.best_score,
            uncertainty_cp: self.uncertainty_cp,
            best_move_flips: self.best_move_flips,
            nodes: self.nodes,
            tt_hit_rate,
            lmr_research_rate,
            depth_trace: self.depth_trace.clone(),
        }
    }

    #[inline]
    fn use_root_candidates(&self) -> bool {
        self.multi_pv > 1 || self.params.play_mode != PlayMode::Normal
    }

    /// Executes up to `max_nodes` of search work. Returns `true` when search is complete.
    pub fn step(
        &mut self,
        board: &mut Board,
        tt: &TranspositionTable,
        max_nodes: u64,
        now_ms: u64,
    ) -> bool {
        if self.finished {
            return true;
        }

        if board.can_declare_impasse_win() {
            self.output_lines.push("bestmove win".to_string());
            self.finished = true;
            return true;
        }

        if self.stack.is_empty() && self.completed_depth == 0 && self.root_candidates.is_empty() {
            let mut root_moves = Vec::new();
            board.generate_legal_moves(&mut root_moves);
            if root_moves.is_empty() {
                self.output_lines.push("bestmove resign".to_string());
                self.finished = true;
                return true;
            }
            self.best_move = root_moves[0];
            if !self.silent_helper
                && board.in_check()
                && root_moves.len() > 1
                && self.params.search_params.mate_search_ply >= 3
                && self.params.play_mode != PlayMode::WorstMove
            {
                let mut dfpn = crate::mate::DfpnSolver::new(32768);
                let dfpn_budget = if self.params.search_params.mate_search_ply >= 5 {
                    20_000
                } else {
                    10_000
                };
                let mut safe_evasions = Vec::with_capacity(root_moves.len());
                let mut mated_evasions = Vec::new();
                for &mv in &root_moves {
                    if !board.make_move(mv) {
                        continue;
                    }
                    let self_mated = board.find_mate_1ply().is_some()
                        || crate::mate::find_mate_n_ply(board, 3, 600).is_some()
                        || dfpn.solve(board, dfpn_budget).is_some();
                    board.unmake_move();
                    if self_mated {
                        mated_evasions.push(mv);
                    } else {
                        safe_evasions.push(mv);
                    }
                }
                if !safe_evasions.is_empty() && !mated_evasions.is_empty() {
                    self.banned_root_moves = mated_evasions;
                    root_moves = safe_evasions;
                    self.best_move = root_moves[0];
                }
            }
            let skip_mate_probe = self.silent_helper
                || (self.params.play_mode == PlayMode::Entertain
                    && self.params.miss_mate_in_entertain)
                || self.params.play_mode == PlayMode::WorstMove;
            if !skip_mate_probe {
                let mate_ply_cfg = self.params.search_params.mate_search_ply;
                let root_mate_pv = match mate_ply_cfg {
                    0 => None,
                    1 => board.find_mate_1ply().map(|m| vec![m]),
                    3 => crate::mate::find_mate_n_ply(board, 3, 2000),
                    _ => crate::mate::find_mate_n_ply(board, 5, 6000),
                };
                if let Some(mate_pv) = root_mate_pv {
                    if let Some(&first_mv) = mate_pv.first() {
                        let pv_str = mate_pv
                            .iter()
                            .map(|m| m.to_usi())
                            .collect::<Vec<_>>()
                            .join(" ");
                        self.best_move = first_mv;
                        self.best_score = SCORE_MATE - (mate_pv.len() as i32);
                        self.output_lines.push(format!(
                            "info depth {} score mate {} pv {}",
                            mate_pv.len(),
                            mate_pv.len(),
                            pv_str
                        ));
                        self.output_lines
                            .push(format!("bestmove {}", first_mv.to_usi()));
                        self.finished = true;
                        return true;
                    }
                }
            }
            if self.use_root_candidates() {
                self.init_root_candidates(board, &root_moves);
            }
        }

        let slice_limit = self.nodes.saturating_add(max_nodes.max(1));

        while !self.finished {
            if !self.stop_requested {
                if let Some(stop) = &self.shared_stop {
                    if stop.load(Ordering::Relaxed) {
                        self.stop_requested = true;
                    }
                }
            }
            if self.stop_requested || self.time_mgr.should_stop_hard(now_ms, self.nodes) {
                self.finish_search(board);
                return true;
            }

            if self.mate_confirmed_waiting_delay {
                if self.best_score > SCORE_MATE - 500 {
                    let mate_ply = (SCORE_MATE - self.best_score).max(1) as u8;
                    if self.time_mgr.mate_delay_satisfied(
                        now_ms,
                        mate_ply,
                        self.params.mate_think_delay,
                    ) {
                        self.finish_search(board);
                        return true;
                    }
                }
                break;
            }

            if self.stack.is_empty() {
                if self.use_root_candidates() {
                    if self.root_cursor < self.active_root_indices.len() {
                        let cand_idx = self.active_root_indices[self.root_cursor];
                        let mv = self.root_candidates[cand_idx].mv;
                        self.cand_start_nodes = self.nodes;
                        let cap = if !mv.is_drop() {
                            board.piece_at(mv.to_sq())
                        } else {
                            None
                        };
                        if board.make_move(mv) {
                            if self.acc_ply + 1 < self.acc_stack.len() {
                                let (prev_slice, next_slice) =
                                    self.acc_stack.split_at_mut(self.acc_ply + 1);
                                self.nnue.update_accumulator_for_move(
                                    &prev_slice[self.acc_ply],
                                    &mut next_slice[0],
                                    board,
                                    mv,
                                    cap,
                                );
                            }
                            self.acc_ply += 1;
                            let next_depth = (self.current_depth as i8 - 1).max(0);
                            let in_chk = board.in_check();
                            if self.params.play_mode == PlayMode::Normal
                                && self.current_depth >= 2
                                && self.root_cursor >= self.multi_pv
                                && !self.root_cand_force_full
                            {
                                let mut scores: Vec<i32> = (0..self.root_cursor)
                                    .map(|j| {
                                        self.root_candidates[self.active_root_indices[j]].score
                                    })
                                    .collect();
                                scores.sort_unstable_by(|a, b| b.cmp(a));
                                let kth_best = scores[self.multi_pv - 1];
                                self.root_cand_null_probe = true;
                                self.root_cand_kth_score = kth_best;
                                self.push_frame(
                                    next_depth,
                                    (-kth_best - 1).max(-SCORE_INF),
                                    (-kth_best).min(SCORE_INF),
                                    1,
                                    false,
                                    true,
                                    in_chk,
                                    mv.to_sq() as usize,
                                );
                            } else {
                                self.root_cand_null_probe = false;
                                self.root_cand_force_full = false;
                                self.push_frame(
                                    next_depth,
                                    -SCORE_INF,
                                    SCORE_INF,
                                    1,
                                    true,
                                    true,
                                    in_chk,
                                    mv.to_sq() as usize,
                                );
                            }
                        } else {
                            self.root_cursor += 1;
                        }
                        continue;
                    } else if !self.active_root_indices.is_empty() {
                        // Completed all active root candidates for current_depth
                        self.finalize_root_iteration(board, now_ms);
                        self.active_root_indices.clear();
                        self.root_cursor = 0;
                    }
                }

                if self.current_depth > self.time_mgr.max_depth
                    || (self.completed_depth > 0
                        && self.time_mgr.should_stop_between_depths(
                            now_ms,
                            self.pv_changed,
                            self.uncertainty_cp,
                        ))
                {
                    self.finish_search(board);
                    return true;
                }

                if !self.time_mgr.use_full_time && self.completed_depth > 0 {
                    if self.best_score > SCORE_MATE - 500
                        && !(self.params.play_mode == PlayMode::Entertain
                            && self.params.miss_mate_in_entertain)
                    {
                        let mate_ply = (SCORE_MATE - self.best_score).max(1) as u8;
                        if self.completed_depth >= mate_ply {
                            if self.time_mgr.mate_delay_satisfied(
                                now_ms,
                                mate_ply,
                                self.params.mate_think_delay,
                            ) {
                                self.finish_search(board);
                                return true;
                            } else {
                                self.mate_confirmed_waiting_delay = true;
                                break;
                            }
                        }
                    }
                }

                if self.use_root_candidates() {
                    self.prepare_active_root_indices();
                    self.root_cursor = 0;
                    continue;
                } else {
                    if self.current_depth >= 4 && self.completed_depth > 0 {
                        if !self.asp_active {
                            self.asp_delta = self.params.search_params.aspiration_init_delta.max(15);
                            self.asp_alpha = (self.prev_depth_score - self.asp_delta).max(-SCORE_INF);
                            self.asp_beta = (self.prev_depth_score + self.asp_delta).min(SCORE_INF);
                            self.asp_active = true;
                        }
                    } else {
                        self.asp_alpha = -SCORE_INF;
                        self.asp_beta = SCORE_INF;
                        self.asp_active = false;
                    }
                    self.push_frame(
                        self.current_depth as i8,
                        self.asp_alpha,
                        self.asp_beta,
                        0,
                        true,
                        false,
                        board.in_check(),
                        81,
                    );
                }
            }

            self.step_frame(board, tt, now_ms);

            if self.nodes >= slice_limit {
                break;
            }
        }

        self.finished
    }

    fn init_root_candidates(&mut self, board: &mut Board, root_moves: &[KijuMove]) {
        let (_, prev_own) = board.recent_moves();
        let enemy_king_sq = board.king_square(board.side_to_move().flip());

        self.root_candidates.clear();
        self.root_candidates.reserve(root_moves.len());

        for &mv in root_moves {
            let is_reversal = !mv.is_drop()
                && !prev_own.is_drop()
                && mv.from_sq() == prev_own.to_sq()
                && mv.to_sq() == prev_own.from_sq();

            let mut tactical_sharpness = 0i32;
            if mv.is_promote() {
                tactical_sharpness += 35;
            }
            if !mv.is_drop() && board.piece_at(mv.to_sq()).is_some() {
                tactical_sharpness += 40;
            }
            if let Some(ek) = enemy_king_sq {
                let df = ((mv.to_sq() / 9) as i32 - (ek / 9) as i32).abs();
                let dr = ((mv.to_sq() % 9) as i32 - (ek % 9) as i32).abs();
                if df <= 1 && dr <= 1 {
                    tactical_sharpness += 45;
                }
            }

            let is_obvious_blunder = self.detect_obvious_blunder(board, mv);
            if board.make_move(mv) {
                if board.in_check() {
                    tactical_sharpness += 45;
                }
                board.unmake_move();
            }

            let naturalness_prior = if self.params.play_mode == PlayMode::HumanPractical {
                human_naturalness_prior(board, mv)
            } else {
                0
            };

            self.root_candidates.push(RootCandidate {
                mv,
                score: 0,
                pv: vec![mv],
                is_obvious_blunder,
                is_reversal,
                tactical_sharpness,
                naturalness_prior,
                nodes_spent: 0,
            });
        }
    }

    fn detect_obvious_blunder(&self, board: &mut Board, mv: KijuMove) -> bool {
        !board.see_ge(mv, self.params.search_params.blunder_guard_see)
    }

    fn prepare_active_root_indices(&mut self) {
        self.active_root_indices.clear();
        self.root_cand_null_probe = false;
        self.root_cand_force_full = false;
        let total = self.root_candidates.len();
        if self.params.play_mode == PlayMode::Normal {
            if self.current_depth <= 1 {
                self.active_root_indices.extend(0..total);
            } else {
                let mut sorted: Vec<usize> = (0..total).collect();
                sorted.sort_by(|&a, &b| {
                    self.root_candidates[b]
                        .score
                        .cmp(&self.root_candidates[a].score)
                });
                self.active_root_indices = sorted;
            }
            self.prev_active_count = total;
            return;
        }
        if self.current_depth <= 3 || total <= 6 {
            self.active_root_indices.extend(0..total);
            self.prev_active_count = total;
            return;
        }

        let mut sorted: Vec<usize> = (0..total).collect();
        sorted.sort_by(|&a, &b| self.root_candidates[b].score.cmp(&self.root_candidates[a].score));

        let min_survivors = match self.params.play_mode {
            PlayMode::Entertain => self.multi_pv.max(4),
            _ => self.multi_pv.max(2),
        }
        .min(total);

        let best_score = self.root_candidates[sorted[0]].score;
        let has_mate = best_score > SCORE_MATE - 500;
        let halved = if self.prev_active_count == 0 {
            total.min(16)
        } else {
            (self.prev_active_count + 1) / 2
        }
        .max(min_survivors);

        let k = if has_mate {
            min_survivors
        } else {
            let tol = self.uncertainty_cp.max(40);
            let close_count = sorted
                .iter()
                .filter(|&&idx| best_score - self.root_candidates[idx].score <= tol)
                .count();
            halved.max(close_count).min(total.min(12))
        };

        match self.params.play_mode {
            PlayMode::Normal | PlayMode::HumanPractical => {
                self.active_root_indices.extend(sorted.into_iter().take(k));
            }
            PlayMode::Entertain => {
                let mut picked = Vec::with_capacity(k);
                for &idx in sorted.iter().take(2) {
                    picked.push(idx);
                }
                let target = self.params.target_score;
                let mut by_target = sorted.clone();
                by_target.sort_by_key(|&idx| (self.root_candidates[idx].score - target).abs());
                for idx in by_target {
                    if picked.len() >= k {
                        break;
                    }
                    if !picked.contains(&idx) {
                        picked.push(idx);
                    }
                }
                self.active_root_indices = picked;
            }
            PlayMode::WorstMove => {
                sorted.reverse();
                self.active_root_indices.extend(sorted.into_iter().take(k));
            }
        }
        self.prev_active_count = self.active_root_indices.len();
    }

    fn finalize_root_iteration(&mut self, board: &Board, now_ms: u64) {
        if self.stop_requested || self.time_mgr.should_stop_hard(now_ms, self.nodes) {
            return;
        }

        let mut ranked: Vec<usize> = (0..self.root_candidates.len()).collect();
        ranked.sort_by(|&a, &b| self.root_candidates[b].score.cmp(&self.root_candidates[a].score));

        let true_best_idx = ranked[0];
        let true_best_score = self.root_candidates[true_best_idx].score;
        let second_score = if ranked.len() > 1 {
            self.root_candidates[ranked[1]].score
        } else {
            true_best_score
        };

        let depth_swing = if self.completed_depth > 0 {
            (true_best_score - self.prev_depth_score).abs()
        } else {
            0
        };
        let pv_spread = (true_best_score - second_score).abs().min(400);
        let bd = evaluate_breakdown(board, &self.params, self.handicap_baseline_black_cp);
        let iv = self.conformal.interval(
            true_best_score,
            board.ply(),
            bd.attack.abs() + bd.king_safety.abs(),
            pv_spread,
        );
        self.uncertainty_cp = depth_swing.max(pv_spread / 2).max(iv.half_width);
        self.ci_lo = iv.ci_lo;
        self.ci_hi = iv.ci_hi;
        self.difficulty = iv.difficulty;

        let chosen_idx = self.select_mode_candidate(&ranked, true_best_score);
        let chosen = &self.root_candidates[chosen_idx];

        self.pv_changed = self.completed_depth > 0 && self.prev_best_move != chosen.mv;
        if self.pv_changed {
            self.best_move_flips += 1;
        }
        self.prev_best_move = chosen.mv;
        self.prev_depth_score = true_best_score;

        self.completed_depth = self.current_depth;
        self.best_move = chosen.mv;
        self.best_score = chosen.score;
        self.best_pv = chosen.pv.clone();
        self.depth_trace.push((
            self.completed_depth,
            self.best_score,
            self.best_move.to_usi(),
            self.best_pv.len(),
        ));

        self.flush_shared_nodes();
        if self.silent_helper {
            self.completed_depth = self.current_depth;
            self.current_depth = self.current_depth.saturating_add(1);
            return;
        }
        // Emit MultiPV info lines
        let emit_count = self.multi_pv.min(ranked.len());
        let elapsed = self.time_mgr.elapsed_ms(now_ms).max(1);
        let total_nodes = self.total_reported_nodes();
        let nps = total_nodes.saturating_mul(1000) / elapsed;
        for rank_i in 0..emit_count {
            let c = &self.root_candidates[ranked[rank_i]];
            let score_str = format_usi_score(c.score);
            let pv_str = c.pv.iter().map(|m| m.to_usi()).collect::<Vec<_>>().join(" ");
            if self.multi_pv > 1 {
                self.output_lines.push(format!(
                    "info depth {} seldepth {} multipv {} score {} nodes {} nps {} time {} pv {}",
                    self.completed_depth,
                    self.seldepth.max(self.completed_depth as usize),
                    rank_i + 1,
                    score_str,
                    total_nodes,
                    nps,
                    elapsed,
                    pv_str
                ));
            } else {
                self.output_lines.push(format!(
                    "info depth {} seldepth {} score {} nodes {} nps {} time {} pv {}",
                    self.completed_depth,
                    self.seldepth.max(self.completed_depth as usize),
                    score_str,
                    total_nodes,
                    nps,
                    elapsed,
                    pv_str
                ));
            }
        }

        let bd = evaluate_breakdown(board, &self.params, self.handicap_baseline_black_cp);
        let ease = (100 - self.difficulty).clamp(0, 100);
        self.output_lines.push(format!(
            "info string breakdown material={} positional={} king_safety={} attack={} mobility={} connectivity={} uncertainty={} ease={} ci_lo={} ci_hi={} difficulty={}",
            bd.material,
            bd.positional,
            bd.king_safety,
            bd.attack,
            bd.mobility,
            bd.connectivity,
            self.uncertainty_cp,
            ease,
            self.ci_lo,
            self.ci_hi,
            self.difficulty
        ));

        self.current_depth = self.current_depth.saturating_add(1);
    }

    fn select_mode_candidate(&self, ranked: &[usize], true_best_score: i32) -> usize {
        match self.params.play_mode {
            PlayMode::Normal => ranked[0],
            PlayMode::HumanPractical => {
                let scale_mult = if self.time_mgr.time_scale == TimeScale::Blitz
                    || self.time_mgr.in_time_trouble
                {
                    135
                } else {
                    90
                };
                let tau = (self.params.fluctuation_margin * scale_mult / 100).max(15) as f64;
                let pw = self.params.practicality_weight;

                let mut adjusted: Vec<(usize, i32)> = ranked
                    .iter()
                    .take(8)
                    .map(|&idx| {
                        let c = &self.root_candidates[idx];
                        let mut adj = c.score + c.naturalness_prior * pw / 100;
                        if true_best_score < -80 {
                            adj += c.tactical_sharpness * pw / 100;
                        } else if c.is_obvious_blunder {
                            adj -= 80 * pw / 100;
                        }
                        (idx, adj)
                    })
                    .collect();

                let max_adj = adjusted.iter().map(|&(_, s)| s).max().unwrap_or(true_best_score);
                let window = (tau as i32 * 2).max(30);
                adjusted.retain(|&(_, s)| s >= max_adj - window);

                let mut weights: Vec<f64> = Vec::with_capacity(adjusted.len());
                let mut sum_w = 0.0f64;
                for &(_, s) in &adjusted {
                    let w = ((s - max_adj) as f64 / tau).exp();
                    weights.push(w);
                    sum_w += w;
                }
                if sum_w <= 0.0 {
                    return ranked[0];
                }
                let r_u64 = splitmix64(self.search_seed ^ (self.completed_depth as u64));
                let r_unit = ((r_u64 % 10_000) as f64) / 10_000.0;
                let mut acc = 0.0f64;
                for (i, w) in weights.iter().enumerate() {
                    acc += w / sum_w;
                    if r_unit <= acc {
                        return adjusted[i].0;
                    }
                }
                adjusted[0].0
            }
            PlayMode::Entertain => {
                let target = self.params.target_score;
                let margin = self.params.entertain_margin;

                if true_best_score <= target + margin {
                    if self.params.miss_mate_in_entertain && true_best_score > SCORE_MATE - 500 {
                        if let Some(&non_mate) = ranked.iter().find(|&&idx| {
                            let s = self.root_candidates[idx].score;
                            s <= SCORE_MATE - 500 && s > -SCORE_MATE + 500
                        }) {
                            return non_mate;
                        }
                    }
                    return ranked[0];
                }

                let mut best_idx = ranked[0];
                let mut best_cost = i32::MAX;
                for &idx in ranked {
                    let c = &self.root_candidates[idx];
                    if c.score <= -SCORE_MATE + 500 {
                        continue;
                    }
                    if self.params.miss_mate_in_entertain && c.score > SCORE_MATE - 500 {
                        continue;
                    }
                    let mut cost = (c.score - target).abs();
                    if self.params.avoid_obvious_blunder && c.is_obvious_blunder {
                        cost += 400;
                    }
                    if c.is_reversal {
                        cost += 120;
                    }
                    if cost < best_cost {
                        best_cost = cost;
                        best_idx = idx;
                    }
                }
                best_idx
            }
            PlayMode::WorstMove => {
                let mut worst_idx = ranked[ranked.len() - 1];
                let mut worst_score = i32::MAX;
                for &idx in ranked.iter().rev() {
                    let s = self.root_candidates[idx].score;
                    if self.params.avoid_immediate_mate && s <= -SCORE_MATE + 4 {
                        continue;
                    }
                    if s < worst_score {
                        worst_score = s;
                        worst_idx = idx;
                    }
                }
                worst_idx
            }
        }
    }

    fn finish_search(&mut self, board: &mut Board) {
        while board.ply() > 0 {
            board.unmake_move();
        }
        self.stack.clear();
        self.flush_shared_nodes();
        if let Some(stop) = &self.shared_stop {
            stop.store(true, Ordering::Release);
        }
        if self.silent_helper {
            self.finished = true;
            return;
        }
        let disable_resign = matches!(
            self.params.play_mode,
            PlayMode::Entertain | PlayMode::WorstMove
        );
        if self.best_move.is_none() {
            self.output_lines.push("bestmove resign".to_string());
        } else if !disable_resign
            && self.completed_depth >= 3
            && self.best_score <= self.resign_threshold
        {
            self.output_lines.push("bestmove resign".to_string());
        } else {
            self.output_lines
                .push(format!("bestmove {}", self.best_move.to_usi()));
        }
        self.finished = true;
    }

    fn push_frame(
        &mut self,
        depth: i8,
        alpha: i32,
        beta: i32,
        ply: usize,
        pv_node: bool,
        allow_null: bool,
        in_check: bool,
        prev_to: usize,
    ) {
        if ply < MAX_PLY {
            self.pv_len[ply] = 0;
        }
        self.stack.push(SearchFrame {
            depth,
            alpha,
            orig_alpha: alpha,
            beta,
            ply,
            pv_node,
            in_check,
            allow_null,
            prev_to: prev_to.min(81),
            phase: FramePhase::Init,
            tt_move: KijuMove::NONE,
            move_start: self.move_buf.len(),
            move_end: self.move_buf.len(),
            move_idx: 0,
            best_move: KijuMove::NONE,
            best_score: -SCORE_INF,
            child_is_pv: false,
            child_is_reduced: false,
            child_move: KijuMove::NONE,
        });
    }

    fn return_from_frame(
        &mut self,
        board: &mut Board,
        score: i32,
        now_ms: u64,
    ) {
        let frame = self.stack.pop().expect("stack must not be empty");
        self.move_buf.truncate(frame.move_start);
        if frame.ply > 0 {
            board.unmake_move();
            self.acc_ply = self.acc_ply.saturating_sub(1);
        }

        if let Some(parent) = self.stack.last_mut() {
            match parent.phase {
                FramePhase::NullMoveWait => {
                    let null_score = -score;
                    if null_score >= parent.beta {
                        let beta = parent.beta;
                        self.return_from_frame(board, beta, now_ms);
                        return;
                    }
                    parent.phase = FramePhase::GenerateMoves;
                }
                FramePhase::AfterChild => {
                    let child_score = -score;
                    if parent.child_is_reduced && child_score > parent.alpha {
                        self.lmr_researches += 1;
                        parent.child_is_reduced = false;
                        parent.child_is_pv = true;
                        if board.make_move(parent.child_move) {
                            let next_depth = parent.depth - 1 + if board.in_check() { 1 } else { 0 };
                            let next_alpha = -parent.beta;
                            let next_beta = -parent.alpha;
                            let next_ply = parent.ply + 1;
                            let in_chk = board.in_check();
                            let c_to = parent.child_move.to_sq() as usize;
                            self.push_frame(next_depth, next_alpha, next_beta, next_ply, true, true, in_chk, c_to);
                            return;
                        }
                    } else if !parent.child_is_pv && child_score > parent.alpha && child_score < parent.beta {
                        parent.child_is_pv = true;
                        if board.make_move(parent.child_move) {
                            let next_depth = parent.depth - 1 + if board.in_check() { 1 } else { 0 };
                            let next_alpha = -parent.beta;
                            let next_beta = -parent.alpha;
                            let next_ply = parent.ply + 1;
                            let in_chk = board.in_check();
                            let c_to = parent.child_move.to_sq() as usize;
                            self.push_frame(next_depth, next_alpha, next_beta, next_ply, true, true, in_chk, c_to);
                            return;
                        }
                    }

                    if child_score > parent.best_score {
                        parent.best_score = child_score;
                        parent.best_move = parent.child_move;
                        let p_ply = parent.ply;
                        let c_move = parent.child_move;
                        if p_ply < MAX_PLY {
                            self.pv_table[p_ply][0] = c_move;
                            let c_ply = p_ply + 1;
                            let c_len = if c_ply < MAX_PLY {
                                self.pv_len[c_ply].min(MAX_PLY - 1 - p_ply)
                            } else {
                                0
                            };
                            for i in 0..c_len {
                                self.pv_table[p_ply][1 + i] = self.pv_table[c_ply][i];
                            }
                            self.pv_len[p_ply] = 1 + c_len;
                        }
                    }
                    if child_score > parent.alpha {
                        parent.alpha = child_score;
                    }
                    parent.phase = FramePhase::IterateMoves;
                }
                _ => {}
            }
        } else if self.use_root_candidates() {
            // Completed one root candidate at ply 1
            if self.root_cursor < self.active_root_indices.len() {
                let cand_idx = self.active_root_indices[self.root_cursor];
                let mv = self.root_candidates[cand_idx].mv;
                let cand_score = -score;
                self.root_candidates[cand_idx].nodes_spent +=
                    self.nodes.saturating_sub(self.cand_start_nodes);
                if self.root_cand_null_probe {
                    self.root_cand_null_probe = false;
                    if !self.stop_requested
                        && !self.time_mgr.should_stop_hard(now_ms, self.nodes)
                        && cand_score > self.root_cand_kth_score
                    {
                        self.root_cand_force_full = true;
                        return;
                    }
                    self.root_candidates[cand_idx].score = cand_score;
                    self.root_cursor += 1;
                } else {
                    self.root_candidates[cand_idx].score = cand_score;
                    let c_len = self.pv_len[1];
                    let mut full_pv = Vec::with_capacity(1 + c_len);
                    full_pv.push(mv);
                    full_pv.extend_from_slice(&self.pv_table[1][..c_len]);
                    self.root_candidates[cand_idx].pv = full_pv;
                    self.root_cursor += 1;
                }
            }
        } else {
            // Single-PV root iteration completed
            if !self.stop_requested && !self.time_mgr.should_stop_hard(now_ms, self.nodes) {
                if self.asp_active && (score <= self.asp_alpha || score >= self.asp_beta) {
                    if self.asp_delta >= 600 {
                        self.asp_alpha = -SCORE_INF;
                        self.asp_beta = SCORE_INF;
                        self.asp_active = false;
                    } else {
                        self.asp_delta = (self.asp_delta * 2).min(1200);
                        if score <= self.asp_alpha {
                            self.asp_alpha = (score - self.asp_delta).max(-SCORE_INF);
                        }
                        if score >= self.asp_beta {
                            self.asp_beta = (score + self.asp_delta).min(SCORE_INF);
                        }
                    }
                    return;
                }
                self.asp_active = false;
                let r_len = self.pv_len[0];
                let first_mv = if r_len > 0 {
                    self.pv_table[0][0]
                } else {
                    KijuMove::NONE
                };
                self.pv_changed = self.completed_depth > 0
                    && !first_mv.is_none()
                    && self.prev_best_move != first_mv;
                if self.pv_changed {
                    self.best_move_flips += 1;
                }
                let depth_swing = if self.completed_depth > 0 {
                    (score - self.prev_depth_score).abs()
                } else {
                    0
                };
                let bd = evaluate_breakdown(board, &self.params, self.handicap_baseline_black_cp);
                let iv = self.conformal.interval(
                    score,
                    board.ply(),
                    bd.attack.abs() + bd.king_safety.abs(),
                    depth_swing,
                );
                self.uncertainty_cp = depth_swing.max(iv.half_width);
                self.ci_lo = iv.ci_lo;
                self.ci_hi = iv.ci_hi;
                self.difficulty = iv.difficulty;
                self.prev_depth_score = score;

                self.completed_depth = self.current_depth;
                self.best_score = score;
                if !first_mv.is_none() {
                    self.best_move = first_mv;
                    self.prev_best_move = first_mv;
                    self.best_pv.clear();
                    self.best_pv.extend_from_slice(&self.pv_table[0][..r_len]);
                }
                self.depth_trace.push((
                    self.completed_depth,
                    self.best_score,
                    self.best_move.to_usi(),
                    self.best_pv.len(),
                ));
                self.emit_info(board, now_ms);
                self.current_depth = self.current_depth.saturating_add(1);
            }
        }
    }

    fn emit_info(&mut self, board: &Board, now_ms: u64) {
        self.flush_shared_nodes();
        if self.silent_helper {
            return;
        }
        let elapsed = self.time_mgr.elapsed_ms(now_ms).max(1);
        let total_nodes = self.total_reported_nodes();
        let nps = total_nodes.saturating_mul(1000) / elapsed;
        let score_str = format_usi_score(self.best_score);
        let pv_str = self
            .best_pv
            .iter()
            .map(|m| m.to_usi())
            .collect::<Vec<_>>()
            .join(" ");
        self.output_lines.push(format!(
            "info depth {} seldepth {} score {} nodes {} nps {} time {} pv {}",
            self.completed_depth,
            self.seldepth.max(self.completed_depth as usize),
            score_str,
            total_nodes,
            nps,
            elapsed,
            pv_str
        ));
        let bd = evaluate_breakdown(board, &self.params, self.handicap_baseline_black_cp);
        let ease = (100 - self.difficulty).clamp(0, 100);
        self.output_lines.push(format!(
            "info string breakdown material={} positional={} king_safety={} attack={} mobility={} connectivity={} uncertainty={} ease={} ci_lo={} ci_hi={} difficulty={}",
            bd.material,
            bd.positional,
            bd.king_safety,
            bd.attack,
            bd.mobility,
            bd.connectivity,
            self.uncertainty_cp,
            ease,
            self.ci_lo,
            self.ci_hi,
            self.difficulty
        ));
    }

    fn step_frame(&mut self, board: &mut Board, tt: &TranspositionTable, now_ms: u64) {
        let top_idx = self.stack.len() - 1;
        let phase = self.stack[top_idx].phase;
        let ply = self.stack[top_idx].ply;
        let depth = self.stack[top_idx].depth;
        let alpha = self.stack[top_idx].alpha;
        let beta = self.stack[top_idx].beta;
        let pv_node = self.stack[top_idx].pv_node;
        let in_check = self.stack[top_idx].in_check;
        let allow_null = self.stack[top_idx].allow_null;

        match phase {
            FramePhase::Init => {
                self.bump_nodes();
                if ply > self.seldepth {
                    self.seldepth = ply;
                }

                if ply > 0 {
                    match board.check_repetition() {
                        RepetitionStatus::Draw => {
                            let draw_score = if ply % 2 == 0 {
                                -self.params.contempt_cp
                            } else {
                                self.params.contempt_cp
                            };
                            self.return_from_frame(board, draw_score, now_ms);
                            return;
                        }
                        RepetitionStatus::PerpetualCheckWin => {
                            self.return_from_frame(board, SCORE_MATE - ply as i32, now_ms);
                            return;
                        }
                        RepetitionStatus::PerpetualCheckLoss => {
                            self.return_from_frame(board, -SCORE_MATE + ply as i32, now_ms);
                            return;
                        }
                        RepetitionStatus::None => {}
                    }
                }

                if depth <= 0 || ply >= MAX_PLY - 1 {
                    let q = self.qsearch(board, tt, alpha, beta, ply, 0);
                    self.return_from_frame(board, q, now_ms);
                    return;
                }

                // Fast 1-ply mate check
                if self.params.search_params.mate_search_ply >= 1 {
                    if let Some(mate_mv) = board.find_mate_1ply() {
                        if ply < MAX_PLY {
                            self.pv_table[ply][0] = mate_mv;
                            self.pv_len[ply] = 1;
                        }
                        self.return_from_frame(board, SCORE_MATE - (ply as i32 + 1), now_ms);
                        return;
                    }
                }

                // Bounded in-tree 3-ply mate detection for threatening endgame positions
                if self.params.search_params.mate_search_ply >= 3
                    && !in_check
                    && ply > 0
                    && ply <= 4
                    && depth >= 5
                {
                    let stm = board.side_to_move();
                    if let Some(ek) = board.king_square(stm.flip()) {
                        let near = crate::bitboard::STEP_KING[ek as usize]
                            | crate::bitboard::KING_RING_DIST2[ek as usize];
                        if (near & board.color_bb(stm)) != 0 {
                            if let Some(mate_pv) = crate::mate::find_mate_n_ply(board, 3, 300) {
                                if !mate_pv.is_empty() {
                                    if ply < MAX_PLY {
                                        let copy_len = mate_pv.len().min(MAX_PLY - ply);
                                        for (k, &m) in mate_pv.iter().take(copy_len).enumerate() {
                                            self.pv_table[ply][k] = m;
                                        }
                                        self.pv_len[ply] = copy_len;
                                    }
                                    let mate_score =
                                        SCORE_MATE - (ply as i32 + mate_pv.len() as i32);
                                    self.return_from_frame(board, mate_score, now_ms);
                                    return;
                                }
                            }
                        }
                    }
                }

                let key = board.zobrist();
                let mut tt_move = KijuMove::NONE;
                self.tt_probes += 1;
                if let Some((tm, tscore, tdepth, tbound)) = tt.probe(key, ply) {
                    self.tt_hits += 1;
                    tt_move = tm;
                    if !pv_node && tdepth >= depth {
                        let cutoff = match tbound {
                            Bound::Exact => true,
                            Bound::Lower => tscore >= beta,
                            Bound::Upper => tscore <= alpha,
                            Bound::None => false,
                        };
                        if cutoff {
                            if !tm.is_none() && ply < MAX_PLY {
                                self.pv_table[ply][0] = tm;
                                self.pv_len[ply] = 1;
                            }
                            self.return_from_frame(board, tscore, now_ms);
                            return;
                        }
                    }
                }
                self.stack[top_idx].tt_move = tt_move;

                // Internal Iterative Reduction (IIR) when TT move is missing
                if tt_move.is_none() && depth >= 4 {
                    self.stack[top_idx].depth = depth - 1;
                }
                let depth = self.stack[top_idx].depth;

                // Reverse Futility Pruning (RFP) - suppressed in high-uncertainty nodes
                let sp = self.params.search_params;
                let high_uncertainty = self.uncertainty_cp >= 180 && depth <= 3;
                if !pv_node && !in_check && !high_uncertainty && depth <= sp.rfp_max_depth {
                    let static_eval = self.eval_leaf(board);
                    let rfp_margin = sp.rfp_margin_per_depth * (depth as i32);
                    if static_eval - rfp_margin >= beta {
                        self.return_from_frame(board, static_eval, now_ms);
                        return;
                    }
                }

                // Null move pruning - suppressed in high-uncertainty nodes
                if allow_null && !pv_node && !in_check && !high_uncertainty && depth >= sp.null_move_min_depth {
                    let static_eval = self.eval_leaf(board);
                    if static_eval >= beta {
                        board.make_null_move();
                        if self.acc_ply + 1 < self.acc_stack.len() {
                            self.acc_stack[self.acc_ply + 1] = self.acc_stack[self.acc_ply];
                        }
                        self.acc_ply += 1;
                        self.stack[top_idx].phase = FramePhase::NullMoveWait;
                        let r = sp.null_move_base_r
                            + if depth >= sp.null_move_deep_threshold { 1 } else { 0 };
                        self.push_frame(
                            (depth - 1 - r).max(0),
                            -beta,
                            -beta + 1,
                            ply + 1,
                            false,
                            false,
                            false,
                            81,
                        );
                        return;
                    }
                }

                self.stack[top_idx].phase = FramePhase::GenerateMoves;
            }
            FramePhase::GenerateMoves => {
                self.raw_move_scratch.clear();
                let mut raw = std::mem::take(&mut self.raw_move_scratch);
                board.generate_legal_moves(&mut raw);
                if raw.is_empty() {
                    self.raw_move_scratch = raw;
                    let mate_score = if in_check { -SCORE_MATE + ply as i32 } else { 0 };
                    self.return_from_frame(board, mate_score, now_ms);
                    return;
                }
                if ply == 0 && !self.banned_root_moves.is_empty() {
                    let has_safe = raw.iter().any(|m| !self.banned_root_moves.contains(m));
                    if has_safe {
                        raw.retain(|m| !self.banned_root_moves.contains(m));
                    }
                }

                let tt_move = self.stack[top_idx].tt_move;
                let prev_to = self.stack[top_idx].prev_to;
                let start = self.move_buf.len();
                for &mv in &raw {
                    let s = self.score_move(board, mv, tt_move, ply, prev_to);
                    self.move_buf.push((mv, s));
                }
                self.raw_move_scratch = raw;
                let end = self.move_buf.len();

                self.stack[top_idx].move_start = start;
                self.stack[top_idx].move_end = end;
                self.stack[top_idx].move_idx = 0;
                self.stack[top_idx].phase = FramePhase::IterateMoves;
            }
            FramePhase::IterateMoves => {
                let frame = &mut self.stack[top_idx];
                let count = frame.move_end.saturating_sub(frame.move_start);
                if frame.alpha >= frame.beta || frame.move_idx >= count {
                    let best_score = frame.best_score;
                    let best_move = frame.best_move;
                    let orig_alpha = frame.orig_alpha;
                    let beta = frame.beta;

                    if best_score >= beta && !best_move.is_none() {
                        if !best_move.is_drop() && board.piece_at(best_move.to_sq()).is_none() {
                            if ply < MAX_PLY && self.killers[ply][0] != best_move {
                                self.killers[ply][1] = self.killers[ply][0];
                                self.killers[ply][0] = best_move;
                            }
                            if let Some(p) = board.piece_at(best_move.from_sq()) {
                                let h = &mut self.history[p.kind.index()][best_move.to_sq() as usize];
                                *h = (*h + (depth as i32) * (depth as i32)).min(100_000);
                                let cmh_idx =
                                    (frame.prev_to.min(81) * 14 + p.kind.index()) * 81 + (best_move.to_sq() as usize);
                                let c = &mut self.cmh[cmh_idx];
                                *c = (*c as i32 + (depth as i32) * (depth as i32) * 4).clamp(-16_000, 16_000) as i16;
                            }
                        }
                    }

                    let bound = if best_score <= orig_alpha {
                        Bound::Upper
                    } else if best_score >= beta {
                        Bound::Lower
                    } else {
                        Bound::Exact
                    };
                    tt.store(board.zobrist(), best_move, best_score, depth, bound, ply);
                    self.return_from_frame(board, best_score, now_ms);
                    return;
                }

                let idx = frame.move_idx;
                let abs_pos = frame.move_start + idx;
                let end_pos = frame.move_end;
                frame.move_idx += 1;

                // Incremental selection sort: pick highest-scored move into abs_pos
                let mut best_i = abs_pos;
                let mut best_s = self.move_buf[abs_pos].1;
                for j in (abs_pos + 1)..end_pos {
                    if self.move_buf[j].1 > best_s {
                        best_s = self.move_buf[j].1;
                        best_i = j;
                    }
                }
                if best_i != abs_pos {
                    self.move_buf.swap(abs_pos, best_i);
                }
                let (mv, _) = self.move_buf[abs_pos];

                let is_quiet = mv.is_drop() || board.piece_at(mv.to_sq()).is_none();

                let sp = self.params.search_params;
                let see_thresh = (if mv.is_drop() {
                    -150
                } else {
                    -60 * (depth as i32)
                }) + sp.sacrifice_see_margin;
                let want_see_prune = !pv_node
                    && !in_check
                    && depth <= 3
                    && idx >= 1
                    && !mv.is_promote()
                    && !board.see_ge(mv, see_thresh);

                // Futility Pruning for quiet moves at shallow depth (exempt checks after make_move)
                let want_futility_prune = if !want_see_prune
                    && !pv_node
                    && !in_check
                    && depth <= sp.futility_max_depth
                    && is_quiet
                    && idx >= 1
                {
                    let _ = frame;
                    let static_eval = self.eval_leaf(board);
                    let futility_margin = sp.futility_margin_per_depth * (depth as i32);
                    static_eval + futility_margin <= alpha
                } else {
                    false
                };

                let cap = if !mv.is_drop() { board.piece_at(mv.to_sq()) } else { None };
                if !board.make_move(mv) {
                    return;
                }
                let next_in_check = board.in_check();
                if !next_in_check && (want_see_prune || want_futility_prune) {
                    board.unmake_move();
                    return;
                }
                if self.acc_ply + 1 < self.acc_stack.len() {
                    let (prev_slice, next_slice) = self.acc_stack.split_at_mut(self.acc_ply + 1);
                    self.nnue.update_accumulator_for_move(
                        &prev_slice[self.acc_ply],
                        &mut next_slice[0],
                        board,
                        mv,
                        cap,
                    );
                }
                self.acc_ply += 1;

                let near_enemy_king = board
                    .king_square(board.side_to_move())
                    .map(|ek| {
                        let df = ((mv.to_sq() / 9) as i32 - (ek / 9) as i32).abs();
                        let dr = ((mv.to_sq() % 9) as i32 - (ek % 9) as i32).abs();
                        df.max(dr) <= 2
                    })
                    .unwrap_or(false);
                let ext = if next_in_check {
                    1
                } else if sp.king_danger_extension
                    && near_enemy_king
                    && (!is_quiet || mv.is_promote())
                    && ply <= 12
                {
                    1
                } else {
                    0
                };
                let mut reduction = 0i8;
                if depth >= sp.lmr_min_depth
                    && idx >= sp.lmr_min_move_idx
                    && is_quiet
                    && !in_check
                    && !next_in_check
                {
                    let d_idx = (depth as usize).clamp(1, 31);
                    let m_idx = idx.clamp(1, 63);
                    reduction = self.lmr_table[d_idx][m_idx];
                    if pv_node {
                        reduction = (reduction - 1).max(0);
                    }
                    if sp.tactical_lmr_relief != 0
                        && (near_enemy_king
                            || mv.is_promote()
                            || mv.to_sq() / 9 == 0
                            || mv.to_sq() / 9 == 8)
                    {
                        reduction -= sp.tactical_lmr_relief;
                    }
                    reduction = reduction.clamp(0, (depth - 2).max(0));
                }

                if reduction > 0 {
                    self.lmr_searches += 1;
                }

                let next_depth = (depth - 1 + ext - reduction).max(0);
                let is_first = idx == 0;

                let frame = &mut self.stack[top_idx];
                frame.child_move = mv;
                frame.child_is_pv = is_first && pv_node;
                frame.child_is_reduced = reduction > 0;
                frame.phase = FramePhase::AfterChild;

                let (next_alpha, next_beta) = if is_first && pv_node {
                    (-beta, -alpha)
                } else {
                    (-alpha - 1, -alpha)
                };

                self.push_frame(
                    next_depth,
                    next_alpha,
                    next_beta,
                    ply + 1,
                    is_first && pv_node,
                    true,
                    next_in_check,
                    mv.to_sq() as usize,
                );
            }
            _ => {}
        }
    }

    fn score_move(&self, board: &Board, mv: KijuMove, tt_move: KijuMove, ply: usize, prev_to: usize) -> i32 {
        if mv == tt_move {
            return 1_000_000;
        }
        if mv.is_drop() {
            let see_val = board.see(mv);
            if see_val < 0 {
                return -50_000 + see_val;
            }
            return 0;
        }
        if !mv.is_drop() {
            if let Some(victim) = board.piece_at(mv.to_sq()) {
                let attacker_val = board
                    .piece_at(mv.from_sq())
                    .map(|p| piece_material_cp(p.kind))
                    .unwrap_or(100);
                let base_cap = piece_material_cp(victim.kind) * 10
                    - attacker_val
                    + if mv.is_promote() { 250 } else { 0 };
                return if board.see_ge(mv, 0) {
                    500_000 + base_cap
                } else {
                    100_000 + base_cap
                };
            }
        }
        if ply < MAX_PLY {
            if self.killers[ply][0] == mv {
                return 400_000;
            }
            if self.killers[ply][1] == mv {
                return 350_000;
            }
        }
        let div = if self.helper_id > 0 {
            (((mv.raw() as u64).wrapping_mul(self.search_seed)) & 15) as i32
        } else {
            0
        };
        if mv.is_drop() {
            let see_val = board.see(mv);
            if see_val < 0 {
                return -50_000 + see_val;
            }
            return div;
        }
        if !mv.is_drop() {
            if let Some(p) = board.piece_at(mv.from_sq()) {
                let hist = self.history[p.kind.index()][mv.to_sq() as usize];
                let cmh_idx = (prev_to.min(81) * 14 + p.kind.index()) * 81 + (mv.to_sq() as usize);
                return hist + (self.cmh[cmh_idx] as i32) + div;
            }
        }
        if mv.is_promote() {
            return 50_000;
        }
        0
    }

    fn eval_leaf_lazy(&self, board: &Board, alpha: i32, beta: i32) -> i32 {
        if self.eval_mode == EvalMode::Hybrid
            && self.params.eval_noise == 0
            && self.params.skill_level == 20
        {
            let nw = self.params.search_params.nnue_weight_pct.clamp(0, 100);
            if nw <= 0 {
                return evaluate_with_params(board, &self.params, self.handicap_baseline_black_cp);
            }
            if nw < 100 {
                let classical =
                    evaluate_with_params(board, &self.params, self.handicap_baseline_black_cp);
                if classical >= beta + 350 || classical <= alpha - 350 {
                    return classical;
                }
                let mut nnue_cp = if self.acc_ply < self.acc_stack.len() {
                    self.nnue.evaluate_accumulator_styled(
                        &self.acc_stack[self.acc_ply],
                        board.side_to_move(),
                        self.params.head_weights,
                    )
                } else {
                    self.nnue.evaluate_styled(board, self.params.head_weights)
                };
                if self.params.handicap_mode {
                    let sign = if board.side_to_move() == crate::types::KijuColor::Black {
                        1
                    } else {
                        -1
                    };
                    nnue_cp -= self.handicap_baseline_black_cp * sign;
                }
                return (classical * (100 - nw) + nnue_cp * nw) / 100;
            }
        }
        self.eval_leaf(board)
    }

    fn eval_leaf(&self, board: &Board) -> i32 {
        let base = match self.eval_mode {
            EvalMode::Classical => {
                evaluate_with_params(board, &self.params, self.handicap_baseline_black_cp)
            }
            EvalMode::Nnue => {
                let mut raw = if self.acc_ply < self.acc_stack.len() {
                    self.nnue.evaluate_accumulator_styled(
                        &self.acc_stack[self.acc_ply],
                        board.side_to_move(),
                        self.params.head_weights,
                    )
                } else {
                    self.nnue.evaluate_styled(board, self.params.head_weights)
                };
                if self.params.handicap_mode {
                    let sign = if board.side_to_move() == crate::types::KijuColor::Black {
                        1
                    } else {
                        -1
                    };
                    raw -= self.handicap_baseline_black_cp * sign;
                }
                raw
            }
            EvalMode::Hybrid => {
                let nw = self.params.search_params.nnue_weight_pct.clamp(0, 100);
                if nw <= 0 {
                    evaluate_with_params(board, &self.params, self.handicap_baseline_black_cp)
                } else if nw >= 100 {
                    let mut nnue_cp = if self.acc_ply < self.acc_stack.len() {
                        self.nnue.evaluate_accumulator_styled(
                            &self.acc_stack[self.acc_ply],
                            board.side_to_move(),
                            self.params.head_weights,
                        )
                    } else {
                        self.nnue.evaluate_styled(board, self.params.head_weights)
                    };
                    if self.params.handicap_mode {
                        let sign = if board.side_to_move() == crate::types::KijuColor::Black {
                            1
                        } else {
                            -1
                        };
                        nnue_cp -= self.handicap_baseline_black_cp * sign;
                    }
                    nnue_cp
                } else {
                    let classical =
                        evaluate_with_params(board, &self.params, self.handicap_baseline_black_cp);
                    let mut nnue_cp = if self.acc_ply < self.acc_stack.len() {
                        self.nnue.evaluate_accumulator_styled(
                            &self.acc_stack[self.acc_ply],
                            board.side_to_move(),
                            self.params.head_weights,
                        )
                    } else {
                        self.nnue.evaluate_styled(board, self.params.head_weights)
                    };
                    if self.params.handicap_mode {
                        let sign = if board.side_to_move() == crate::types::KijuColor::Black {
                            1
                        } else {
                            -1
                        };
                        nnue_cp -= self.handicap_baseline_black_cp * sign;
                    }
                    (classical * (100 - nw) + nnue_cp * nw) / 100
                }
            }
        };
        let noise_cp =
            self.params.eval_noise + ((20 - self.params.skill_level as i32) * 18);
        if noise_cp <= 0 {
            return base;
        }
        let r_u64 = splitmix64(board.zobrist() ^ self.search_seed);
        let span = (noise_cp as u64) * 2 + 1;
        let offset = (r_u64 % span) as i32 - noise_cp;
        base + offset
    }

    fn qsearch(
        &mut self,
        board: &mut Board,
        tt: &TranspositionTable,
        mut alpha: i32,
        beta: i32,
        ply: usize,
        qply: usize,
    ) -> i32 {
        self.bump_nodes();
        let in_check = board.in_check();
        let key = board.zobrist();
        if !in_check {
            if let Some((_tm, tscore, _tdepth, tbound)) = tt.probe(key, ply + qply) {
                let cutoff = match tbound {
                    Bound::Exact => true,
                    Bound::Lower => tscore >= beta,
                    Bound::Upper => tscore <= alpha,
                    Bound::None => false,
                };
                if cutoff {
                    return tscore;
                }
            }
        }

        let max_qply = self.params.search_params.qsearch_max_depth as usize;
        if !in_check && qply >= max_qply {
            return self.eval_leaf_lazy(board, alpha, beta);
        }
        if in_check && qply >= max_qply.max(2) + 2 {
            return self.eval_leaf_lazy(board, alpha, beta);
        }
        if qply <= 1 && !in_check && self.params.search_params.mate_search_ply >= 1 {
            if board.find_mate_1ply().is_some() {
                return SCORE_MATE - ((ply + qply + 1) as i32);
            }
        }
        let orig_alpha = alpha;
        if !in_check {
            let stand_pat = self.eval_leaf_lazy(board, alpha, beta);
            if stand_pat >= beta {
                return beta;
            }
            if stand_pat > alpha {
                alpha = stand_pat;
            }
        }

        self.raw_move_scratch.clear();
        let mut raw = std::mem::take(&mut self.raw_move_scratch);
        if in_check {
            board.generate_legal_moves(&mut raw);
            if raw.is_empty() {
                self.raw_move_scratch = raw;
                return -SCORE_MATE + ((ply + qply) as i32);
            }
        } else {
            board.generate_tactical_moves(&mut raw);
        }

        let q_start = self.move_buf.len();
        for &mv in &raw {
            let s = if !mv.is_drop() {
                board
                    .piece_at(mv.to_sq())
                    .map(|p| piece_material_cp(p.kind) * 10)
                    .unwrap_or(0)
            } else {
                0
            } + if mv.is_promote() { 300 } else { 0 };
            self.move_buf.push((mv, s));
        }
        self.raw_move_scratch = raw;
        let q_end = self.move_buf.len();

        let mut best_mv = KijuMove::NONE;
        for i in q_start..q_end {
            let mut best_i = i;
            let mut best_s = self.move_buf[i].1;
            for j in (i + 1)..q_end {
                if self.move_buf[j].1 > best_s {
                    best_s = self.move_buf[j].1;
                    best_i = j;
                }
            }
            if best_i != i {
                self.move_buf.swap(i, best_i);
            }
            let mv = self.move_buf[i].0;

            if !in_check
                && !mv.is_promote()
                && !board.see_ge(mv, self.params.search_params.qsearch_see_margin)
            {
                continue;
            }
            let cap = if !mv.is_drop() { board.piece_at(mv.to_sq()) } else { None };
            if !board.make_move(mv) {
                continue;
            }
            if self.acc_ply + 1 < self.acc_stack.len() {
                let (prev_slice, next_slice) = self.acc_stack.split_at_mut(self.acc_ply + 1);
                self.nnue.update_accumulator_for_move(
                    &prev_slice[self.acc_ply],
                    &mut next_slice[0],
                    board,
                    mv,
                    cap,
                );
            }
            self.acc_ply += 1;
            let score = -self.qsearch(board, tt, -beta, -alpha, ply, qply + 1);
            board.unmake_move();
            self.acc_ply = self.acc_ply.saturating_sub(1);
            if score >= beta {
                self.move_buf.truncate(q_start);
                tt.store(key, mv, beta, 0, Bound::Lower, ply + qply);
                return beta;
            }
            if score > alpha {
                alpha = score;
                best_mv = mv;
            }
        }
        self.move_buf.truncate(q_start);
        let bound = if alpha > orig_alpha {
            Bound::Exact
        } else {
            Bound::Upper
        };
        tt.store(key, best_mv, alpha, 0, bound, ply + qply);
        alpha
    }
}

fn format_usi_score(score: i32) -> String {
    if score > SCORE_MATE - 500 {
        let ply = (SCORE_MATE - score).max(1);
        format!("mate {}", ply)
    } else if score < -SCORE_MATE + 500 {
        let ply = (SCORE_MATE + score).max(1);
        format!("mate -{}", ply)
    } else {
        format!("cp {}", score)
    }
}

#[inline]
fn splitmix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::time::GoLimits;

    #[test]
    fn aspiration_window_and_cmh_search_depth_4_cleanly() {
        let nnue = Arc::new(KijuNnue::builtin_default());
        let mut board = Board::startpos();
        let mut tt = TranspositionTable::new(4);
        let params = CompiledProfileParams::default();
        let limits = GoLimits {
            depth: Some(4),
            ..GoLimits::default()
        };
        let time_mgr = TimeManager::new(
            &limits,
            board.side_to_move(),
            0,
            0,
            false,
            100,
            4,
            0,
            None,
            0,
            PlayMode::Normal,
            params.human_time_pacing,
            false,
            42,
        );
        let mut searcher = Searcher::new(
            &mut board,
            time_mgr,
            -8000,
            params,
            0,
            42,
            1,
            nnue,
            EvalMode::Hybrid,
        );
        let mut steps = 0usize;
        while !searcher.step(&mut board, &mut tt, 4096, (steps as u64) * 5) && steps < 4096 {
            steps += 1;
        }
        assert!(searcher.is_finished());
        assert!(searcher.completed_depth_result() >= 4);
        assert!(!searcher.best_move_result().is_none());
    }

    #[test]
    fn avoids_meaningless_hanging_knight_drop_into_horse() {
        // White Horse on 9i attacks 8i; Black has Knight in hand and should not drop N*8i for free.
        let nnue = Arc::new(KijuNnue::builtin_default());
        let mut board = Board::from_sfen("4k4/9/9/9/9/9/9/9/+b3K4 b N 1").unwrap();
        let mut tt = TranspositionTable::new(4);
        let params = CompiledProfileParams::default();
        let limits = GoLimits {
            depth: Some(2),
            ..GoLimits::default()
        };
        let time_mgr = TimeManager::new(
            &limits,
            board.side_to_move(),
            0,
            0,
            false,
            100,
            2,
            0,
            None,
            0,
            PlayMode::Normal,
            params.human_time_pacing,
            false,
            42,
        );
        let mut searcher = Searcher::new(
            &mut board,
            time_mgr,
            -8000,
            params,
            0,
            42,
            1,
            nnue,
            EvalMode::Hybrid,
        );
        let mut steps = 0usize;
        while !searcher.step(&mut board, &mut tt, 4096, (steps as u64) * 5) && steps < 4096 {
            steps += 1;
        }
        assert_ne!(searcher.best_move_result().to_usi(), "N*8i");
    }

    #[test]
    fn root_successive_halving_prunes_candidates_while_respecting_multipv() {
        let nnue = Arc::new(KijuNnue::builtin_default());
        let mut board = Board::startpos();
        let mut tt = TranspositionTable::new(4);
        let params = CompiledProfileParams::default();
        let limits = GoLimits {
            depth: Some(4),
            ..GoLimits::default()
        };
        let time_mgr = TimeManager::new(
            &limits,
            board.side_to_move(),
            0,
            0,
            false,
            100,
            4,
            0,
            None,
            0,
            PlayMode::Normal,
            params.human_time_pacing,
            false,
            42,
        );
        let mut searcher = Searcher::new(
            &mut board,
            time_mgr,
            -8000,
            params,
            0,
            42,
            3,
            nnue.clone(),
            EvalMode::Hybrid,
        );
        let mut steps = 0usize;
        while !searcher.step(&mut board, &mut tt, 4096, (steps as u64) * 5) && steps < 4096 {
            steps += 1;
        }
        assert!(searcher.is_finished());
        assert!(searcher.completed_depth_result() >= 4);
        assert_eq!(searcher.prev_active_count, 30);
        assert!(searcher.output_lines.iter().any(|l| l.contains("multipv 3")));

        // HumanPractical mode still applies Successive Halving at depth 4
        let mut hp_board = Board::startpos();
        let mut hp_tt = TranspositionTable::new(4);
        let mut hp_params = CompiledProfileParams::default();
        hp_params.play_mode = PlayMode::HumanPractical;
        let hp_tm = TimeManager::new(
            &limits,
            hp_board.side_to_move(),
            0,
            0,
            false,
            100,
            4,
            0,
            None,
            0,
            PlayMode::HumanPractical,
            hp_params.human_time_pacing,
            false,
            42,
        );
        let mut hp_searcher = Searcher::new(
            &mut hp_board,
            hp_tm,
            -8000,
            hp_params,
            0,
            42,
            1,
            nnue,
            EvalMode::Hybrid,
        );
        let mut hp_steps = 0usize;
        while !hp_searcher.step(&mut hp_board, &mut hp_tt, 4096, (hp_steps as u64) * 5)
            && hp_steps < 4096
        {
            hp_steps += 1;
        }
        assert!(hp_searcher.is_finished());
        assert!(hp_searcher.prev_active_count < 30);
    }

    #[test]
    fn human_naturalness_prior_rewards_capture_and_advance() {
        let board = Board::startpos();
        let adv = board.parse_usi_move("7g7f").expect("7g7f");
        assert!(human_naturalness_prior(&board, adv) >= 15);
    }

    #[test]
    fn qsearch_prefers_shorter_mate_distance() {
        let mut board = Board::from_sfen("4k4/9/4G4/9/9/9/9/9/4K4 b G 1").expect("valid sfen");
        let mut tt = TranspositionTable::new(1);
        let mut searcher = Searcher::new(
            &mut board,
            TimeManager::new(
                &GoLimits::default(),
                crate::types::KijuColor::Black,
                0,
                0,
                false,
                100,
                4,
                0,
                None,
                0,
                PlayMode::Normal,
                crate::profile::HumanTimePacing::Off,
                false,
                1,
            ),
            -2000,
            CompiledProfileParams::default(),
            0,
            1,
            1,
            Arc::new(KijuNnue::builtin_default()),
            EvalMode::Classical,
        );
        let s0 = searcher.qsearch(&mut board, &mut tt, -SCORE_INF, SCORE_INF, 0, 0);
        let s2 = searcher.qsearch(&mut board, &mut tt, -SCORE_INF, SCORE_INF, 2, 0);
        assert!(s0 > s2, "expected shorter mate ({}) > deeper mate ({})", s0, s2);
    }

    #[test]
    fn root_check_evasion_dfpn_guard_bans_15ply_futile_drop_self_mate() {
        let mut board =
            Board::from_sfen("7k1/R4p1pp/5B3/9/9/9/9/9/K8 w g4p 1").expect("valid sfen");
        let mut tt = TranspositionTable::new(1);
        let mut limits = GoLimits::default();
        limits.depth = Some(4);
        let mut searcher = Searcher::new(
            &mut board,
            TimeManager::new(
                &limits,
                crate::types::KijuColor::White,
                0,
                0,
                false,
                100,
                4,
                0,
                None,
                0,
                PlayMode::Normal,
                crate::profile::HumanTimePacing::Off,
                false,
                1,
            ),
            -2000,
            CompiledProfileParams::default(),
            0,
            1,
            1,
            Arc::new(KijuNnue::builtin_default()),
            EvalMode::Classical,
        );
        while !searcher.step(&mut board, &mut tt, 50_000, 10) {}
        let bm = searcher.best_move.to_usi();
        assert_ne!(bm, "2a1a", "2a1a walks into 15-ply futile-drop mate");
        let banned: Vec<String> = searcher.banned_root_moves.iter().map(|m| m.to_usi()).collect();
        assert!(
            banned.iter().any(|m| m == "2a1a"),
            "expected 2a1a in banned_root_moves, got {:?}",
            banned
        );
    }

    #[test]
    fn real_game_move96_picks_entering_64_king_and_avoids_86_coffin() {
        let mut board = Board::from_sfen(
            "5Ssnl/2+B+R1n1k1/ppp1p1gp1/5pp1p/2KG5/3p+s2B1/PP4PPP/2r3G2/L6NL b GN2Psl2p 1",
        )
        .expect("valid sfen");
        let mut tt = TranspositionTable::new(4);
        let mut limits = GoLimits::default();
        limits.depth = Some(5);
        let mut searcher = Searcher::new(
            &mut board,
            TimeManager::new(
                &limits,
                crate::types::KijuColor::Black,
                0,
                0,
                false,
                100,
                4,
                0,
                None,
                0,
                PlayMode::Normal,
                crate::profile::HumanTimePacing::Off,
                false,
                1,
            ),
            -2000,
            CompiledProfileParams::default(),
            0,
            1,
            1,
            Arc::new(KijuNnue::builtin_default()),
            EvalMode::Classical,
        );
        while !searcher.step(&mut board, &mut tt, 100_000, 10) {}
        let bm = searcher.best_move.to_usi();
        assert!(
            bm != "7e8f" && bm != "7e8e",
            "must not walk into file-8 coffin, got {}",
            bm
        );
        assert!(
            matches!(bm.as_str(), "7e6d" | "P*7f"),
            "expected winning evasion 7e6d or P*7f, got {}",
            bm
        );
        assert!(
            searcher.best_score_result() > -500,
            "expected non-collapsing score > -500cp, got {}",
            searcher.best_score_result()
        );
    }
}
