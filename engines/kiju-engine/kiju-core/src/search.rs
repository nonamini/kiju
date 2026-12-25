//! Cooperative stepped PVS searcher (single-threaded Wasm friendly).
//! Uses an explicit `Vec<SearchFrame>` stack for the main tree so `step()` can yield
//! cleanly every `max_nodes` without losing search state.

use crate::board::{piece_material_cp, Board};
use crate::eval::{evaluate_breakdown, evaluate_with_params};
use crate::profile::CompiledProfileParams;
use crate::time::TimeManager;
use crate::tt::{Bound, TranspositionTable, SCORE_INF, SCORE_MATE};
use crate::types::{KijuMove, RepetitionStatus};

const MAX_PLY: usize = 64;
const MAX_QSEARCH_PLY: usize = 8;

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
    phase: FramePhase,
    tt_move: KijuMove,
    moves: Vec<(KijuMove, i32)>,
    move_idx: usize,
    best_move: KijuMove,
    best_score: i32,
    child_is_pv: bool,
    child_is_reduced: bool,
    child_move: KijuMove,
    pv: Vec<KijuMove>,
}

pub struct Searcher {
    stack: Vec<SearchFrame>,
    current_depth: u8,
    best_move: KijuMove,
    best_score: i32,
    best_pv: Vec<KijuMove>,
    completed_depth: u8,
    nodes: u64,
    seldepth: usize,
    time_mgr: TimeManager,
    killers: [[KijuMove; 2]; MAX_PLY],
    history: [[i32; 81]; 14],
    resign_threshold: i32,
    params: CompiledProfileParams,
    handicap_baseline_black_cp: i32,
    search_seed: u64,
    finished: bool,
    stop_requested: bool,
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
        Self {
            stack: Vec::with_capacity(MAX_PLY),
            current_depth: 1,
            best_move: KijuMove::NONE,
            best_score: 0,
            best_pv: Vec::new(),
            completed_depth: 0,
            nodes: 0,
            seldepth: 0,
            time_mgr,
            killers: [[KijuMove::NONE; 2]; MAX_PLY],
            history: [[0; 81]; 14],
            resign_threshold,
            params,
            handicap_baseline_black_cp,
            search_seed,
            finished: false,
            stop_requested: false,
            output_lines: Vec::new(),
        }
    }

    pub fn request_stop(&mut self) {
        self.stop_requested = true;
    }

    pub fn is_finished(&self) -> bool {
        self.finished
    }

    /// Executes up to `max_nodes` of search work. Returns `true` when search is complete.
    pub fn step(
        &mut self,
        board: &mut Board,
        tt: &mut TranspositionTable,
        max_nodes: u64,
        now_ms: u64,
    ) -> bool {
        if self.finished {
            return true;
        }

        // Immediate check: impasse win declaration or no legal moves
        if board.can_declare_impasse_win() {
            self.output_lines.push("bestmove win".to_string());
            self.finished = true;
            return true;
        }

        if self.stack.is_empty() && self.completed_depth == 0 {
            let mut root_moves = Vec::new();
            board.generate_legal_moves(&mut root_moves);
            if root_moves.is_empty() {
                self.output_lines.push("bestmove resign".to_string());
                self.finished = true;
                return true;
            }
            self.best_move = root_moves[0];
        }

        let slice_limit = self.nodes.saturating_add(max_nodes.max(1));

        while !self.finished {
            if self.stop_requested || self.time_mgr.should_stop_hard(now_ms, self.nodes) {
                self.finish_search(board);
                return true;
            }

            if self.stack.is_empty() {
                if self.current_depth > self.time_mgr.max_depth
                    || (self.completed_depth > 0 && self.time_mgr.should_stop_between_depths(now_ms))
                {
                    self.finish_search(board);
                    return true;
                }

                // Shortest-mate early exit when not forced to use full time
                if !self.time_mgr.use_full_time && self.completed_depth > 0 {
                    if self.best_score > SCORE_MATE - 500 {
                        let mate_ply = (SCORE_MATE - self.best_score).max(1) as u8;
                        if self.completed_depth >= mate_ply {
                            self.finish_search(board);
                            return true;
                        }
                    }
                }

                self.push_frame(
                    self.current_depth as i8,
                    -SCORE_INF,
                    SCORE_INF,
                    0,
                    true,
                    false,
                    board.in_check(),
                );
            }

            self.step_frame(board, tt, now_ms);

            if self.nodes >= slice_limit {
                break;
            }
        }

        self.finished
    }

    fn finish_search(&mut self, board: &mut Board) {
        while board.ply() > 0 {
            board.unmake_move();
        }
        self.stack.clear();
        if self.best_move.is_none() {
            self.output_lines.push("bestmove resign".to_string());
        } else if self.best_score <= self.resign_threshold {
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
    ) {
        self.stack.push(SearchFrame {
            depth,
            alpha,
            orig_alpha: alpha,
            beta,
            ply,
            pv_node,
            in_check,
            allow_null,
            phase: FramePhase::Init,
            tt_move: KijuMove::NONE,
            moves: Vec::new(),
            move_idx: 0,
            best_move: KijuMove::NONE,
            best_score: -SCORE_INF,
            child_is_pv: false,
            child_is_reduced: false,
            child_move: KijuMove::NONE,
            pv: Vec::new(),
        });
    }

    fn return_from_frame(
        &mut self,
        board: &mut Board,
        score: i32,
        child_pv: Vec<KijuMove>,
        now_ms: u64,
    ) {
        let frame = self.stack.pop().expect("stack must not be empty");
        if frame.ply > 0 {
            board.unmake_move();
        }

        if let Some(parent) = self.stack.last_mut() {
            match parent.phase {
                FramePhase::NullMoveWait => {
                    let null_score = -score;
                    if null_score >= parent.beta {
                        let beta = parent.beta;
                        self.return_from_frame(board, beta, Vec::new(), now_ms);
                        return;
                    }
                    parent.phase = FramePhase::GenerateMoves;
                }
                FramePhase::AfterChild => {
                    let child_score = -score;
                    if parent.child_is_reduced && child_score > parent.alpha {
                        // Re-search at full depth with full window
                        parent.child_is_reduced = false;
                        parent.child_is_pv = true;
                        if board.make_move(parent.child_move) {
                            let next_depth = parent.depth - 1 + if board.in_check() { 1 } else { 0 };
                            let next_alpha = -parent.beta;
                            let next_beta = -parent.alpha;
                            let next_ply = parent.ply + 1;
                            let in_chk = board.in_check();
                            self.push_frame(next_depth, next_alpha, next_beta, next_ply, true, true, in_chk);
                            return;
                        }
                    } else if !parent.child_is_pv && child_score > parent.alpha && child_score < parent.beta {
                        // PVS zero-window failed high: re-search with full window
                        parent.child_is_pv = true;
                        if board.make_move(parent.child_move) {
                            let next_depth = parent.depth - 1 + if board.in_check() { 1 } else { 0 };
                            let next_alpha = -parent.beta;
                            let next_beta = -parent.alpha;
                            let next_ply = parent.ply + 1;
                            let in_chk = board.in_check();
                            self.push_frame(next_depth, next_alpha, next_beta, next_ply, true, true, in_chk);
                            return;
                        }
                    }

                    if child_score > parent.best_score {
                        parent.best_score = child_score;
                        parent.best_move = parent.child_move;
                        parent.pv.clear();
                        parent.pv.push(parent.child_move);
                        parent.pv.extend_from_slice(&child_pv);
                    }
                    if child_score > parent.alpha {
                        parent.alpha = child_score;
                    }
                    parent.phase = FramePhase::IterateMoves;
                }
                _ => {}
            }
        } else {
            // Root iteration completed
            if !self.stop_requested && !self.time_mgr.should_stop_hard(now_ms, self.nodes) {
                self.completed_depth = self.current_depth;
                self.best_score = score;
                if !child_pv.is_empty() {
                    self.best_move = child_pv[0];
                    self.best_pv = child_pv;
                }
                self.emit_info(board, now_ms);
                self.current_depth = self.current_depth.saturating_add(1);
            }
        }
    }

    fn emit_info(&mut self, board: &Board, now_ms: u64) {
        let elapsed = self.time_mgr.elapsed_ms(now_ms).max(1);
        let nps = self.nodes.saturating_mul(1000) / elapsed;
        let score_str = if self.best_score > SCORE_MATE - 500 {
            let ply = (SCORE_MATE - self.best_score).max(1);
            format!("mate {}", ply)
        } else if self.best_score < -SCORE_MATE + 500 {
            let ply = (SCORE_MATE + self.best_score).max(1);
            format!("mate -{}", ply)
        } else {
            format!("cp {}", self.best_score)
        };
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
            self.nodes,
            nps,
            elapsed,
            pv_str
        ));
        let bd = evaluate_breakdown(board, &self.params, self.handicap_baseline_black_cp);
        self.output_lines.push(format!(
            "info string breakdown material={} positional={} king_safety={} attack={} mobility={} connectivity={}",
            bd.material,
            bd.positional,
            bd.king_safety,
            bd.attack,
            bd.mobility,
            bd.connectivity
        ));
    }

    fn step_frame(&mut self, board: &mut Board, tt: &mut TranspositionTable, now_ms: u64) {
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
                self.nodes += 1;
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
                            self.return_from_frame(board, draw_score, Vec::new(), now_ms);
                            return;
                        }
                        RepetitionStatus::PerpetualCheckWin => {
                            self.return_from_frame(board, SCORE_MATE - ply as i32, Vec::new(), now_ms);
                            return;
                        }
                        RepetitionStatus::PerpetualCheckLoss => {
                            self.return_from_frame(board, -SCORE_MATE + ply as i32, Vec::new(), now_ms);
                            return;
                        }
                        RepetitionStatus::None => {}
                    }
                }

                if depth <= 0 || ply >= MAX_PLY - 1 {
                    let q = self.qsearch(board, alpha, beta, 0);
                    self.return_from_frame(board, q, Vec::new(), now_ms);
                    return;
                }

                let key = board.zobrist();
                let mut tt_move = KijuMove::NONE;
                if let Some((tm, tscore, tdepth, tbound)) = tt.probe(key, ply) {
                    tt_move = tm;
                    if !pv_node && tdepth >= depth {
                        let cutoff = match tbound {
                            Bound::Exact => true,
                            Bound::Lower => tscore >= beta,
                            Bound::Upper => tscore <= alpha,
                            Bound::None => false,
                        };
                        if cutoff {
                            let pv = if tm.is_none() { Vec::new() } else { vec![tm] };
                            self.return_from_frame(board, tscore, pv, now_ms);
                            return;
                        }
                    }
                }
                self.stack[top_idx].tt_move = tt_move;

                // Null move pruning
                if allow_null && !pv_node && !in_check && depth >= 3 {
                    let static_eval = self.eval_leaf(board);
                    if static_eval >= beta {
                        board.make_null_move();
                        self.stack[top_idx].phase = FramePhase::NullMoveWait;
                        let r = 2 + if depth >= 6 { 1 } else { 0 };
                        self.push_frame(
                            (depth - 1 - r).max(0),
                            -beta,
                            -beta + 1,
                            ply + 1,
                            false,
                            false,
                            false,
                        );
                        return;
                    }
                }

                self.stack[top_idx].phase = FramePhase::GenerateMoves;
            }
            FramePhase::GenerateMoves => {
                let mut raw_moves = Vec::with_capacity(96);
                board.generate_legal_moves(&mut raw_moves);
                if raw_moves.is_empty() {
                    let mate_score = if in_check { -SCORE_MATE + ply as i32 } else { 0 };
                    self.return_from_frame(board, mate_score, Vec::new(), now_ms);
                    return;
                }

                let tt_move = self.stack[top_idx].tt_move;
                let mut scored: Vec<(KijuMove, i32)> = raw_moves
                    .into_iter()
                    .map(|mv| (mv, self.score_move(board, mv, tt_move, ply)))
                    .collect();
                scored.sort_unstable_by(|a, b| b.1.cmp(&a.1));

                self.stack[top_idx].moves = scored;
                self.stack[top_idx].phase = FramePhase::IterateMoves;
            }
            FramePhase::IterateMoves => {
                let frame = &mut self.stack[top_idx];
                if frame.alpha >= frame.beta || frame.move_idx >= frame.moves.len() {
                    let best_score = frame.best_score;
                    let best_move = frame.best_move;
                    let orig_alpha = frame.orig_alpha;
                    let beta = frame.beta;
                    let pv = frame.pv.clone();

                    // Update killer/history on beta cutoff
                    if best_score >= beta && !best_move.is_none() {
                        if !best_move.is_drop() && board.piece_at(best_move.to_sq()).is_none() {
                            if ply < MAX_PLY && self.killers[ply][0] != best_move {
                                self.killers[ply][1] = self.killers[ply][0];
                                self.killers[ply][0] = best_move;
                            }
                            if let Some(p) = board.piece_at(best_move.from_sq()) {
                                let h = &mut self.history[p.kind.index()][best_move.to_sq() as usize];
                                *h = (*h + (depth as i32) * (depth as i32)).min(100_000);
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
                    self.return_from_frame(board, best_score, pv, now_ms);
                    return;
                }

                let idx = frame.move_idx;
                let (mv, _) = frame.moves[idx];
                frame.move_idx += 1;

                let is_quiet = mv.is_drop() || board.piece_at(mv.to_sq()).is_none();
                if !board.make_move(mv) {
                    return;
                }

                let next_in_check = board.in_check();
                let ext = if next_in_check { 1 } else { 0 };
                let mut reduction = 0i8;
                if depth >= 3 && idx >= 3 && is_quiet && !in_check && !next_in_check {
                    reduction = 1;
                }

                let next_depth = (depth - 1 + ext - reduction).max(0);
                let is_first = idx == 0;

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
                );
            }
            _ => {}
        }
    }

    fn score_move(&self, board: &Board, mv: KijuMove, tt_move: KijuMove, ply: usize) -> i32 {
        if mv == tt_move {
            return 1_000_000;
        }
        if !mv.is_drop() {
            if let Some(victim) = board.piece_at(mv.to_sq()) {
                let attacker_val = board
                    .piece_at(mv.from_sq())
                    .map(|p| piece_material_cp(p.kind))
                    .unwrap_or(100);
                return 500_000 + piece_material_cp(victim.kind) * 10 - attacker_val;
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
        if !mv.is_drop() {
            if let Some(p) = board.piece_at(mv.from_sq()) {
                return self.history[p.kind.index()][mv.to_sq() as usize];
            }
        }
        if mv.is_promote() {
            return 50_000;
        }
        0
    }

    fn eval_leaf(&self, board: &Board) -> i32 {
        let base = evaluate_with_params(board, &self.params, self.handicap_baseline_black_cp);
        let noise_cp =
            self.params.eval_noise + ((20 - self.params.skill_level as i32) * 18);
        if noise_cp <= 0 {
            return base;
        }
        let mut z = board.zobrist() ^ self.search_seed;
        z = z.wrapping_add(0x9E37_79B9_7F4A_7C15);
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z = z ^ (z >> 31);
        let span = (noise_cp as u64) * 2 + 1;
        let offset = (z % span) as i32 - noise_cp;
        base + offset
    }

    fn qsearch(&mut self, board: &mut Board, mut alpha: i32, beta: i32, qply: usize) -> i32 {
        self.nodes += 1;
        let stand_pat = self.eval_leaf(board);
        if qply >= MAX_QSEARCH_PLY {
            return stand_pat;
        }
        let in_check = board.in_check();
        if !in_check {
            if stand_pat >= beta {
                return beta;
            }
            if stand_pat > alpha {
                alpha = stand_pat;
            }
        }

        let mut moves = Vec::with_capacity(64);
        board.generate_legal_moves(&mut moves);
        if moves.is_empty() {
            return if in_check { -SCORE_MATE + qply as i32 } else { 0 };
        }

        let mut tactical: Vec<(KijuMove, i32)> = moves
            .into_iter()
            .filter(|mv| {
                in_check
                    || mv.is_promote()
                    || (!mv.is_drop() && board.piece_at(mv.to_sq()).is_some())
            })
            .map(|mv| {
                let s = if !mv.is_drop() {
                    board
                        .piece_at(mv.to_sq())
                        .map(|p| piece_material_cp(p.kind) * 10)
                        .unwrap_or(0)
                } else {
                    0
                } + if mv.is_promote() { 300 } else { 0 };
                (mv, s)
            })
            .collect();

        tactical.sort_unstable_by(|a, b| b.1.cmp(&a.1));

        for (mv, _) in tactical {
            if !board.make_move(mv) {
                continue;
            }
            let score = -self.qsearch(board, -beta, -alpha, qply + 1);
            board.unmake_move();
            if score >= beta {
                return beta;
            }
            if score > alpha {
                alpha = score;
            }
        }
        alpha
    }
}
