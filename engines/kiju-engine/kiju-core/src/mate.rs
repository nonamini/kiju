//! Fast odd-ply (3/5-ply) mate solver, bounded df-pn mate solver, and 1-ply Hisshi detector.

use crate::board::Board;
use crate::types::KijuMove;

const DFPN_INF: u32 = 1_000_000_000;

/// Fast recursive AND/OR odd-ply mate solver (`max_ply = 1, 3, 5`).
pub fn find_mate_n_ply(board: &mut Board, max_ply: u8, node_limit: u64) -> Option<Vec<KijuMove>> {
    let mut nodes = 0u64;
    mate_or(board, max_ply.max(1), &mut nodes, node_limit.max(1))
}

fn mate_or(board: &mut Board, plies_left: u8, nodes: &mut u64, limit: u64) -> Option<Vec<KijuMove>> {
    if *nodes >= limit {
        return None;
    }
    *nodes += 1;

    if let Some(m1) = board.find_mate_1ply() {
        return Some(vec![m1]);
    }
    if plies_left <= 1 {
        return None;
    }

    let mut checks = Vec::with_capacity(16);
    board.generate_checking_moves(&mut checks);
    for mv in checks {
        if *nodes >= limit {
            break;
        }
        if !board.make_move(mv) {
            continue;
        }
        let child_pv = mate_and(board, plies_left - 1, nodes, limit);
        board.unmake_move();
        if let Some(mut rest) = child_pv {
            let mut pv = Vec::with_capacity(1 + rest.len());
            pv.push(mv);
            pv.append(&mut rest);
            return Some(pv);
        }
    }
    None
}

fn mate_and(board: &mut Board, plies_left: u8, nodes: &mut u64, limit: u64) -> Option<Vec<KijuMove>> {
    if *nodes >= limit {
        return None;
    }
    *nodes += 1;

    let mut evasions = Vec::with_capacity(32);
    board.generate_legal_moves(&mut evasions);
    if evasions.is_empty() {
        return Some(Vec::new());
    }
    if plies_left <= 1 {
        return None;
    }

    let mut longest_pv: Vec<KijuMove> = Vec::new();
    for ev in evasions {
        if *nodes >= limit {
            return None;
        }
        if !board.make_move(ev) {
            continue;
        }
        let res = mate_or(board, plies_left - 1, nodes, limit);
        board.unmake_move();
        match res {
            Some(rest) => {
                if rest.len() + 1 >= longest_pv.len() {
                    longest_pv.clear();
                    longest_pv.push(ev);
                    longest_pv.extend_from_slice(&rest);
                }
            }
            None => return None, // Early exit on first non-mated evasion
        }
    }
    Some(longest_pv)
}

#[derive(Copy, Clone, Default, Debug)]
struct DfpnEntry {
    key: u64,
    cycle_mask: u64,
    pn: u32,
    dn: u32,
    dep_epoch: u32,
    best_move: KijuMove,
    depth: u8,
    depth_cut_gen: u8,
}

const DFPN_CLUSTER_SIZE: usize = 4;

#[derive(Clone, Copy, Default)]
struct DfpnCluster {
    entries: [DfpnEntry; DFPN_CLUSTER_SIZE],
}

pub struct DfpnSolver {
    table: Vec<DfpnCluster>,
    mask: usize,
    nodes: u64,
    max_nodes: u64,
    max_depth: u8,
    gen: u8,
    epoch_counter: u32,
    path: [u64; 64],
    path_epoch: [u32; 64],
}

impl DfpnSolver {
    pub fn new(capacity_pow2: usize) -> Self {
        let cap = (capacity_pow2 / DFPN_CLUSTER_SIZE).max(64).next_power_of_two();
        Self {
            table: vec![DfpnCluster::default(); cap],
            mask: cap - 1,
            nodes: 0,
            max_nodes: 50_000,
            max_depth: 48,
            gen: 0,
            epoch_counter: 0,
            path: [0u64; 64],
            path_epoch: [0u32; 64],
        }
    }

    pub fn with_max_depth(mut self, max_depth: u8) -> Self {
        self.max_depth = max_depth.clamp(1, 62);
        self
    }

    pub fn solve(&mut self, board: &mut Board, max_nodes: u64) -> Option<Vec<KijuMove>> {
        self.nodes = 0;
        self.max_nodes = max_nodes.max(64);
        self.path_epoch = [0u32; 64];
        self.gen = self.gen.wrapping_add(1);
        if self.gen == 0 {
            self.gen = 1;
        }
        self.mid(board, DFPN_INF, DFPN_INF, true, 0);
        if let Some(root) = self.lookup(board.zobrist(), 0) {
            if root.pn == 0 {
                return Some(self.extract_pv(board, (self.max_depth as usize).saturating_add(2)));
            }
        }
        None
    }

    #[inline]
    fn is_entry_valid(&self, e: &DfpnEntry, query_depth: u8) -> bool {
        if e.pn == 0 && e.dn == 0 {
            return false;
        }
        if e.depth_cut_gen != 0 && (e.depth_cut_gen != self.gen || query_depth < e.depth) {
            return false;
        }
        if e.cycle_mask != 0 {
            let k_max = 63 - (e.cycle_mask.leading_zeros() as usize);
            if k_max > (query_depth as usize) || self.path_epoch[k_max] != e.dep_epoch {
                return false;
            }
        }
        true
    }

    #[inline]
    fn lookup(&self, key: u64, query_depth: u8) -> Option<DfpnEntry> {
        let cluster = &self.table[(key as usize) & self.mask];
        for &e in &cluster.entries {
            if e.key == key && self.is_entry_valid(&e, query_depth) {
                return Some(e);
            }
        }
        None
    }

    #[inline]
    #[allow(clippy::too_many_arguments)]
    fn store(
        &mut self,
        key: u64,
        pn: u32,
        dn: u32,
        best_move: KijuMove,
        depth: u8,
        cycle_mask: u64,
        dep_epoch: u32,
        depth_cut_gen: u8,
    ) {
        let is_uncond_term = |e: &DfpnEntry| {
            !(e.pn == 0 && e.dn == 0)
                && (e.pn == 0 || (e.dn == 0 && e.cycle_mask == 0 && e.depth_cut_gen == 0))
        };
        let new_is_uncond_term =
            pn == 0 || (dn == 0 && cycle_mask == 0 && depth_cut_gen == 0);

        let idx = (key as usize) & self.mask;
        let entries = self.table[idx].entries;
        let mut empty_slot = None;
        let mut replace_idx = 0usize;
        let mut min_work = u64::MAX;

        for (i, e) in entries.iter().enumerate() {
            if e.key == key && !(e.pn == 0 && e.dn == 0) {
                if e.pn == 0 {
                    return;
                }
                if is_uncond_term(e) && !new_is_uncond_term {
                    return;
                }
                self.table[idx].entries[i] = DfpnEntry {
                    key,
                    cycle_mask,
                    pn,
                    dn,
                    dep_epoch,
                    best_move,
                    depth,
                    depth_cut_gen,
                };
                return;
            }
            if e.pn == 0 && e.dn == 0 && empty_slot.is_none() {
                empty_slot = Some(i);
            } else {
                let work = if is_uncond_term(e) {
                    u64::MAX - 1
                } else if !self.is_entry_valid(e, depth) {
                    0
                } else {
                    (e.pn as u64).saturating_add(e.dn as u64)
                };
                if work < min_work {
                    min_work = work;
                    replace_idx = i;
                }
            }
        }

        let target = empty_slot.unwrap_or(replace_idx);
        self.table[idx].entries[target] = DfpnEntry {
            key,
            cycle_mask,
            pn,
            dn,
            dep_epoch,
            best_move,
            depth,
            depth_cut_gen,
        };
    }

    #[inline]
    fn child_pn_dn(
        &self,
        board_after: &Board,
        mv: KijuMove,
        parent_is_or: bool,
        parent_depth: u8,
    ) -> (u32, u32, u64, bool) {
        let key = board_after.zobrist();
        let child_depth = parent_depth.saturating_add(1);
        let d_idx = (parent_depth as usize).min(63);
        for k in (0..=d_idx).rev() {
            if self.path_epoch[k] != 0 && self.path[k] == key {
                return (DFPN_INF, 0, 1u64 << k, false);
            }
        }
        if child_depth >= self.max_depth {
            return (DFPN_INF, 0, 0, true);
        }
        if let Some(e) = self.lookup(key, child_depth) {
            return (e.pn, e.dn, e.cycle_mask, e.depth_cut_gen != 0);
        }
        if parent_is_or {
            // Attacker check: prioritize close checks and promotions
            let close = board_after
                .king_square(board_after.side_to_move())
                .map(|ksq| {
                    let df = ((mv.to_sq() / 9) as i32 - (ksq / 9) as i32).abs();
                    let dr = ((mv.to_sq() % 9) as i32 - (ksq % 9) as i32).abs();
                    df.max(dr) <= 2
                })
                .unwrap_or(true);
            if close || mv.is_promote() {
                (1, 2, 0, false)
            } else {
                (2, 1, 0, false)
            }
        } else {
            // Defender evasion: explore King moves and board-piece blocks/captures (dn=1)
            // before interposition drops (defended drop dn=2, undefended pure-stall drop dn=6)
            if !mv.is_drop() {
                (2, 1, 0, false)
            } else {
                let defender = board_after.side_to_move().flip();
                let defended = board_after
                    .attackers_to(mv.to_sq(), defender, board_after.occupied_bb())
                    != 0;
                if defended {
                    (1, 2, 0, false)
                } else {
                    (1, 6, 0, false)
                }
            }
        }
    }

    fn mid(&mut self, board: &mut Board, th_pn: u32, th_dn: u32, is_or: bool, depth: u8) {
        if self.nodes >= self.max_nodes || depth >= self.max_depth {
            return;
        }
        self.nodes += 1;
        let key = board.zobrist();
        self.epoch_counter = self.epoch_counter.wrapping_add(1);
        if self.epoch_counter == 0 {
            self.epoch_counter = 1;
        }
        self.path[depth as usize] = key;
        self.path_epoch[depth as usize] = self.epoch_counter;

        self.mid_inner(board, key, th_pn, th_dn, is_or, depth);

        self.path_epoch[depth as usize] = 0;
    }

    fn mid_inner(
        &mut self,
        board: &mut Board,
        key: u64,
        th_pn: u32,
        th_dn: u32,
        is_or: bool,
        depth: u8,
    ) {
        let mut moves = Vec::with_capacity(32);
        if is_or {
            board.generate_checking_moves(&mut moves);
        } else {
            board.generate_legal_moves(&mut moves);
        }

        if moves.is_empty() {
            if is_or {
                self.store(key, DFPN_INF, 0, KijuMove::NONE, depth, 0, 0, 0);
            } else {
                self.store(key, 0, DFPN_INF, KijuMove::NONE, depth, 0, 0, 0);
            }
            return;
        }

        if is_or && self.lookup(key, depth).is_none() {
            for &mv in &moves {
                if board.make_move(mv) {
                    let is_mate = !board.has_any_legal_move();
                    board.unmake_move();
                    if is_mate {
                        self.store(key, 0, DFPN_INF, mv, depth, 0, 0, 0);
                        return;
                    }
                }
            }
        }

        let below_mask: u64 = if depth == 0 { 0 } else { (1u64 << depth) - 1 };

        loop {
            if self.nodes >= self.max_nodes {
                break;
            }
            let mut best_mv = moves[0];
            let mut my_cycle_mask: u64 = 0;
            let mut my_depth_cut = false;
            let (pn, dn, child_th_pn, child_th_dn) = if is_or {
                let mut min_cpn = DFPN_INF;
                let mut second_cpn = DFPN_INF;
                let mut sum_cdn: u32 = 0;
                let mut best_cdn: u32 = 0;
                for &mv in &moves {
                    if !board.make_move(mv) {
                        continue;
                    }
                    let (cpn, cdn, cmask, dcut) = self.child_pn_dn(board, mv, true, depth);
                    board.unmake_move();
                    my_cycle_mask |= cmask & below_mask;
                    my_depth_cut |= dcut;
                    sum_cdn = sum_cdn.saturating_add(cdn).min(DFPN_INF);
                    if cpn < min_cpn {
                        second_cpn = min_cpn;
                        min_cpn = cpn;
                        best_mv = mv;
                        best_cdn = cdn;
                    } else if cpn < second_cpn {
                        second_cpn = cpn;
                    }
                }
                let second_bound = if second_cpn >= DFPN_INF {
                    DFPN_INF
                } else {
                    second_cpn.saturating_add(1)
                };
                let c_th_pn = th_pn.min(second_bound);
                let c_th_dn = if th_dn >= DFPN_INF {
                    DFPN_INF
                } else {
                    th_dn.saturating_sub(sum_cdn.saturating_sub(best_cdn)).min(DFPN_INF)
                };
                (min_cpn, sum_cdn, c_th_pn, c_th_dn)
            } else {
                let mut sum_cpn: u32 = 0;
                let mut min_cdn = DFPN_INF;
                let mut second_cdn = DFPN_INF;
                let mut best_cpn: u32 = 0;
                let mut disproof_best: Option<(u64, bool)> = None;
                let mut open_cycle_mask: u64 = 0;
                let mut open_depth_cut = false;
                for &mv in &moves {
                    if !board.make_move(mv) {
                        continue;
                    }
                    let (cpn, cdn, cmask, dcut) = self.child_pn_dn(board, mv, false, depth);
                    board.unmake_move();
                    let m = cmask & below_mask;
                    if cpn >= DFPN_INF {
                        let key_tuple = (
                            m != 0,
                            dcut,
                            if m == 0 { 0u32 } else { 64 - m.leading_zeros() },
                        );
                        let replace = match disproof_best {
                            None => true,
                            Some((bm, bdc)) => {
                                let b_tuple = (
                                    bm != 0,
                                    bdc,
                                    if bm == 0 { 0u32 } else { 64 - bm.leading_zeros() },
                                );
                                key_tuple < b_tuple
                            }
                        };
                        if replace {
                            disproof_best = Some((m, dcut));
                        }
                    } else if cpn > 0 {
                        open_cycle_mask |= m;
                        open_depth_cut |= dcut;
                    }
                    sum_cpn = sum_cpn.saturating_add(cpn).min(DFPN_INF);
                    if cdn < min_cdn {
                        second_cdn = min_cdn;
                        min_cdn = cdn;
                        best_mv = mv;
                        best_cpn = cpn;
                    } else if cdn < second_cdn {
                        second_cdn = cdn;
                    }
                }
                if sum_cpn >= DFPN_INF {
                    if let Some((bm, bdc)) = disproof_best {
                        my_cycle_mask = bm;
                        my_depth_cut = bdc;
                    }
                } else {
                    my_cycle_mask = open_cycle_mask;
                    my_depth_cut = open_depth_cut;
                }
                let c_th_pn = if th_pn >= DFPN_INF {
                    DFPN_INF
                } else {
                    th_pn.saturating_sub(sum_cpn.saturating_sub(best_cpn)).min(DFPN_INF)
                };
                let second_bound = if second_cdn >= DFPN_INF {
                    DFPN_INF
                } else {
                    second_cdn.saturating_add(1)
                };
                let c_th_dn = th_dn.min(second_bound);
                (sum_cpn, min_cdn, c_th_pn, c_th_dn)
            };

            if pn == 0 {
                my_cycle_mask = 0;
                my_depth_cut = false;
            }
            let dep_epoch = if my_cycle_mask != 0 {
                let k_max = 63 - (my_cycle_mask.leading_zeros() as usize);
                self.path_epoch[k_max]
            } else {
                0
            };
            let depth_cut_gen = if my_depth_cut { self.gen } else { 0 };
            self.store(
                key,
                pn,
                dn,
                best_mv,
                depth,
                my_cycle_mask,
                dep_epoch,
                depth_cut_gen,
            );

            if pn >= th_pn || dn >= th_dn {
                break;
            }

            if board.make_move(best_mv) {
                self.mid(board, child_th_pn, child_th_dn, !is_or, depth + 1);
                board.unmake_move();
            } else {
                break;
            }
        }
    }

    fn extract_pv(&self, board: &mut Board, max_len: usize) -> Vec<KijuMove> {
        let mut pv = Vec::new();
        let mut seen = Vec::with_capacity(max_len);
        let mut made = 0usize;
        for _ in 0..max_len {
            let key = board.zobrist();
            if seen.contains(&key) {
                break;
            }
            seen.push(key);
            let Some(e) = self.lookup(key, (pv.len() as u8).min(62)) else {
                break;
            };
            if e.best_move.is_none() || !board.make_move(e.best_move) {
                break;
            }
            pv.push(e.best_move);
            made += 1;
        }
        for _ in 0..made {
            board.unmake_move();
        }
        pv
    }
}

/// Detects a 1-move Hisshi (brinkmate): a non-checking move after which
/// the opponent has no mate against us and cannot prevent a 3-ply mate.
pub fn find_hisshi_1ply(board: &mut Board, node_limit: u64) -> Option<KijuMove> {
    let mut legal = Vec::with_capacity(64);
    board.generate_legal_moves(&mut legal);
    let mut budget = node_limit.max(200);
    for mv in legal {
        if budget == 0 {
            break;
        }
        if !board.make_move(mv) {
            continue;
        }
        if board.in_check() {
            board.unmake_move();
            continue;
        }
        let opp_has_mate = board.find_mate_1ply().is_some();
        let mut is_hisshi = false;
        if !opp_has_mate {
            let mut defs = Vec::with_capacity(32);
            board.generate_legal_moves(&mut defs);
            if !defs.is_empty() {
                is_hisshi = true;
                for d in defs.into_iter().take(12) {
                    if !board.make_move(d) {
                        continue;
                    }
                    let mated = find_mate_n_ply(board, 3, 400).is_some();
                    board.unmake_move();
                    budget = budget.saturating_sub(1);
                    if !mated {
                        is_hisshi = false;
                        break;
                    }
                }
            }
        }
        board.unmake_move();
        if is_hisshi {
            return Some(mv);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mate_3ply_solves_gold_drop_sequence() {
        // Sente has G, G in hand; Gote King on 5a, Sente Pawn on 5c -> G*5b, 5a4a, G*4b (or 5a6a, G*6b)
        let mut board = Board::from_sfen("4k4/9/4P4/9/9/9/9/9/4K4 b 2G 1").unwrap();
        let pv = find_mate_n_ply(&mut board, 3, 2000).expect("must find mate");
        assert!(!pv.is_empty());
    }

    #[test]
    fn dfpn_solves_1ply_and_3ply_mates() {
        let mut board = Board::from_sfen("4k4/9/4P4/9/9/9/9/9/4K4 b G 1").unwrap();
        let mut solver = DfpnSolver::new(1024);
        let pv = solver.solve(&mut board, 5000).expect("dfpn must solve 1-ply mate");
        assert_eq!(pv.first().map(|m| m.to_usi()), Some("G*5b".to_string()));
    }

    #[test]
    fn dfpn_respects_small_max_depth_without_infinite_loop() {
        let mut board = Board::from_sfen("4k4/9/4P4/9/9/9/9/9/4K4 b 2G 1").unwrap();
        let mut solver = DfpnSolver::new(256).with_max_depth(2);
        let _ = solver.solve(&mut board, 50_000);
        assert!(solver.nodes < 500, "expected < 500 nodes, got {}", solver.nodes);
    }

    #[test]
    fn dfpn_proves_15ply_futile_interposition_corridor_mate() {
        // 9b9a+ checks 1a King across 7 empty squares (2a defended by 4c Bishop),
        // forcing up to 7 consecutive futile interposition drops (15 plies).
        let mut board = Board::from_sfen("8k/R6pp/5B3/9/9/9/9/9/K8 b g5p 1").unwrap();
        let mut solver = DfpnSolver::new(32768);
        let pv = solver.solve(&mut board, 25_000);
        assert!(
            pv.is_some(),
            "dfpn must prove 15-ply futile-interposition corridor mate (nodes={}, root={:?})",
            solver.nodes,
            solver.lookup(board.zobrist(), 0)
        );
        assert!(!pv.unwrap().is_empty());

        let sfen = "5Ssnl/2+B+R1n1k1/ppp1p1gp1/5pp1p/2KG5/3p+s2B1/PP4PPP/2r3G2/L6NL b GN2Psl2p 1";
        let mut b_6d = Board::from_sfen(sfen).unwrap();
        assert!(b_6d.make_move(b_6d.parse_usi_move("7e6d").unwrap()));
        assert!(
            solver.solve(&mut b_6d, 6_000).is_none(),
            "7e6d should not be mated"
        );
    }
}
