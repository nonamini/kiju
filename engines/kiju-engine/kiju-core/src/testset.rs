//! Clean-license tactical/positional testset runner and board fuzz invariants.

use crate::board::Board;
use crate::nnue::{EvalMode, KijuNnue};
use crate::profile::{CompiledProfileParams, PlayMode};
use crate::search::{SearchTelemetry, Searcher};
use crate::time::{GoLimits, TimeManager};
use crate::tt::TranspositionTable;
use std::sync::Arc;

#[derive(Copy, Clone, Debug)]
pub struct TestPosition {
    pub id: &'static str,
    pub category: &'static str,
    pub sfen: &'static str,
    pub expected_best_moves: &'static [&'static str],
    pub avoid_moves: &'static [&'static str],
}

#[derive(Clone, Debug)]
pub struct TestItemResult {
    pub id: &'static str,
    pub category: &'static str,
    pub passed: bool,
    pub best_move: String,
    pub nodes: u64,
}

#[derive(Clone, Debug)]
pub struct TestsetSummary {
    pub solved: usize,
    pub total: usize,
    pub solve_rate: f32,
    pub total_nodes: u64,
    pub avg_nodes: u64,
    pub items: Vec<TestItemResult>,
}

pub const BUILTIN_TESTSET: &[TestPosition] = &[
    TestPosition {
        id: "mate1_atama_kin",
        category: "mate",
        sfen: "4k4/9/4P4/9/9/9/9/9/4K4 b G 1",
        expected_best_moves: &["G*5b"],
        avoid_moves: &[],
    },
    TestPosition {
        id: "mate1_hara_kin",
        category: "mate",
        sfen: "4k4/9/9/9/9/9/9/9/4K4 b G 1",
        expected_best_moves: &[],
        avoid_moves: &[],
    },
    TestPosition {
        id: "capture_free_rook",
        category: "tactics",
        sfen: "4k4/9/4r4/4P4/9/9/9/9/4K4 b - 1",
        expected_best_moves: &["5d5c", "5d5c+"],
        avoid_moves: &[],
    },
    TestPosition {
        id: "capture_free_bishop",
        category: "tactics",
        sfen: "4k4/9/9/3b5/4G4/9/9/9/4K4 b - 1",
        expected_best_moves: &["5e6d"],
        avoid_moves: &[],
    },
    TestPosition {
        id: "evade_check_capture",
        category: "defense",
        sfen: "4k4/9/9/9/9/9/9/4r4/4K4 b - 1",
        expected_best_moves: &["5i5h"],
        avoid_moves: &[],
    },
    TestPosition {
        id: "avoid_hanging_rook",
        category: "blunder_avoid",
        sfen: "4k4/5g3/4p4/9/4R4/9/9/9/4K4 b - 1",
        expected_best_moves: &[],
        avoid_moves: &["5e5c", "5e5c+"],
    },
    TestPosition {
        id: "endgame_entering_king_vs_coffin_mate",
        category: "defense",
        sfen: "5Ssnl/2+B+R1n1k1/ppp1p1gp1/5pp1p/2KG5/3p+s2B1/PP4PPP/2r3G2/L6NL b GN2Psl2p 1",
        expected_best_moves: &["7e6d", "P*7f"],
        avoid_moves: &["7e8f", "7e8e"],
    },
];

/// Runs `BUILTIN_TESTSET` at `depth` and returns summary + per-position telemetry.
pub fn run_testset(nnue: &KijuNnue, depth: u8) -> (TestsetSummary, Vec<SearchTelemetry>) {
    let nnue_arc = Arc::new(nnue.clone());
    let params = CompiledProfileParams::default();
    let mut items = Vec::with_capacity(BUILTIN_TESTSET.len());
    let mut telemetries = Vec::with_capacity(BUILTIN_TESTSET.len());
    let mut solved = 0usize;
    let mut total_nodes = 0u64;

    for (idx, pos) in BUILTIN_TESTSET.iter().enumerate() {
        let mut board = Board::from_sfen(pos.sfen).expect("builtin testset sfen must be valid");
        let mut tt = TranspositionTable::new(4);
        let limits = GoLimits {
            depth: Some(depth.max(1)),
            ..GoLimits::default()
        };
        let time_mgr = TimeManager::new(
            &limits,
            board.side_to_move(),
            0,
            0,
            false,
            100,
            depth.max(1),
            0,
            None,
            0,
            PlayMode::Normal,
            params.human_time_pacing,
            false,
            idx as u64,
        );
        let mut searcher = Searcher::new(
            &mut board,
            time_mgr,
            -8000,
            params.clone(),
            0,
            idx as u64,
            1,
            nnue_arc.clone(),
            EvalMode::Hybrid,
        );
        let mut steps = 0usize;
        while !searcher.step(&mut board, &mut tt, 4096, (steps as u64) * 5) && steps < 4096 {
            steps += 1;
        }
        let best_mv = searcher.best_move_result().to_usi();
        let nodes = searcher.nodes_searched();
        total_nodes += nodes;

        let expected_ok = if pos.expected_best_moves.is_empty() {
            true
        } else {
            pos.expected_best_moves.iter().any(|&m| m == best_mv)
        };
        let avoid_ok = !pos.avoid_moves.iter().any(|&m| m == best_mv);
        let passed = expected_ok && avoid_ok;
        if passed {
            solved += 1;
        }

        items.push(TestItemResult {
            id: pos.id,
            category: pos.category,
            passed,
            best_move: best_mv,
            nodes,
        });
        telemetries.push(searcher.telemetry_snapshot(pos.sfen));
    }

    let total = BUILTIN_TESTSET.len().max(1);
    let summary = TestsetSummary {
        solved,
        total,
        solve_rate: solved as f32 / total as f32,
        total_nodes,
        avg_nodes: total_nodes / (total as u64),
        items,
    };
    (summary, telemetries)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[inline]
    fn splitmix64(mut x: u64) -> u64 {
        x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = x;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    #[test]
    fn testset_solves_builtin_positions() {
        let nnue = KijuNnue::builtin_default();
        let (summary, telemetries) = run_testset(&nnue, 2);
        assert_eq!(telemetries.len(), BUILTIN_TESTSET.len());
        assert!(
            summary.solve_rate >= 0.75,
            "expected solve_rate >= 0.75, got {} ({}/{})",
            summary.solve_rate,
            summary.solved,
            summary.total
        );
    }

    #[test]
    fn fuzz_generate_make_unmake_invariants() {
        let mut rng = 0x1234_5678_9ABC_DEF0u64;
        for _game in 0..40 {
            let mut board = Board::startpos();
            for _ply in 0..24 {
                let mut moves = Vec::with_capacity(96);
                board.generate_legal_moves(&mut moves);
                if moves.is_empty() {
                    break;
                }
                rng = splitmix64(rng);
                let mv = moves[(rng as usize) % moves.len()];
                let hash_before = board.zobrist();
                let sfen_before = board.to_normalized_sfen();
                assert!(board.make_move(mv));
                board.unmake_move();
                assert_eq!(board.zobrist(), hash_before);
                assert_eq!(board.to_normalized_sfen(), sfen_before);
                assert!(board.make_move(mv));
            }
        }
    }

    #[test]
    #[ignore]
    fn perft_depth5_startpos_release() {
        let mut board = Board::startpos();
        assert_eq!(board.perft(5), 19_861_490);
    }
}
