//! Handcrafted classical evaluation (Phase 1).
//! Evaluates from the side-to-move's perspective in centipawns.

use crate::board::Board;
use crate::types::{KijuColor, KijuPieceKind};

/// Evaluates the current position from `board.side_to_move()`'s perspective.
pub fn evaluate(board: &Board) -> i32 {
    let mut black_score = board.material_from_stm();
    if board.side_to_move() == KijuColor::White {
        black_score = -black_score;
    }

    let mut pst_black = 0i32;

    for sq in 0..81u8 {
        let Some(piece) = board.piece_at(sq) else {
            continue;
        };
        let rank = (sq % 9) as i32; // 0 = 'a' (top/White back), 8 = 'i' (bottom/Black back)
        let file = (sq / 9) as i32; // 0 = '1', 8 = '9'
        let rel_rank = if piece.color == KijuColor::Black {
            8 - rank // 0 = own back rank, 8 = enemy back rank
        } else {
            rank
        };
        let center_file_bonus = 4 - (file - 4).abs(); // 0..4

        let pos_val = match piece.kind {
            KijuPieceKind::Pawn => rel_rank * 8,
            KijuPieceKind::Lance => rel_rank * 6,
            KijuPieceKind::Knight => rel_rank * 10 + center_file_bonus * 4,
            KijuPieceKind::Silver => rel_rank * 10 + center_file_bonus * 6,
            KijuPieceKind::Gold => {
                if rel_rank <= 2 {
                    20 + center_file_bonus * 4
                } else {
                    rel_rank * 8 + center_file_bonus * 4
                }
            }
            KijuPieceKind::Bishop => center_file_bonus * 8 + rel_rank * 4,
            KijuPieceKind::Rook => rel_rank * 6 + center_file_bonus * 4,
            KijuPieceKind::King => {
                // Prefer staying on own back 2 ranks and away from center file
                let back_bonus = if rel_rank <= 1 { 35 } else if rel_rank == 2 { 15 } else { -20 * (rel_rank - 2) };
                let edge_safety = (file - 4).abs() * 10;
                back_bonus + edge_safety
            }
            KijuPieceKind::ProPawn
            | KijuPieceKind::ProLance
            | KijuPieceKind::ProKnight
            | KijuPieceKind::ProSilver => rel_rank * 12 + center_file_bonus * 8,
            KijuPieceKind::Horse | KijuPieceKind::Dragon => {
                center_file_bonus * 10 + rel_rank * 8 + 30
            }
        };

        if piece.color == KijuColor::Black {
            pst_black += pos_val;
        } else {
            pst_black -= pos_val;
        }
    }

    // King safety: friendly gold/silver shield around each king
    let black_safety = king_shield_score(board, KijuColor::Black);
    let white_safety = king_shield_score(board, KijuColor::White);

    let total_black = black_score + pst_black + (black_safety - white_safety);
    if board.side_to_move() == KijuColor::Black {
        total_black
    } else {
        -total_black
    }
}

fn king_shield_score(board: &Board, color: KijuColor) -> i32 {
    let Some(ksq) = board.king_square(color) else {
        return 0;
    };
    let kf = (ksq / 9) as i32;
    let kr = (ksq % 9) as i32;
    let mut score = 0i32;

    for df in -1..=1 {
        for dr in -1..=1 {
            if df == 0 && dr == 0 {
                continue;
            }
            let nf = kf + df;
            let nr = kr + dr;
            if !(0..9).contains(&nf) || !(0..9).contains(&nr) {
                continue;
            }
            let nsq = (nf * 9 + nr) as u8;
            if let Some(p) = board.piece_at(nsq) {
                if p.color == color {
                    score += match p.kind {
                        KijuPieceKind::Gold | KijuPieceKind::Silver => 28,
                        KijuPieceKind::ProPawn
                        | KijuPieceKind::ProLance
                        | KijuPieceKind::ProKnight
                        | KijuPieceKind::ProSilver => 22,
                        _ => 8,
                    };
                } else {
                    score -= 25;
                }
            }
        }
    }
    score
}
