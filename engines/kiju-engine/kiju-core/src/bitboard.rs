//! 100% scratch `u128` Bitboard primitives and compile-time lookup tables for Shogi.
//! Square index convention: `sq = file * 9 + rank`, where `file` is `0..8` (files 1..9)
//! and `rank` is `0..8` (ranks a..i).

use crate::types::{KijuColor, KijuPieceKind};

pub const BOARD_MASK: u128 = (1u128 << 81) - 1;

// Positive ray directions (strictly increasing square index: trailing_zeros finds nearest blocker)
pub const POS_SOUTH: usize = 0; // df =  0, dr = +1 (+1)
pub const POS_WEST: usize = 1;  // df = +1, dr =  0 (+9)
pub const POS_SW: usize = 2;    // df = +1, dr = +1 (+10)
pub const POS_NW: usize = 3;    // df = +1, dr = -1 (+8)

// Negative ray directions (strictly decreasing square index: 127 - leading_zeros finds nearest blocker)
pub const NEG_NORTH: usize = 0; // df =  0, dr = -1 (-1)
pub const NEG_EAST: usize = 1;  // df = -1, dr =  0 (-9)
pub const NEG_NE: usize = 2;    // df = -1, dr = -1 (-10)
pub const NEG_SE: usize = 3;    // df = -1, dr = +1 (-8)

const POS_DIRS: [(i32, i32); 4] = [(0, 1), (1, 0), (1, 1), (1, -1)];
const NEG_DIRS: [(i32, i32); 4] = [(0, -1), (-1, 0), (-1, -1), (-1, 1)];

const fn build_file_masks() -> [u128; 9] {
    let mut masks = [0u128; 9];
    let mut f = 0;
    while f < 9 {
        let mut r = 0;
        let mut m = 0u128;
        while r < 9 {
            m |= 1u128 << (f * 9 + r);
            r += 1;
        }
        masks[f] = m;
        f += 1;
    }
    masks
}

const fn build_rank_masks() -> [u128; 9] {
    let mut masks = [0u128; 9];
    let mut r = 0;
    while r < 9 {
        let mut f = 0;
        let mut m = 0u128;
        while f < 9 {
            m |= 1u128 << (f * 9 + r);
            f += 1;
        }
        masks[r] = m;
        r += 1;
    }
    masks
}

pub const FILE_MASK: [u128; 9] = build_file_masks();
pub const RANK_MASK: [u128; 9] = build_rank_masks();

pub const PROMO_ZONE: [u128; 2] = [
    RANK_MASK[0] | RANK_MASK[1] | RANK_MASK[2],
    RANK_MASK[6] | RANK_MASK[7] | RANK_MASK[8],
];

pub const LAST_RANK: [u128; 2] = [RANK_MASK[0], RANK_MASK[8]];
pub const LAST_TWO_RANKS: [u128; 2] = [RANK_MASK[0] | RANK_MASK[1], RANK_MASK[7] | RANK_MASK[8]];

const fn bit_if_valid(f: i32, r: i32) -> u128 {
    if f >= 0 && f < 9 && r >= 0 && r < 9 {
        1u128 << ((f * 9 + r) as usize)
    } else {
        0
    }
}

const fn build_step_table(offsets: &[(i32, i32)]) -> [[u128; 81]; 2] {
    let mut table = [[0u128; 81]; 2];
    let mut sq = 0;
    while sq < 81 {
        let f = (sq / 9) as i32;
        let r = (sq % 9) as i32;
        let mut b_mask = 0u128;
        let mut w_mask = 0u128;
        let mut i = 0;
        while i < offsets.len() {
            let (df, dr) = offsets[i];
            b_mask |= bit_if_valid(f + df, r + dr);
            w_mask |= bit_if_valid(f - df, r - dr);
            i += 1;
        }
        table[0][sq] = b_mask;
        table[1][sq] = w_mask;
        sq += 1;
    }
    table
}

const fn build_king_table() -> [u128; 81] {
    let mut table = [0u128; 81];
    let mut sq = 0;
    while sq < 81 {
        let f = (sq / 9) as i32;
        let r = (sq % 9) as i32;
        let mut m = 0u128;
        let mut df = -1;
        while df <= 1 {
            let mut dr = -1;
            while dr <= 1 {
                if df != 0 || dr != 0 {
                    m |= bit_if_valid(f + df, r + dr);
                }
                dr += 1;
            }
            df += 1;
        }
        table[sq] = m;
        sq += 1;
    }
    table
}

const fn build_king_ring_dist2() -> [u128; 81] {
    let mut table = [0u128; 81];
    let mut sq = 0;
    while sq < 81 {
        let f = (sq / 9) as i32;
        let r = (sq % 9) as i32;
        let mut m = 0u128;
        let mut df: i32 = -2;
        while df <= 2 {
            let mut dr: i32 = -2;
            while dr <= 2 {
                if df.abs() == 2 || dr.abs() == 2 {
                    m |= bit_if_valid(f + df, r + dr);
                }
                dr += 1;
            }
            df += 1;
        }
        table[sq] = m;
        sq += 1;
    }
    table
}

pub const STEP_PAWN: [[u128; 81]; 2] = build_step_table(&[(0, -1)]);
pub const STEP_KNIGHT: [[u128; 81]; 2] = build_step_table(&[(-1, -2), (1, -2)]);
pub const STEP_SILVER: [[u128; 81]; 2] =
    build_step_table(&[(-1, -1), (0, -1), (1, -1), (-1, 1), (1, 1)]);
pub const STEP_GOLD: [[u128; 81]; 2] =
    build_step_table(&[(-1, -1), (0, -1), (1, -1), (-1, 0), (1, 0), (0, 1)]);
pub const STEP_KING: [u128; 81] = build_king_table();
pub const KING_RING_DIST2: [u128; 81] = build_king_ring_dist2();

const fn build_rays(dirs: [(i32, i32); 4]) -> [[u128; 81]; 4] {
    let mut rays = [[0u128; 81]; 4];
    let mut d = 0;
    while d < 4 {
        let (df, dr) = dirs[d];
        let mut sq = 0;
        while sq < 81 {
            let mut f = (sq / 9) as i32 + df;
            let mut r = (sq % 9) as i32 + dr;
            let mut m = 0u128;
            while f >= 0 && f < 9 && r >= 0 && r < 9 {
                m |= 1u128 << ((f * 9 + r) as usize);
                f += df;
                r += dr;
            }
            rays[d][sq] = m;
            sq += 1;
        }
        d += 1;
    }
    rays
}

pub const RAY_POS: [[u128; 81]; 4] = build_rays(POS_DIRS);
pub const RAY_NEG: [[u128; 81]; 4] = build_rays(NEG_DIRS);

const fn build_between_and_line() -> ([[u128; 81]; 81], [[u128; 81]; 81]) {
    let mut between = [[0u128; 81]; 81];
    let mut line = [[0u128; 81]; 81];
    let mut s1 = 0;
    while s1 < 81 {
        let f1 = (s1 / 9) as i32;
        let r1 = (s1 % 9) as i32;
        let mut s2 = 0;
        while s2 < 81 {
            if s1 != s2 {
                let f2 = (s2 / 9) as i32;
                let r2 = (s2 % 9) as i32;
                let df = f2 - f1;
                let dr = r2 - r1;
                let aligned = df == 0 || dr == 0 || df.abs() == dr.abs();
                if aligned {
                    let step_f = if df > 0 { 1 } else if df < 0 { -1 } else { 0 };
                    let step_r = if dr > 0 { 1 } else if dr < 0 { -1 } else { 0 };

                    // Between (exclusive of s1 and s2)
                    let mut b = 0u128;
                    let mut cf = f1 + step_f;
                    let mut cr = r1 + step_r;
                    while cf != f2 || cr != r2 {
                        b |= 1u128 << ((cf * 9 + cr) as usize);
                        cf += step_f;
                        cr += step_r;
                    }
                    between[s1][s2] = b;

                    // Full line through s1 and s2
                    let mut l = (1u128 << s1) | (1u128 << s2) | b;
                    cf = f1 - step_f;
                    cr = r1 - step_r;
                    while cf >= 0 && cf < 9 && cr >= 0 && cr < 9 {
                        l |= 1u128 << ((cf * 9 + cr) as usize);
                        cf -= step_f;
                        cr -= step_r;
                    }
                    cf = f2 + step_f;
                    cr = r2 + step_r;
                    while cf >= 0 && cf < 9 && cr >= 0 && cr < 9 {
                        l |= 1u128 << ((cf * 9 + cr) as usize);
                        cf += step_f;
                        cr += step_r;
                    }
                    line[s1][s2] = l;
                }
            }
            s2 += 1;
        }
        s1 += 1;
    }
    (between, line)
}

const BETWEEN_AND_LINE: ([[u128; 81]; 81], [[u128; 81]; 81]) = build_between_and_line();
pub const BETWEEN_BB: [[u128; 81]; 81] = BETWEEN_AND_LINE.0;
pub const LINE_BB: [[u128; 81]; 81] = BETWEEN_AND_LINE.1;

#[inline(always)]
pub fn pos_ray_attacks(dir: usize, sq: usize, occ: u128) -> u128 {
    let ray = RAY_POS[dir][sq];
    let blockers = ray & occ;
    if blockers == 0 {
        ray
    } else {
        let first = blockers.trailing_zeros() as usize;
        ray ^ RAY_POS[dir][first]
    }
}

#[inline(always)]
pub fn neg_ray_attacks(dir: usize, sq: usize, occ: u128) -> u128 {
    let ray = RAY_NEG[dir][sq];
    let blockers = ray & occ;
    if blockers == 0 {
        ray
    } else {
        let first = 127 - blockers.leading_zeros() as usize;
        ray ^ RAY_NEG[dir][first]
    }
}

#[inline(always)]
pub fn lance_attacks(color: KijuColor, sq: usize, occ: u128) -> u128 {
    match color {
        KijuColor::Black => neg_ray_attacks(NEG_NORTH, sq, occ),
        KijuColor::White => pos_ray_attacks(POS_SOUTH, sq, occ),
    }
}

#[inline(always)]
pub fn rook_attacks(sq: usize, occ: u128) -> u128 {
    pos_ray_attacks(POS_SOUTH, sq, occ)
        | pos_ray_attacks(POS_WEST, sq, occ)
        | neg_ray_attacks(NEG_NORTH, sq, occ)
        | neg_ray_attacks(NEG_EAST, sq, occ)
}

#[inline(always)]
pub fn bishop_attacks(sq: usize, occ: u128) -> u128 {
    pos_ray_attacks(POS_SW, sq, occ)
        | pos_ray_attacks(POS_NW, sq, occ)
        | neg_ray_attacks(NEG_NE, sq, occ)
        | neg_ray_attacks(NEG_SE, sq, occ)
}

#[inline(always)]
pub fn horse_attacks(sq: usize, occ: u128) -> u128 {
    bishop_attacks(sq, occ) | STEP_KING[sq]
}

#[inline(always)]
pub fn dragon_attacks(sq: usize, occ: u128) -> u128 {
    rook_attacks(sq, occ) | STEP_KING[sq]
}

#[inline(always)]
pub fn piece_attacks(color: KijuColor, kind: KijuPieceKind, sq: usize, occ: u128) -> u128 {
    let c = color.index();
    match kind {
        KijuPieceKind::Pawn => STEP_PAWN[c][sq],
        KijuPieceKind::Lance => lance_attacks(color, sq, occ),
        KijuPieceKind::Knight => STEP_KNIGHT[c][sq],
        KijuPieceKind::Silver => STEP_SILVER[c][sq],
        KijuPieceKind::Gold
        | KijuPieceKind::ProPawn
        | KijuPieceKind::ProLance
        | KijuPieceKind::ProKnight
        | KijuPieceKind::ProSilver => STEP_GOLD[c][sq],
        KijuPieceKind::Bishop => bishop_attacks(sq, occ),
        KijuPieceKind::Rook => rook_attacks(sq, occ),
        KijuPieceKind::King => STEP_KING[sq],
        KijuPieceKind::Horse => horse_attacks(sq, occ),
        KijuPieceKind::Dragon => dragon_attacks(sq, occ),
    }
}
