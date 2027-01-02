//! Classical evaluation with Shogi-specific features and profile weights.
//! Evaluates from the side-to-move's perspective in centipawns.

use crate::bitboard::{
    bishop_attacks, lance_attacks, rook_attacks, FILE_MASK, KING_RING_DIST2, STEP_KING, STEP_PAWN,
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
#[inline]
pub fn evaluate_with_params(
    board: &Board,
    params: &CompiledProfileParams,
    handicap_baseline_black_cp: i32,
) -> i32 {
    evaluate_breakdown(board, params, handicap_baseline_black_cp).total
}

#[inline]
fn gold_like_bb(board: &Board, color: KijuColor) -> u128 {
    board.piece_bb(color, KijuPieceKind::Gold)
        | board.piece_bb(color, KijuPieceKind::Silver)
        | board.piece_bb(color, KijuPieceKind::ProPawn)
        | board.piece_bb(color, KijuPieceKind::ProLance)
        | board.piece_bb(color, KijuPieceKind::ProKnight)
        | board.piece_bb(color, KijuPieceKind::ProSilver)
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

    let black_king_sq = board.king_square(KijuColor::Black);
    let white_king_sq = board.king_square(KijuColor::White);
    let b_non_king =
        board.color_bb(KijuColor::Black) & !board.piece_bb(KijuColor::Black, KijuPieceKind::King);
    let w_non_king =
        board.color_bb(KijuColor::White) & !board.piece_bb(KijuColor::White, KijuPieceKind::King);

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

        // Connectivity / thickness for Gold, Silver, Promoted pieces, and Pawns
        if matches!(
            piece.kind,
            KijuPieceKind::Gold
                | KijuPieceKind::Silver
                | KijuPieceKind::ProPawn
                | KijuPieceKind::ProLance
                | KijuPieceKind::ProKnight
                | KijuPieceKind::ProSilver
                | KijuPieceKind::Pawn
        ) {
            let friendly_non_king = if is_black { b_non_king } else { w_non_king };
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
    for (hi, kind) in KijuPieceKind::HAND_KINDS.iter().enumerate() {
        let b_cnt = board.hand_count(KijuColor::Black, *kind) as i32;
        let w_cnt = board.hand_count(KijuColor::White, *kind) as i32;
        if b_cnt != w_cnt {
            mat_black += (b_cnt - w_cnt) * params.hand_val[hi];
        }
    }

    // King-Rook proximity penalty (guarded against 0 bitboard)
    if let Some(ksq) = black_king_sq {
        let kf = (ksq / 9) as i32;
        let mut rooks = board.piece_bb(KijuColor::Black, KijuPieceKind::Rook);
        while rooks != 0 {
            let rsq = rooks.trailing_zeros() as u8;
            rooks &= rooks - 1;
            let rf = (rsq / 9) as i32;
            if (kf - rf).abs() <= 1 {
                idle_black -= 45;
            }
        }
    }
    if let Some(ksq) = white_king_sq {
        let kf = (ksq / 9) as i32;
        let mut rooks = board.piece_bb(KijuColor::White, KijuPieceKind::Rook);
        while rooks != 0 {
            let rsq = rooks.trailing_zeros() as u8;
            rooks &= rooks - 1;
            let rf = (rsq / 9) as i32;
            if (kf - rf).abs() <= 1 {
                idle_black += 45;
            }
        }
    }

    if params.handicap_mode {
        mat_black -= handicap_baseline_black_cp;
    }

    // Opening Bishop/Rook pawn development polish via O(1) bit-tests
    let b_pawns = board.piece_bb(KijuColor::Black, KijuPieceKind::Pawn);
    let w_pawns = board.piece_bb(KijuColor::White, KijuPieceKind::Pawn);
    let mut dev_black = 0i32;
    if (b_pawns & (1u128 << (6 * 9 + 6))) == 0 {
        dev_black += 16; // Black 7g pawn advanced
    }
    if (b_pawns & (1u128 << (1 * 9 + 6))) == 0 {
        dev_black += 14; // Black 2g pawn advanced
    }
    if (w_pawns & (1u128 << (2 * 9 + 2))) == 0 {
        dev_black -= 16; // White 3c pawn advanced
    }
    if (w_pawns & (1u128 << (7 * 9 + 2))) == 0 {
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
    let ksq_idx = ksq as usize;
    let kr = (ksq % 9) as i32;
    let enemy_color = king_color.flip();

    let ring1 = STEP_KING[ksq_idx];
    let own_r1 = ring1 & board.color_bb(king_color);
    let own_gs = (own_r1 & gold_like_bb(board, king_color)).count_ones() as i32;
    let own_other = (own_r1.count_ones() as i32) - own_gs;
    let mut safety = own_gs * 32 + own_other * 10;
    let shield_units = own_gs * 2 + own_other;

    let rel_rank = if king_color == KijuColor::Black {
        8 - kr
    } else {
        kr
    };
    let own_heavy_or_gold = gold_like_bb(board, king_color)
        | board.piece_bb(king_color, KijuPieceKind::Dragon)
        | board.piece_bb(king_color, KijuPieceKind::Horse);
    let near_escorts =
        ((ring1 | KING_RING_DIST2[ksq_idx]) & own_heavy_or_gold).count_ones() as i32;
    let is_escorted_entering = rel_rank >= 4 && near_escorts >= 2;
    if is_escorted_entering {
        safety += near_escorts * 32 + (rel_rank - 3) * 28;
    }

    let harmless_enemy_pawns = board.piece_bb(enemy_color, KijuPieceKind::Pawn)
        & !STEP_PAWN[king_color.index()][ksq_idx]
        & !FILE_MASK[ksq_idx / 9];
    let enemy_all = board.color_bb(enemy_color) & !harmless_enemy_pawns;
    let enemy_hd = board.piece_bb(enemy_color, KijuPieceKind::Dragon)
        | board.piece_bb(enemy_color, KijuPieceKind::Horse);
    let enemy_rb = board.piece_bb(enemy_color, KijuPieceKind::Rook)
        | board.piece_bb(enemy_color, KijuPieceKind::Bishop);
    let enemy_gs = gold_like_bb(board, enemy_color);

    let e_r1 = ring1 & enemy_all;
    let r1_danger = if e_r1 == 0 {
        0
    } else {
        let hd = (e_r1 & enemy_hd).count_ones() as i32;
        let rb_gs = (e_r1 & (enemy_rb | enemy_gs)).count_ones() as i32;
        let other = (e_r1.count_ones() as i32) - hd - rb_gs;
        hd * 45 + rb_gs * 34 + other * 22
    };

    let e_r2 = KING_RING_DIST2[ksq_idx] & enemy_all;
    let r2_danger = if e_r2 == 0 {
        0
    } else {
        let hd = (e_r2 & enemy_hd).count_ones() as i32;
        let rb = (e_r2 & enemy_rb).count_ones() as i32;
        let gs = (e_r2 & enemy_gs).count_ones() as i32;
        let kn = (e_r2 & board.piece_bb(enemy_color, KijuPieceKind::Knight)).count_ones() as i32;
        let other = (e_r2.count_ones() as i32) - hd - rb - gs - kn;
        hd * 28 + rb * 20 + gs * 18 + kn * 16 + other * 10
    };

    let board_danger = r1_danger + r2_danger;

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

    let enemy_has_spear = board.hand_count(enemy_color, KijuPieceKind::Lance) > 0
        || board.hand_count(enemy_color, KijuPieceKind::Rook) > 0;
    let skewer_danger = if enemy_has_spear && !is_escorted_entering {
        let fwd_ray = lance_attacks(king_color, ksq_idx, occ);
        let no_own_front_shield = (fwd_ray & board.color_bb(king_color)) == 0;
        let has_drop_gap = (fwd_ray & !occ) != 0;
        if no_own_front_shield && has_drop_gap {
            let near_enemy_major = ((ring1 | KING_RING_DIST2[ksq_idx])
                & (board.piece_bb(enemy_color, KijuPieceKind::Rook)
                    | board.piece_bb(enemy_color, KijuPieceKind::Dragon)))
                != 0;
            if near_enemy_major { 30 } else { 14 }
        } else {
            0
        }
    } else {
        0
    };

    let base_board_danger = board_danger + ray_danger + skewer_danger;
    if base_board_danger == 0 && hand_power == 0 {
        return (safety, 0);
    }

    let occ_no_king = occ & !(1u128 << ksq_idx);
    let mut cand_esc = ring1 & !board.color_bb(king_color);
    let mut safe_escapes = 0i32;
    while cand_esc != 0 {
        let esq = cand_esc.trailing_zeros() as u8;
        cand_esc &= cand_esc - 1;
        if board.attackers_to(esq, enemy_color, occ_no_king) == 0 {
            safe_escapes += 1;
        }
    }
    let coffin_danger = if base_board_danger > 0 || hand_power >= 12 {
        match safe_escapes {
            0 => 38,
            1 => 22,
            2 => 10,
            _ => 0,
        }
    } else {
        0
    };

    let total_board_danger = base_board_danger + coffin_danger;
    let exposure = if is_escorted_entering {
        0
    } else if rel_rank >= 4 {
        50
    } else if rel_rank == 3 {
        36
    } else if rel_rank == 2 {
        16
    } else {
        0
    };
    let naked_penalty = if is_escorted_entering {
        0
    } else if shield_units == 0 {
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

    #[test]
    fn mino_castle_scores_higher_than_naked_king() {
        let mino = Board::from_sfen("4k4/9/9/9/9/9/7S1/6GK1/5G3 b - 1").unwrap();
        let naked = Board::from_sfen("4k4/9/9/9/9/9/1S7/9/3G1K1G1 b - 1").unwrap();
        let mino_score = evaluate(&mino);
        let naked_score = evaluate(&naked);
        assert!(
            mino_score >= naked_score + 80,
            "Mino castle ({}) should score at least +80cp higher than naked king ({})",
            mino_score,
            naked_score
        );
    }

    #[test]
    fn enemy_hand_pieces_amplify_king_danger_in_leaf_eval() {
        let no_hand = Board::from_sfen("4k4/9/9/9/9/9/9/3s5/4K4 b - 1").unwrap();
        let with_hand = Board::from_sfen("4k4/9/9/9/9/9/9/3s5/4K4 b rg 1").unwrap();
        let params = CompiledProfileParams::default();
        let s_no = evaluate_with_params(&no_hand, &params, 0);
        let s_with = evaluate_with_params(&with_hand, &params, 0);
        // Material difference of Rook + Gold in hand is 980 + 600 = 1580cp;
        // nonlinear king danger must amplify the penalty beyond pure material.
        let mat_diff = params.hand_val[KijuPieceKind::Rook.hand_index().unwrap()]
            + params.hand_val[KijuPieceKind::Gold.hand_index().unwrap()];
        assert!(
            s_no - s_with > mat_diff + 150,
            "expected nonlinear hand danger amplification (> {} + 150), got delta {}",
            mat_diff,
            s_no - s_with
        );
    }

    #[test]
    fn all_profile_style_weights_affect_evaluate_with_params() {
        let board = Board::from_sfen(
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 1",
        )
        .unwrap();
        let base_params = CompiledProfileParams::default();
        let base_score = evaluate_with_params(&board, &base_params, 0);
        assert_eq!(base_score, evaluate_breakdown(&board, &base_params, 0).total);

        let asym_board = Board::from_sfen("4k4/9/9/9/9/9/7S1/6GK1/5G3 b - 1").unwrap();
        let asym_base = evaluate_with_params(&asym_board, &base_params, 0);

        let mut p_king = base_params.clone();
        p_king.king_safety_weight = 180;
        assert_ne!(evaluate_with_params(&asym_board, &p_king, 0), asym_base);

        let mut p_mob = base_params.clone();
        p_mob.mobility_weight = 180;
        assert_ne!(evaluate_with_params(&board, &p_mob, 0), base_score);

        let mut p_conn = base_params.clone();
        p_conn.connectivity_weight = 180;
        assert_ne!(evaluate_with_params(&asym_board, &p_conn, 0), asym_base);

        let attack_board = Board::from_sfen("4k4/9/4P4/9/9/9/9/3s5/4K4 b g 1").unwrap();
        let atk_base = evaluate_with_params(&attack_board, &base_params, 0);
        let mut p_atk = base_params.clone();
        p_atk.attack_weight = 180;
        assert_ne!(evaluate_with_params(&attack_board, &p_atk, 0), atk_base);

        let kr_board = Board::from_sfen("4k4/9/9/9/9/9/9/4R4/4K4 b - 1").unwrap();
        let kr_base = evaluate_with_params(&kr_board, &base_params, 0);
        let mut p_idle = base_params;
        p_idle.idle_piece_penalty = 180;
        assert_ne!(evaluate_with_params(&kr_board, &p_idle, 0), kr_base);
    }

    #[test]
    fn entering_king_6d_vastly_outscores_coffined_8f_in_real_game_position() {
        let sfen = "5Ssnl/2+B+R1n1k1/ppp1p1gp1/5pp1p/2KG5/3p+s2B1/PP4PPP/2r3G2/L6NL b GN2Psl2p 1";

        let mut b_6d = Board::from_sfen(sfen).unwrap();
        assert!(b_6d.make_move(b_6d.parse_usi_move("7e6d").unwrap()));
        let score_6d = -evaluate(&b_6d);

        let mut b_8f = Board::from_sfen(sfen).unwrap();
        assert!(b_8f.make_move(b_8f.parse_usi_move("7e8f").unwrap()));
        let score_8f = -evaluate(&b_8f);

        assert!(
            score_6d > score_8f + 350,
            "expected entering 6d ({}) > coffined 8f ({}) + 350",
            score_6d,
            score_8f
        );
    }
}
