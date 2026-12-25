//! Classical evaluation with Shogi-specific features and profile weights.
//! Evaluates from the side-to-move's perspective in centipawns.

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
    evaluate_breakdown(board, params, handicap_baseline_black_cp).total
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

    for sq in 0..81u8 {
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

        // Ray mobility for sliding pieces
        let mob = match piece.kind {
            KijuPieceKind::Rook | KijuPieceKind::Dragon => {
                count_ray_squares(board, sq, &[(1, 0), (-1, 0), (0, 1), (0, -1)]) * 10
            }
            KijuPieceKind::Bishop | KijuPieceKind::Horse => {
                count_ray_squares(board, sq, &[(1, 1), (1, -1), (-1, 1), (-1, -1)]) * 10
            }
            KijuPieceKind::Lance => {
                let dr = if is_black { -1 } else { 1 };
                count_ray_squares(board, sq, &[(0, dr)]) * 4
            }
            _ => 0,
        };
        mob_black += sign * mob;

        // Connectivity / thickness for Gold, Silver, and Pawns
        if matches!(
            piece.kind,
            KijuPieceKind::Gold | KijuPieceKind::Silver | KijuPieceKind::Pawn
        ) {
            let conn = count_friendly_neighbors(board, sq, piece.color);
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

fn count_ray_squares(board: &Board, sq: u8, dirs: &[(i32, i32)]) -> i32 {
    let f0 = (sq / 9) as i32;
    let r0 = (sq % 9) as i32;
    let mut count = 0i32;
    for &(df, dr) in dirs {
        let mut f = f0 + df;
        let mut r = r0 + dr;
        while (0..9).contains(&f) && (0..9).contains(&r) {
            count += 1;
            let nsq = (f * 9 + r) as u8;
            if board.piece_at(nsq).is_some() {
                break;
            }
            f += df;
            r += dr;
        }
    }
    count
}

fn count_friendly_neighbors(board: &Board, sq: u8, color: KijuColor) -> i32 {
    let f0 = (sq / 9) as i32;
    let r0 = (sq % 9) as i32;
    let mut count = 0i32;
    for df in -1..=1 {
        for dr in -1..=1 {
            if df == 0 && dr == 0 {
                continue;
            }
            let f = f0 + df;
            let r = r0 + dr;
            if !(0..9).contains(&f) || !(0..9).contains(&r) {
                continue;
            }
            if let Some(p) = board.piece_at((f * 9 + r) as u8) {
                if p.color == color && p.kind != KijuPieceKind::King {
                    count += 1;
                }
            }
        }
    }
    count
}

fn king_safety_and_danger(
    board: &Board,
    king_color: KijuColor,
    ksq_opt: Option<u8>,
) -> (i32, i32) {
    let Some(ksq) = ksq_opt else {
        return (0, 0);
    };
    let kf = (ksq / 9) as i32;
    let kr = (ksq % 9) as i32;
    let enemy_color = king_color.flip();

    let mut safety = 0i32;
    let mut shield_units = 0i32;
    let mut board_danger = 0i32;

    for df in -2..=2 {
        for dr in -2..=2 {
            if df == 0 && dr == 0 {
                continue;
            }
            let nf = kf + df;
            let nr = kr + dr;
            if !(0..9).contains(&nf) || !(0..9).contains(&nr) {
                continue;
            }
            let dist = df.abs().max(dr.abs());
            let nsq = (nf * 9 + nr) as u8;
            if let Some(p) = board.piece_at(nsq) {
                if p.color == king_color {
                    if dist == 1 {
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
                    }
                } else if dist == 1 {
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
                } else {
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
        }
    }

    // Long-range enemy sliding rays aimed at the king's 3x3 zone (dist > 2)
    let mut ray_danger = 0i32;
    for sq in 0..81u8 {
        let Some(p) = board.piece_at(sq) else {
            continue;
        };
        if p.color != enemy_color {
            continue;
        }
        let pf = (sq / 9) as i32;
        let pr = (sq % 9) as i32;
        if (pf - kf).abs().max((pr - kr).abs()) <= 2 {
            continue;
        }
        let hits_zone = match p.kind {
            KijuPieceKind::Rook | KijuPieceKind::Dragon => {
                ray_hits_king_zone(board, pf, pr, kf, kr, &[(1, 0), (-1, 0), (0, 1), (0, -1)])
            }
            KijuPieceKind::Bishop | KijuPieceKind::Horse => {
                ray_hits_king_zone(board, pf, pr, kf, kr, &[(1, 1), (1, -1), (-1, 1), (-1, -1)])
            }
            KijuPieceKind::Lance => {
                let dr = if enemy_color == KijuColor::Black { -1 } else { 1 };
                ray_hits_king_zone(board, pf, pr, kf, kr, &[(0, dr)])
            }
            _ => false,
        };
        if hits_zone {
            ray_danger += 20;
        }
    }

    let hand_power = (board.hand_count(enemy_color, KijuPieceKind::Gold) as i32 * 12
        + board.hand_count(enemy_color, KijuPieceKind::Silver) as i32 * 10
        + board.hand_count(enemy_color, KijuPieceKind::Rook) as i32 * 16
        + board.hand_count(enemy_color, KijuPieceKind::Bishop) as i32 * 14
        + board.hand_count(enemy_color, KijuPieceKind::Knight) as i32 * 7
        + board.hand_count(enemy_color, KijuPieceKind::Lance) as i32 * 6
        + board.hand_count(enemy_color, KijuPieceKind::Pawn) as i32 * 2)
    .min(60);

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
        45
    } else if rel_rank == 3 {
        32
    } else if rel_rank == 2 {
        14
    } else {
        0
    };
    let naked_penalty = if shield_units == 0 {
        18
    } else if shield_units == 1 {
        8
    } else {
        0
    };
    let hand_threat = if total_board_danger >= 15 || shield_units <= 2 {
        hand_power * (6 - shield_units.min(5)) / 4
    } else {
        0
    };

    let danger_units = (total_board_danger + exposure + naked_penalty + hand_threat - shield_units * 5).max(0);
    let danger_cp = ((danger_units * danger_units) / 12 + danger_units * 2).min(2600);

    (safety, danger_cp)
}

fn ray_hits_king_zone(
    board: &Board,
    pf: i32,
    pr: i32,
    kf: i32,
    kr: i32,
    dirs: &[(i32, i32)],
) -> bool {
    for &(df, dr) in dirs {
        let mut f = pf + df;
        let mut r = pr + dr;
        while (0..9).contains(&f) && (0..9).contains(&r) {
            if (f - kf).abs() <= 1 && (r - kr).abs() <= 1 {
                return true;
            }
            if board.piece_at((f * 9 + r) as u8).is_some() {
                break;
            }
            f += df;
            r += dr;
        }
    }
    false
}
