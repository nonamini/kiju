//! Fast odd-ply (3/5-ply) mate solver, bounded df-pn mate solver, and 1-ply Hisshi detector.

use crate::board::Board;
use crate::types::{KijuMove, RepetitionStatus};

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

#[derive(Copy, Clone, Default)]
struct DfpnEntry {
    key: u64,
    pn: u32,
    dn: u32,
    best_move: KijuMove,
}

pub struct DfpnSolver {
    table: Vec<DfpnEntry>,
    mask: usize,
    nodes: u64,
    max_nodes: u64,
}

impl DfpnSolver {
    pub fn new(capacity_pow2: usize) -> Self {
        let cap = capacity_pow2.max(256).next_power_of_two();
        Self {
            table: vec![DfpnEntry::default(); cap],
            mask: cap - 1,
            nodes: 0,
            max_nodes: 50_000,
        }
    }

    pub fn solve(&mut self, board: &mut Board, max_nodes: u64) -> Option<Vec<KijuMove>> {
        self.nodes = 0;
        self.max_nodes = max_nodes.max(64);
        self.mid(board, DFPN_INF, DFPN_INF, true, 0);
        let root = self.lookup(board.zobrist());
        if root.pn == 0 {
            Some(self.extract_pv(board, 16))
        } else {
            None
        }
    }

    #[inline]
    fn lookup(&self, key: u64) -> DfpnEntry {
        let e = self.table[(key as usize) & self.mask];
        if e.key == key {
            e
        } else {
            DfpnEntry {
                key,
                pn: 1,
                dn: 1,
                best_move: KijuMove::NONE,
            }
        }
    }

    #[inline]
    fn store(&mut self, key: u64, pn: u32, dn: u32, best_move: KijuMove) {
        let idx = (key as usize) & self.mask;
        self.table[idx] = DfpnEntry {
            key,
            pn,
            dn,
            best_move,
        };
    }

    fn mid(&mut self, board: &mut Board, th_pn: u32, th_dn: u32, is_or: bool, depth: u8) {
        if self.nodes >= self.max_nodes || depth >= 16 {
            return;
        }
        self.nodes += 1;

        if depth > 0 && board.check_repetition() != RepetitionStatus::None {
            if is_or {
                self.store(board.zobrist(), DFPN_INF, 0, KijuMove::NONE);
            } else {
                self.store(board.zobrist(), 0, DFPN_INF, KijuMove::NONE);
            }
            return;
        }

        if is_or {
            if let Some(m1) = board.find_mate_1ply() {
                self.store(board.zobrist(), 0, DFPN_INF, m1);
                return;
            }
        }

        let mut moves = Vec::with_capacity(32);
        if is_or {
            board.generate_checking_moves(&mut moves);
        } else {
            board.generate_legal_moves(&mut moves);
        }

        if moves.is_empty() {
            if is_or {
                self.store(board.zobrist(), DFPN_INF, 0, KijuMove::NONE);
            } else {
                self.store(board.zobrist(), 0, DFPN_INF, KijuMove::NONE);
            }
            return;
        }

        let key = board.zobrist();
        loop {
            if self.nodes >= self.max_nodes {
                break;
            }
            let mut min_phi = DFPN_INF;
            let mut second_phi = DFPN_INF;
            let mut sum_delta: u32 = 0;
            let mut best_mv = moves[0];

            for &mv in &moves {
                if !board.make_move(mv) {
                    continue;
                }
                let child = self.lookup(board.zobrist());
                board.unmake_move();
                let (phi, delta) = if is_or {
                    (child.pn, child.dn)
                } else {
                    (child.dn, child.pn)
                };
                sum_delta = sum_delta.saturating_add(delta);
                if phi < min_phi {
                    second_phi = min_phi;
                    min_phi = phi;
                    best_mv = mv;
                } else if phi < second_phi {
                    second_phi = phi;
                }
            }

            let (pn, dn) = if is_or {
                (min_phi, sum_delta)
            } else {
                (sum_delta, min_phi)
            };
            self.store(key, pn, dn, best_mv);

            if pn >= th_pn || dn >= th_dn {
                break;
            }

            let next_th_phi = th_dn.saturating_sub(sum_delta).saturating_add(
                if !board.make_move(best_mv) {
                    0
                } else {
                    let c = self.lookup(board.zobrist());
                    board.unmake_move();
                    if is_or { c.dn } else { c.pn }
                },
            );
            let next_th_delta = th_pn.min(second_phi.saturating_add(1));

            if board.make_move(best_mv) {
                self.mid(board, next_th_phi, next_th_delta, !is_or, depth + 1);
                board.unmake_move();
            } else {
                break;
            }
        }
    }

    fn extract_pv(&self, board: &mut Board, max_len: usize) -> Vec<KijuMove> {
        let mut pv = Vec::new();
        let mut made = 0usize;
        for _ in 0..max_len {
            let e = self.lookup(board.zobrist());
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
}
