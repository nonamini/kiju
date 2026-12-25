//! Phase 2 A->B Differential Oracle Test Suite.
//! Tests ONLY `kiju_core` public APIs (zero external shogi crate imports)
//! so Phase 2's scratch Bitboard implementation can be verified 1:1 against Phase 1.

use kiju_core::board::Board;
use kiju_core::book::OpeningBook;
use kiju_core::types::{KijuMove, RepetitionStatus};
use kiju_core::UsiEngine;

#[test]
fn oracle_01_hirate_perft_and_zobrist_sfen_invariance() {
    let mut board = Board::startpos();
    assert_eq!(board.perft(1), 30);
    assert_eq!(board.perft(2), 900);
    assert_eq!(board.perft(3), 25470);
    assert_eq!(board.perft(4), 719_731);

    let orig_hash = board.zobrist();
    let orig_sfen = board.to_normalized_sfen();
    let mv = board.parse_usi_move("7g7f").unwrap();
    assert!(board.make_move(mv));
    assert_ne!(board.zobrist(), orig_hash);
    board.unmake_move();
    assert_eq!(board.zobrist(), orig_hash);
    assert_eq!(board.to_normalized_sfen(), orig_sfen);
}

#[test]
fn oracle_02_midgame_drop_heavy_perft_and_state_restoration() {
    let mut board = Board::from_sfen("4k4/9/4P4/9/9/9/9/9/4K4 b G2R2B 1").unwrap();
    let orig_hash = board.zobrist();
    let orig_sfen = board.to_normalized_sfen();
    let p1 = board.perft(1);
    assert!(p1 > 30);
    assert_eq!(board.zobrist(), orig_hash);
    assert_eq!(board.to_normalized_sfen(), orig_sfen);
}

#[test]
fn oracle_03_all_8_standard_handicaps_white_to_move() {
    let handicaps = [
        ("Kyo-ochi (Lance)", "lnsgkgsn1/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1"),
        ("Kaku-ochi (Bishop)", "lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1"),
        ("Hisha-ochi (Rook)", "lnsgkgsnl/7b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1"),
        ("Hisha-Kyo-ochi", "lnsgkgsn1/7b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1"),
        ("2-piece", "lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1"),
        ("4-piece", "1nsgkgsn1/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1"),
        ("6-piece", "2sgkgs2/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1"),
        ("8-piece", "3gkg3/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1"),
    ];

    let mut moves = Vec::new();
    for (name, sfen) in handicaps {
        let board = Board::from_sfen(sfen).unwrap_or_else(|e| panic!("{}: {}", name, e));
        board.generate_legal_moves(&mut moves);
        assert!(!moves.is_empty(), "{} should have legal moves", name);
    }
}

#[test]
fn oracle_04_nifu_forbidden_vs_promoted_pawn_file_allowed() {
    // File 5 has unpromoted Black Pawn on 5g -> P*5e forbidden; file 4 has +P on 4e -> P*4f allowed
    let board = Board::from_sfen("4k4/9/9/9/5+P3/9/4P4/9/4K4 b P 1").unwrap();
    assert!(board.parse_usi_move("P*5e").is_none(), "nifu on file 5 must be illegal");
    assert!(board.parse_usi_move("P*4f").is_some(), "pawn drop on file with +P must be legal");
}

#[test]
fn oracle_05_dead_zone_drop_and_promotion_restrictions() {
    let board = Board::from_sfen("4k4/9/9/9/9/9/9/9/4K4 b PLN 1").unwrap();
    assert!(board.parse_usi_move("P*1a").is_none());
    assert!(board.parse_usi_move("L*1a").is_none());
    assert!(board.parse_usi_move("N*1a").is_none());
    assert!(board.parse_usi_move("N*1b").is_none());
    assert!(board.parse_usi_move("N*1c").is_some());
}

#[test]
fn oracle_06_uchifuzume_illegal_vs_tsukifuzume_legal() {
    // Uchifuzume: White King on 5a, Golds/pawns block escape, Black has P in hand -> P*5b is illegal
    let uchi = Board::from_sfen("3gkg3/9/4P4/9/9/9/9/9/4K4 b P 1").unwrap();
    assert!(
        uchi.parse_usi_move("P*5b").is_none(),
        "uchifuzume P*5b must be illegal"
    );

    // Tsukifuzume: Black Pawn already on 5c -> 5c5b+ or 5c5b is legal
    let tsuki = Board::from_sfen("3gkg3/9/4P4/9/9/9/9/9/4K4 b - 1").unwrap();
    assert!(
        tsuki.parse_usi_move("5c5b+").is_some(),
        "tsukifuzume 5c5b+ must be legal"
    );
}

#[test]
fn oracle_07_pinned_piece_cannot_expose_king() {
    // Black King on 5i, Black Silver on 5h, White Rook on 5a -> Silver cannot move off file 5
    let board = Board::from_sfen("4r4/9/9/9/9/9/9/4S4/4K4 b - 1").unwrap();
    assert!(board.parse_usi_move("5h4g").is_none(), "pinned silver cannot leave file 5");
    assert!(board.parse_usi_move("5h5g").is_some(), "pinned silver can move along pin ray");
}

#[test]
fn oracle_08_fourfold_quiet_repetition_vs_perpetual_check() {
    let mut board = Board::startpos();
    let seq = ["2h3h", "8b7b", "3h2h", "7b8b"];
    for cycle in 0..3 {
        for mv_str in seq {
            let mv = board.parse_usi_move(mv_str).unwrap();
            board.make_move(mv);
        }
        if cycle < 2 {
            assert_eq!(board.check_repetition(), RepetitionStatus::None);
        } else {
            assert_eq!(board.check_repetition(), RepetitionStatus::Draw);
        }
    }

    // Perpetual check: White King on 5a is in check from Black Rook on 5c
    let mut pcheck = Board::from_sfen("4k4/9/4R4/9/9/9/9/9/4K4 w - 1").unwrap();
    let pc_seq = ["5a4a", "5c4c", "4a5a", "4c5c"];
    let mut saw_perpetual_loss = false;
    for _ in 0..4 {
        for mv_str in pc_seq {
            let mv = pcheck.parse_usi_move(mv_str).unwrap();
            pcheck.make_move(mv);
            if matches!(
                pcheck.check_repetition(),
                RepetitionStatus::PerpetualCheckLoss | RepetitionStatus::PerpetualCheckWin
            ) {
                saw_perpetual_loss = true;
            }
        }
    }
    assert!(saw_perpetual_loss, "must detect perpetual check repetition");
}

#[test]
fn oracle_09_impasse_declaration_boundaries() {
    // Black King on 5a (in zone), 10 pieces in zone, 28 points -> can declare
    let win_board = Board::from_sfen(
        "4K4/RRRRRBBBB/PPPPPPPPP/9/9/9/9/9/4k4 b - 1",
    )
    .unwrap();
    assert!(win_board.can_declare_impasse_win());

    // Fewer than 10 pieces in zone -> cannot declare even with enough points
    let few_pieces = Board::from_sfen(
        "4K4/RRRRR4/9/9/9/9/9/9/4k4 b 2B4G 1",
    )
    .unwrap();
    assert!(!few_pieces.can_declare_impasse_win());
}

#[test]
fn oracle_10_book_transposition_and_usi_hit() {
    let mut engine = UsiEngine::new();
    let custom_db = "#YANEURAOU-DB2016 1.00\nsfen lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 99\n8c8d 2g2f 15 1 200\n";
    assert_eq!(engine.load_book_data(custom_db), 1);
    engine.handle_command("position startpos moves 7g7f", 0);
    engine.handle_command("go movetime 500", 0);
    let out = engine.drain_output();
    assert!(out.iter().any(|l| l.contains("book hit")));
    assert!(out.iter().any(|l| l == "bestmove 8c8d ponder 2g2f"));
}

#[test]
fn oracle_11_double_check_and_pinned_defender_uchifuzume() {
    // 1. Double check: White King 5a is checked by Black Bishop 7c and Black Rook 5c
    //    Only King moves are legal (blocking or capturing only one checker is illegal).
    let dc_board = Board::from_sfen("4k4/9/2B1R4/9/9/9/9/9/4K4 w G 1").unwrap();
    let mut dc_moves = Vec::new();
    dc_board.generate_legal_moves(&mut dc_moves);
    assert!(!dc_moves.is_empty());
    assert!(
        dc_moves.iter().all(|m| !m.is_drop() && m.from_sq() == dc_board.king_square(kiju_core::types::KijuColor::White).unwrap()),
        "double check must allow only king moves"
    );

    // 2. Pinned-defender Uchifuzume: White King 5a, White Silver 4a is pinned by Black Rook 1a,
    //    Black Gold 4b & 6b block escape, Black has P in hand -> P*5b is illegal Uchifuzume
    //    because White Silver 4a cannot capture 5b without exposing White King 5a to Rook 1a!
    let pinned_uchi = Board::from_sfen("4ks2R/3G1G3/3P1P3/9/9/9/9/9/4K4 b P 1").unwrap();
    assert!(
        pinned_uchi.parse_usi_move("P*5b").is_none(),
        "P*5b must be illegal Uchifuzume when only defender is pinned"
    );

    // 3. Compulsory promotion: Black Pawn on 5b -> 5a+ legal, 5a illegal
    let comp_promo = Board::from_sfen("4k4/4P4/9/9/9/9/9/9/4K4 b - 1").unwrap();
    assert!(comp_promo.parse_usi_move("5b5a+").is_some());
    assert!(comp_promo.parse_usi_move("5b5a").is_none());
}
