//! Classical evaluation with Shogi-specific features and profile weights.
//! Evaluates from the side-to-move's perspective in centipawns.

use crate::bitboard::{
    bishop_attacks, lance_attacks, rook_attacks, KING_RING_DIST2, STEP_KING,
};
use crate::board::Board;
use crate::profile::CompiledProfileParams;
use crate::types::{KijuColor, KijuPieceKind};

#[derive(Copy, Clone, Debug, Default)]
pub struct EvalBreakdown {
    pub total: i32,
    pub material: i32,
    pub positional: i32,
    pub king_safety: i32,
    pub attack: i32,
    pub mobility: i32,
    pub connectivity: i32,
}

/// Convenience wrapper using default profile parameters.
pub fn evaluate(board: &Board) -> i32 {
    let params = CompiledProfileParams::default();
    evaluate_with_params(board, &params, 0)
}

/// Evaluates the current position from `board.side_to_move()`'s perspective.
pub fn evaluate_with_params(
    board: &Board,
    params: &CompiledProfileParams,
    handicap_baseline_black_cp: i32,
) -> i32 {
    const HAND_KINDS: [KijuPieceKind; 7] = [
        KijuPieceKind::Pawn,
        KijuPieceKind::Lance,
        KijuPieceKind::Knight,
        KijuPieceKind::Silver,
        KijuPieceKind::Gold,
        KijuPieceKind::Bishop,
        KijuPieceKind::Rook,
    ];

    let mut mat_black = 0i32;
    let mut pos_black = 0i32;
    let mut mob_black = 0i32;
    let mut b_occ = 0u128;
    let mut w_occ = 0u128;
    let occ = board.occupied_bb();

    let mut occ_iter = occ;
    while occ_iter != 0 {
        let sq = occ_iter.trailing_zeros() as u8;
        occ_iter &= occ_iter - 1;
        let Some(piece) = board.piece_at(sq) else {
            continue;
        };
        let bit = 1u128 << (sq as usize);
        let sign = if piece.color == KijuColor::Black {
            b_occ |= bit;
            1
        } else {
            w_occ |= bit;
            -1
        };
        mat_black += sign * params.piece_val[piece.kind.index()];
        pos_black += sign * params.pst[piece.color.index()][piece.kind.index()][sq as usize];
        match piece.kind {
            KijuPieceKind::Rook | KijuPieceKind::Dragon => {
                mob_black += sign * (rook_attacks(sq as usize, occ).count_ones() as i32) * 10;
            }
            KijuPieceKind::Bishop | KijuPieceKind::Horse => {
                mob_black += sign * (bishop_attacks(sq as usize, occ).count_ones() as i32) * 10;
            }
            _ => {}
        }
    }

    for (kind_idx, &kind) in HAND_KINDS.iter().enumerate() {
        let b_cnt = board.hand_count(KijuColor::Black, kind) as i32;
        let w_cnt = board.hand_count(KijuColor::White, kind) as i32;
        if b_cnt != w_cnt {
            mat_black += (b_cnt - w_cnt) * params.hand_val[kind_idx];
        }
    }

    // Fast O(1) king-ring defense/pressure check
    let mut king_black = 0i32;
    if let Some(bk) = board.king_square(KijuColor::Black) {
        let ring = crate::bitboard::STEP_KING[bk as usize];
        let def = (ring & b_occ).count_ones() as i32;
        let atk = (ring & w_occ).count_ones() as i32;
        king_black += def * 6 - atk * 65;
    }
    if let Some(wk) = board.king_square(KijuColor::White) {
        let ring = crate::bitboard::STEP_KING[wk as usize];
        let def = (ring & w_occ).count_ones() as i32;
        let atk = (ring & b_occ).count_ones() as i32;
        king_black -= def * 6 - atk * 65;
    }

    let mut total_black =
        mat_black + pos_black + mob_black + (king_black * params.king_safety_weight) / 100;

    if params.handicap_mode {
        total_black -= handicap_baseline_black_cp;
    }

    if board.side_to_move() == KijuColor::Black {
        total_black
    } else {
        -total_black
    }
}

/// Computes full evaluation breakdown from `board.side_to_move()`'s perspective.
pub fn evaluate_breakdown(
    board: &Board,
    params: &CompiledProfileParams,
    handicap_baseline_black_cp: i32,
) -> EvalBreakdown {
    let mut mat_black = 0i32;
    let mut pos_black = 0i32;
    let mut mob_black = 0i32;
    let mut conn_black = 0i32;
    let mut idle_black = 0i32;

    let mut black_rook_sq: Option<u8> = None;
    let mut white_rook_sq: Option<u8> = None;
    let black_king_sq = board.king_square(KijuColor::Black);
    let white_king_sq = board.king_square(KijuColor::White);

    let occ = board.occupied_bb();
    let mut occ_iter = occ;
    while occ_iter != 0 {
        let sq = occ_iter.trailing_zeros() as u8;
        occ_iter &= occ_iter - 1;
        let Some(piece) = board.piece_at(sq) else {
            continue;
        };
        let is_black = piece.color == KijuColor::Black;
        let sign = if is_black { 1 } else { -1 };

        mat_black += sign * params.piece_val[piece.kind.index()];
        pos_black += sign * params.pst[piece.color.index()][piece.kind.index()][sq as usize];

        if piece.kind == KijuPieceKind::Rook {
            if is_black {
                black_rook_sq = Some(sq);
            } else {
                white_rook_sq = Some(sq);
            }
        }

        // Bitboard ray mobility for sliding pieces
        let mob = match piece.kind {
            KijuPieceKind::Rook | KijuPieceKind::Dragon => {
                (rook_attacks(sq as usize, occ).count_ones() as i32) * 10
            }
            KijuPieceKind::Bishop | KijuPieceKind::Horse => {
                (bishop_attacks(sq as usize, occ).count_ones() as i32) * 10
            }
            KijuPieceKind::Lance => {
                (lance_attacks(piece.color, sq as usize, occ).count_ones() as i32) * 4
            }
            _ => 0,
        };
        mob_black += sign * mob;

        // Connectivity / thickness for Gold, Silver, and Pawns
        if matches!(
            piece.kind,
            KijuPieceKind::Gold | KijuPieceKind::Silver | KijuPieceKind::Pawn
        ) {
            let friendly_non_king =
                board.color_bb(piece.color) & !board.piece_bb(piece.color, KijuPieceKind::King);
            let conn = (STEP_KING[sq as usize] & friendly_non_king).count_ones() as i32;
            conn_black += sign * conn * 6;
        }

        // Early Knight jump penalty when pawn on same file is still on home rank
        if piece.kind == KijuPieceKind::Knight {
            let file = sq / 9;
            let rank = sq % 9;
            let is_early_jump = if is_black { rank == 6 } else { rank == 2 };
            if is_early_jump {
                let home_pawn_sq = file * 9 + if is_black { 6 } else { 2 };
                if home_pawn_sq != sq {
                    if let Some(adj) = board.piece_at(home_pawn_sq) {
                        if adj.color == piece.color && adj.kind == KijuPieceKind::Pawn {
                            idle_black -= sign * 25;
                        }
                    }
                }
            }
        }
    }

    // Hand piece material
    for color in [KijuColor::Black, KijuColor::White] {
        let sign = if color == KijuColor::Black { 1 } else { -1 };
        for (hi, kind) in KijuPieceKind::HAND_KINDS.iter().enumerate() {
            let cnt = board.hand_count(color, *kind) as i32;
            if cnt > 0 {
                mat_black += sign * params.hand_val[hi] * cnt;
            }
        }
    }

    // King-Rook proximity penalty (玉飛接近)
    if let (Some(ksq), Some(rsq)) = (black_king_sq, black_rook_sq) {
        let kf = (ksq / 9) as i32;
        let rf = (rsq / 9) as i32;
        if (kf - rf).abs() <= 1 {
            idle_black -= 45;
        }
    }
    if let (Some(ksq), Some(rsq)) = (white_king_sq, white_rook_sq) {
        let kf = (ksq / 9) as i32;
        let rf = (rsq / 9) as i32;
        if (kf - rf).abs() <= 1 {
            idle_black += 45;
        }
    }

    if params.handicap_mode {
        mat_black -= handicap_baseline_black_cp;
    }

    // Opening Bishop/Rook pawn development polish (symmetric for Black & White)
    let mut dev_black = 0i32;
    if board.piece_at(6 * 9 + 6).map_or(true, |p| !(p.color == KijuColor::Black && p.kind == KijuPieceKind::Pawn)) {
        dev_black += 16; // Black 7g pawn advanced
    }
    if board.piece_at(1 * 9 + 6).map_or(true, |p| !(p.color == KijuColor::Black && p.kind == KijuPieceKind::Pawn)) {
        dev_black += 14; // Black 2g pawn advanced
    }
    if board.piece_at(2 * 9 + 2).map_or(true, |p| !(p.color == KijuColor::White && p.kind == KijuPieceKind::Pawn)) {
        dev_black -= 16; // White 3c pawn advanced
    }
    if board.piece_at(7 * 9 + 2).map_or(true, |p| !(p.color == KijuColor::White && p.kind == KijuPieceKind::Pawn)) {
        dev_black -= 14; // White 8c pawn advanced
    }
    pos_black += dev_black;

    let (b_safety, w_danger_on_b) = king_safety_and_danger(board, KijuColor::Black, black_king_sq);
    let (w_safety, b_danger_on_w) = king_safety_and_danger(board, KijuColor::White, white_king_sq);

    let safety_black = (b_safety - w_safety) * params.king_safety_weight / 100;
    let attack_black = (b_danger_on_w * params.attack_weight / 100)
        - (w_danger_on_b * params.king_safety_weight / 100);
    let mobility_black = mob_black * params.mobility_weight / 100;
    let connectivity_black = conn_black * params.connectivity_weight / 100;
    let idle_scaled_black = idle_black * params.idle_piece_penalty / 100;

    let positional_black = pos_black + idle_scaled_black;
    let total_black = mat_black
        + positional_black
        + safety_black
        + attack_black
        + mobility_black
        + connectivity_black;

    let stm_sign = if board.side_to_move() == KijuColor::Black {
        1
    } else {
        -1
    };

    EvalBreakdown {
        total: total_black * stm_sign,
        material: mat_black * stm_sign,
        positional: positional_black * stm_sign,
        king_safety: safety_black * stm_sign,
        attack: attack_black * stm_sign,
        mobility: mobility_black * stm_sign,
        connectivity: connectivity_black * stm_sign,
    }
}

fn king_safety_and_danger(
    board: &Board,
    king_color: KijuColor,
    ksq_opt: Option<u8>,
) -> (i32, i32) {
    let Some(ksq) = ksq_opt else {
        return (0, 0);
    };
    let kr = (ksq % 9) as i32;
    let enemy_color = king_color.flip();

    let mut safety = 0i32;
    let mut shield_units = 0i32;
    let mut board_danger = 0i32;

    let ring1 = STEP_KING[ksq as usize];
    let mut r1_iter = ring1 & board.occupied_bb();
    while r1_iter != 0 {
        let nsq = r1_iter.trailing_zeros() as u8;
        r1_iter &= r1_iter - 1;
        if let Some(p) = board.piece_at(nsq) {
            if p.color == king_color {
                match p.kind {
                    KijuPieceKind::Gold
                    | KijuPieceKind::Silver
                    | KijuPieceKind::ProPawn
                    | KijuPieceKind::ProLance
                    | KijuPieceKind::ProKnight
                    | KijuPieceKind::ProSilver => {
                        safety += 32;
                        shield_units += 2;
                    }
                    _ => {
                        safety += 10;
                        shield_units += 1;
                    }
                }
            } else {
                board_danger += match p.kind {
                    KijuPieceKind::Dragon | KijuPieceKind::Horse => 45,
                    KijuPieceKind::Rook
                    | KijuPieceKind::Bishop
                    | KijuPieceKind::Gold
                    | KijuPieceKind::Silver
                    | KijuPieceKind::ProPawn
                    | KijuPieceKind::ProLance
                    | KijuPieceKind::ProKnight
                    | KijuPieceKind::ProSilver => 34,
                    _ => 22,
                };
            }
        }
    }

    let mut r2_iter = KING_RING_DIST2[ksq as usize] & board.color_bb(enemy_color);
    while r2_iter != 0 {
        let nsq = r2_iter.trailing_zeros() as u8;
        r2_iter &= r2_iter - 1;
        if let Some(p) = board.piece_at(nsq) {
            board_danger += match p.kind {
                KijuPieceKind::Dragon | KijuPieceKind::Horse => 28,
                KijuPieceKind::Rook | KijuPieceKind::Bishop => 20,
                KijuPieceKind::Gold
                | KijuPieceKind::Silver
                | KijuPieceKind::ProPawn
                | KijuPieceKind::ProLance
                | KijuPieceKind::ProKnight
                | KijuPieceKind::ProSilver => 18,
                KijuPieceKind::Knight => 16,
                _ => 10,
            };
        }
    }

    // Long-range enemy sliding rays aimed at the king's 3x3 zone (dist > 2)
    let king_zone = ring1 | (1u128 << (ksq as usize));
    let near_mask = ring1 | KING_RING_DIST2[ksq as usize] | (1u128 << (ksq as usize));
    let occ = board.occupied_bb();
    let mut ray_danger = 0i32;

    let mut rooks = (board.piece_bb(enemy_color, KijuPieceKind::Rook)
        | board.piece_bb(enemy_color, KijuPieceKind::Dragon))
        & !near_mask;
    while rooks != 0 {
        let sq = rooks.trailing_zeros() as usize;
        rooks &= rooks - 1;
        if (rook_attacks(sq, occ) & king_zone) != 0 {
            ray_danger += 20;
        }
    }

    let mut bishops = (board.piece_bb(enemy_color, KijuPieceKind::Bishop)
        | board.piece_bb(enemy_color, KijuPieceKind::Horse))
        & !near_mask;
    while bishops != 0 {
        let sq = bishops.trailing_zeros() as usize;
        bishops &= bishops - 1;
        if (bishop_attacks(sq, occ) & king_zone) != 0 {
            ray_danger += 20;
        }
    }

    let mut lances = board.piece_bb(enemy_color, KijuPieceKind::Lance) & !near_mask;
    while lances != 0 {
        let sq = lances.trailing_zeros() as usize;
        lances &= lances - 1;
        if (lance_attacks(enemy_color, sq, occ) & king_zone) != 0 {
            ray_danger += 20;
        }
    }

    let hand_power = (board.hand_count(enemy_color, KijuPieceKind::Gold) as i32 * 16
        + board.hand_count(enemy_color, KijuPieceKind::Silver) as i32 * 12
        + board.hand_count(enemy_color, KijuPieceKind::Rook) as i32 * 20
        + board.hand_count(enemy_color, KijuPieceKind::Bishop) as i32 * 16
        + board.hand_count(enemy_color, KijuPieceKind::Knight) as i32 * 8
        + board.hand_count(enemy_color, KijuPieceKind::Lance) as i32 * 7
        + board.hand_count(enemy_color, KijuPieceKind::Pawn) as i32 * 2)
    .min(90);

    let total_board_danger = board_danger + ray_danger;
    if total_board_danger == 0 && hand_power == 0 {
        return (safety, 0);
    }

    let rel_rank = if king_color == KijuColor::Black {
        8 - kr
    } else {
        kr
    };
    let exposure = if rel_rank >= 4 {
        50
    } else if rel_rank == 3 {
        36
    } else if rel_rank == 2 {
        16
    } else {
        0
    };
    let naked_penalty = if shield_units == 0 {
        32
    } else if shield_units == 1 {
        16
    } else if shield_units == 2 {
        6
    } else {
        0
    };
    let hand_threat = if total_board_danger >= 15 || shield_units <= 2 {
        hand_power * (7 - shield_units.min(5)) / 4
    } else {
        0
    };

    let danger_units = (total_board_danger + exposure + naked_penalty + hand_threat - shield_units * 4).max(0);
    let danger_cp = ((danger_units * danger_units) / 14 + danger_units * 2).min(2800);

    (safety, danger_cp)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn king_in_mating_net_overrides_material_advantage() {
        // Black is ahead in material (~+800cp) but Black's king on 5i
        // is surrounded by White's Silver/Dragon/Gold-in-hand mating net.
        let b = Board::from_sfen("4k4/9/9/9/9/9/9/3s1+r3/4K4 b BGg 1").unwrap();
        let score = evaluate(&b);
        assert!(
            score < 0,
            "expected negative eval when king is in mating net, got {}",
            score
        );
    }
}
