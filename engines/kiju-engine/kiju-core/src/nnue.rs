//! Clean-license lightweight quantized NNUE evaluator and self-play trainer.
//! Zero third-party weights or restricted kifu; uses perspective-symmetric
//! piece-square, 3x3 king-sector, and hand-count sparse features.

use crate::board::{piece_material_cp, Board};
use crate::search::Searcher;
use crate::time::{GoLimits, TimeManager};
use crate::tt::TranspositionTable;
use crate::types::{KijuColor, KijuMove, KijuPiece, KijuPieceKind};
use crate::profile::{CompiledProfileParams, HumanTimePacing, PlayMode};
use std::sync::Arc;

pub const NNUE_MAGIC: &[u8; 8] = b"KIJUNNUE";
pub const NNUE_VERSION_V1: u32 = 1;
pub const NNUE_VERSION_V2: u32 = 2;
pub const NNUE_VERSION: u32 = 3;
pub const NNUE_HIDDEN_DIM_V1: usize = 32;
pub const NNUE_HIDDEN_DIM_V2: usize = 64;
pub const NNUE_HIDDEN_DIM: usize = 128;
pub const NNUE_HEADS: usize = 4; // 0: base, 1: attack, 2: safety, 3: activity

pub const NNUE_INPUT_DIM_LEGACY: usize = 5268;
/// v3 Feature layout per perspective:
/// - Piece-Square: 2 (rel_color) * 14 (kind) * 81 (rel_sq) = 2,268
/// - Own King 3x3 sector x Role(4) x 81: 9 * 2 * 4 * 81 = 5,832
/// - Enemy King 3x3 sector x Role(3) x 81: 9 * 2 * 3 * 81 = 4,374
/// - Hand counts (rel_color * 7 * 6 thresholds >=1..>=6): 84
/// Total = 12,558
pub const NNUE_INPUT_DIM: usize = 12_558;

const PSQ_OFFSET: usize = 0;
const OWN_KING_OFFSET: usize = 2268;
const ENEMY_KING_OFFSET: usize = 2268 + 5832;
const HAND_OFFSET: usize = 2268 + 5832 + 4374;

const LEGACY_OWN_KING_OFFSET: usize = 2268;
const LEGACY_ENEMY_KING_OFFSET: usize = 2268 + 1458;
const LEGACY_HAND_OFFSET: usize = 2268 + 1458 + 1458;

const QA: i32 = 64;
const QB: i32 = 64;

#[derive(Copy, Clone, Eq, PartialEq, Debug)]
pub enum EvalMode {
    Hybrid,
    Classical,
    Nnue,
}

impl EvalMode {
    pub fn from_str_name(s: &str) -> Option<Self> {
        match s.trim() {
            "Hybrid" => Some(Self::Hybrid),
            "Classical" => Some(Self::Classical),
            "Nnue" => Some(Self::Nnue),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Hybrid => "Hybrid",
            Self::Classical => "Classical",
            Self::Nnue => "Nnue",
        }
    }
}

/// Incremental NNUE accumulator storing hidden-layer activations for both perspectives.
#[repr(C, align(32))]
#[derive(Clone, Copy, Debug)]
pub struct NnueAccumulator {
    pub acc: [[i16; NNUE_HIDDEN_DIM]; 2],
}

impl Default for NnueAccumulator {
    fn default() -> Self {
        Self {
            acc: [[0; NNUE_HIDDEN_DIM]; 2],
        }
    }
}

#[derive(Copy, Clone, Debug, Default, Eq, PartialEq)]
pub struct MultiHeadEval {
    pub base_cp: i32,
    pub attack_cp: i32,
    pub safety_cp: i32,
    pub activity_cp: i32,
}

#[derive(Copy, Clone, Debug, Default, Eq, PartialEq)]
pub struct StyleHeadWeights {
    pub attack_bias_pct: i32,
    pub safety_bias_pct: i32,
    pub activity_bias_pct: i32,
}

impl StyleHeadWeights {
    #[inline]
    pub fn is_neutral(self) -> bool {
        self.attack_bias_pct == 0 && self.safety_bias_pct == 0 && self.activity_bias_pct == 0
    }
}

impl MultiHeadEval {
    #[inline]
    pub fn combine(self, weights: StyleHeadWeights) -> i32 {
        self.base_cp
            + (self.attack_cp * weights.attack_bias_pct) / 100
            + (self.safety_cp * weights.safety_bias_pct) / 100
            + (self.activity_cp * weights.activity_bias_pct) / 100
    }
}

#[derive(Clone)]
pub struct KijuNnue {
    pub b1: [i16; NNUE_HIDDEN_DIM],
    pub w1: Vec<i16>, // NNUE_INPUT_DIM * NNUE_HIDDEN_DIM
    pub b2: [i32; NNUE_HEADS],
    pub w2: [[i16; NNUE_HIDDEN_DIM * 2]; NNUE_HEADS],
}

#[derive(Copy, Clone, Debug)]
pub struct SelfPlayStats {
    pub games: usize,
    pub positions: usize,
    pub final_mse: f32,
}

#[derive(Clone, Debug)]
pub struct DistillSample {
    pub sfen: String,
    pub best_move: String,
    pub eval_shallow: i32,
    pub eval_deep: i32,
    pub surprise: i32,
    pub outcome_black: f32,
}

impl KijuNnue {
    /// Deterministically initializes a clean-license bootstrap network from Shogi priors,
    /// or loads an embedded trained v3 asset when present at compile time.
    pub fn builtin_default() -> Self {
        #[cfg(has_embedded_nnue_v3)]
        {
            const EMBEDDED: &[u8] = include_bytes!(env!("KIJU_RESOLVED_NNUE_PATH"));
            if let Ok(net) = Self::from_bytes(EMBEDDED) {
                return net;
            }
        }

        let mut b1 = [0i16; NNUE_HIDDEN_DIM];
        let mut w1 = vec![0i16; NNUE_INPUT_DIM * NNUE_HIDDEN_DIM];
        let mut w2 = [[0i16; NNUE_HIDDEN_DIM * 2]; NNUE_HEADS];

        // Channel 0: Material & hand balance
        // Channel 1: Advancement / promotion zone pressure
        // Channel 2: Own king safety & castle thickness
        // Channel 3: Enemy king tropism & attack
        // Channels 4..127: Clean orthogonal positional priors
        b1[0] = 32;
        b1[1] = 24;
        b1[2] = 24;
        b1[3] = 24;
        for h in 4..NNUE_HIDDEN_DIM {
            b1[h] = 16;
        }

        // Head 0: base_cp
        w2[0][0] = 128;
        w2[0][1] = 48;
        w2[0][2] = 56;
        w2[0][3] = 64;
        w2[0][NNUE_HIDDEN_DIM] = -128;
        w2[0][NNUE_HIDDEN_DIM + 1] = -48;
        w2[0][NNUE_HIDDEN_DIM + 2] = -56;
        w2[0][NNUE_HIDDEN_DIM + 3] = -64;
        for h in 4..NNUE_HIDDEN_DIM {
            let s = if h % 2 == 0 { 16i16 } else { 12i16 };
            w2[0][h] = s;
            w2[0][NNUE_HIDDEN_DIM + h] = -s;
        }

        // Head 1: attack_cp (zero-centered)
        w2[1][1] = 40;
        w2[1][NNUE_HIDDEN_DIM + 1] = -40;
        w2[1][3] = 96;
        w2[1][NNUE_HIDDEN_DIM + 3] = -96;

        // Head 2: safety_cp (zero-centered)
        w2[2][2] = 96;
        w2[2][NNUE_HIDDEN_DIM + 2] = -96;

        // Head 3: activity_cp (zero-centered)
        w2[3][1] = 48;
        w2[3][NNUE_HIDDEN_DIM + 1] = -48;
        for h in 4..16 {
            let s = if h % 2 == 0 { 20i16 } else { -20i16 };
            w2[3][h] = s;
            w2[3][NNUE_HIDDEN_DIM + h] = -s;
        }

        let kinds = [
            KijuPieceKind::Pawn,
            KijuPieceKind::Lance,
            KijuPieceKind::Knight,
            KijuPieceKind::Silver,
            KijuPieceKind::Gold,
            KijuPieceKind::Bishop,
            KijuPieceKind::Rook,
            KijuPieceKind::King,
            KijuPieceKind::ProPawn,
            KijuPieceKind::ProLance,
            KijuPieceKind::ProKnight,
            KijuPieceKind::ProSilver,
            KijuPieceKind::Horse,
            KijuPieceKind::Dragon,
        ];

        for rel_c in 0..2usize {
            let sign = if rel_c == 0 { 1i32 } else { -1i32 };
            for (k_idx, kind) in kinds.iter().enumerate() {
                let mat_unit = (piece_material_cp(*kind) / 25).clamp(0, 52);
                for sq in 0..81usize {
                    let feat = PSQ_OFFSET + (rel_c * 14 + k_idx) * 81 + sq;
                    let base = feat * NNUE_HIDDEN_DIM;
                    let rank = sq % 9; // 0 = enemy back rank, 8 = own back rank
                    let file = sq / 9;
                    let center = 4 - (file as i32 - 4).abs();

                    w1[base] = (sign * mat_unit) as i16;
                    let adv = if rel_c == 0 {
                        (8 - rank as i32) * 2
                    } else {
                        -(rank as i32 * 2)
                    };
                    w1[base + 1] = (adv + sign * center * 2) as i16;

                    // Subtle deterministic spread across remaining channels
                    let h_idx = 4 + ((k_idx * 7 + sq) % (NNUE_HIDDEN_DIM - 4));
                    w1[base + h_idx] = (sign * (4 + center)) as i16;
                }
            }
        }

        // King-sector priors
        for sector in 0..9usize {
            let sf = (sector / 3) as i32;
            let sr = (sector % 3) as i32;
            for rel_c in 0..2usize {
                let sign = if rel_c == 0 { 1i32 } else { -1i32 };
                for sq in 0..81usize {
                    let pf = (sq / 9) as i32 / 3;
                    let pr = (sq % 9) as i32 / 3;
                    let dist = (sf - pf).abs() + (sr - pr).abs();
                    if dist <= 1 {
                        for role in 0..4usize {
                            let val = match role {
                                2 => 16 - dist * 4,
                                1 => 13 - dist * 4,
                                _ => 8 - dist * 3,
                            };
                            let own_feat = OWN_KING_OFFSET + ((sector * 2 + rel_c) * 4 + role) * 81 + sq;
                            w1[own_feat * NNUE_HIDDEN_DIM + 2] = (sign * val) as i16;
                        }
                        for role in 0..3usize {
                            let val = match role {
                                2 => 16 - dist * 4,
                                1 => 14 - dist * 4,
                                _ => 9 - dist * 3,
                            };
                            let enemy_feat = ENEMY_KING_OFFSET + ((sector * 2 + rel_c) * 3 + role) * 81 + sq;
                            w1[enemy_feat * NNUE_HIDDEN_DIM + 3] = (sign * val) as i16;
                        }
                    }
                }
            }
        }

        // Hand piece priors
        for rel_c in 0..2usize {
            let sign = if rel_c == 0 { 1i32 } else { -1i32 };
            for (hi, kind) in KijuPieceKind::HAND_KINDS.iter().enumerate() {
                let unit = (piece_material_cp(*kind) / 24).clamp(2, 42);
                for th in 0..6usize {
                    let feat = HAND_OFFSET + (rel_c * 7 + hi) * 6 + th;
                    let diminishing = if th == 0 { unit } else { unit * 4 / 5 };
                    w1[feat * NNUE_HIDDEN_DIM] = (sign * diminishing) as i16;
                }
            }
        }

        Self {
            b1,
            w1,
            b2: [0; NNUE_HEADS],
            w2,
        }
    }

    /// Evaluates `board` from `board.side_to_move()`'s perspective in centipawns (Head 0).
    pub fn evaluate(&self, board: &Board) -> i32 {
        let mut acc = NnueAccumulator::default();
        self.refresh_accumulator(board, &mut acc);
        self.evaluate_accumulator(&acc, board.side_to_move())
    }

    /// Evaluates all 4 heads for `board` using SIMD where available.
    pub fn evaluate_multihead(&self, board: &Board) -> MultiHeadEval {
        let mut acc = NnueAccumulator::default();
        self.refresh_accumulator(board, &mut acc);
        self.evaluate_accumulator_multihead(&acc, board.side_to_move())
    }

    /// Evaluates all 4 heads for `board` using pure scalar arithmetic (for SIMD parity tests).
    pub fn evaluate_multihead_scalar(&self, board: &Board) -> MultiHeadEval {
        let mut acc = NnueAccumulator::default();
        self.refresh_accumulator(board, &mut acc);
        let own_idx = board.side_to_move().index();
        let opp_idx = board.side_to_move().flip().index();
        let acc_own = &acc.acc[own_idx];
        let acc_opp = &acc.acc[opp_idx];
        MultiHeadEval {
            base_cp: self.eval_head_scalar(acc_own, acc_opp, 0),
            attack_cp: self.eval_head_scalar(acc_own, acc_opp, 1),
            safety_cp: self.eval_head_scalar(acc_own, acc_opp, 2),
            activity_cp: self.eval_head_scalar(acc_own, acc_opp, 3),
        }
    }

    /// Evaluates `board` with `StyleHeadWeights` applied.
    pub fn evaluate_styled(&self, board: &Board, weights: StyleHeadWeights) -> i32 {
        let mut acc = NnueAccumulator::default();
        self.refresh_accumulator(board, &mut acc);
        self.evaluate_accumulator_styled(&acc, board.side_to_move(), weights)
    }

    fn accumulate_perspective(&self, board: &Board, persp: KijuColor, acc: &mut [i16; NNUE_HIDDEN_DIM]) {
        let own_king_sector = board
            .king_square(persp)
            .map(|sq| king_sector(orient_sq(sq, persp)))
            .unwrap_or(4);
        let enemy_king_sector = board
            .king_square(persp.flip())
            .map(|sq| king_sector(orient_sq(sq, persp)))
            .unwrap_or(4);

        let mut occ = board.occupied_bb();
        while occ != 0 {
            let sq = occ.trailing_zeros() as u8;
            occ &= occ - 1;
            let Some(piece) = board.piece_at(sq) else {
                continue;
            };
            let rel_c = if piece.color == persp { 0usize } else { 1usize };
            let rel_sq = orient_sq(sq, persp) as usize;
            for f in board_piece_features(own_king_sector, enemy_king_sector, rel_c, piece.kind, rel_sq) {
                self.add_feature(f, acc);
            }
        }

        for (rel_c, color) in [persp, persp.flip()].iter().enumerate() {
            for (hi, kind) in KijuPieceKind::HAND_KINDS.iter().enumerate() {
                let cnt = (board.hand_count(*color, *kind) as usize).min(6);
                for th in 0..cnt {
                    let f = HAND_OFFSET + (rel_c * 7 + hi) * 6 + th;
                    self.add_feature(f, acc);
                }
            }
        }
    }

    #[inline]
    fn add_feature(&self, feat_idx: usize, acc: &mut [i16; NNUE_HIDDEN_DIM]) {
        let base = feat_idx * NNUE_HIDDEN_DIM;
        let slice = &self.w1[base..base + NNUE_HIDDEN_DIM];
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        unsafe {
            use core::arch::wasm32::*;
            let mut i = 0usize;
            while i + 8 <= NNUE_HIDDEN_DIM {
                let a = v128_load(acc.as_ptr().add(i) as *const v128);
                let b = v128_load(slice.as_ptr().add(i) as *const v128);
                v128_store(acc.as_mut_ptr().add(i) as *mut v128, i16x8_add_sat(a, b));
                i += 8;
            }
            return;
        }
        #[cfg(target_arch = "x86_64")]
        unsafe {
            use std::arch::x86_64::*;
            let mut i = 0usize;
            while i + 8 <= NNUE_HIDDEN_DIM {
                let a = _mm_loadu_si128(acc.as_ptr().add(i) as *const __m128i);
                let b = _mm_loadu_si128(slice.as_ptr().add(i) as *const __m128i);
                _mm_storeu_si128(acc.as_mut_ptr().add(i) as *mut __m128i, _mm_adds_epi16(a, b));
                i += 8;
            }
            return;
        }
        #[allow(unreachable_code)]
        for i in 0..NNUE_HIDDEN_DIM {
            acc[i] = acc[i].saturating_add(slice[i]);
        }
    }

    #[inline]
    fn sub_feature(&self, feat_idx: usize, acc: &mut [i16; NNUE_HIDDEN_DIM]) {
        let base = feat_idx * NNUE_HIDDEN_DIM;
        let slice = &self.w1[base..base + NNUE_HIDDEN_DIM];
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        unsafe {
            use core::arch::wasm32::*;
            let mut i = 0usize;
            while i + 8 <= NNUE_HIDDEN_DIM {
                let a = v128_load(acc.as_ptr().add(i) as *const v128);
                let b = v128_load(slice.as_ptr().add(i) as *const v128);
                v128_store(acc.as_mut_ptr().add(i) as *mut v128, i16x8_sub_sat(a, b));
                i += 8;
            }
            return;
        }
        #[cfg(target_arch = "x86_64")]
        unsafe {
            use std::arch::x86_64::*;
            let mut i = 0usize;
            while i + 8 <= NNUE_HIDDEN_DIM {
                let a = _mm_loadu_si128(acc.as_ptr().add(i) as *const __m128i);
                let b = _mm_loadu_si128(slice.as_ptr().add(i) as *const __m128i);
                _mm_storeu_si128(acc.as_mut_ptr().add(i) as *mut __m128i, _mm_subs_epi16(a, b));
                i += 8;
            }
            return;
        }
        #[allow(unreachable_code)]
        for i in 0..NNUE_HIDDEN_DIM {
            acc[i] = acc[i].saturating_sub(slice[i]);
        }
    }

    /// Refreshes both perspectives of an accumulator from scratch.
    pub fn refresh_accumulator(&self, board: &Board, out: &mut NnueAccumulator) {
        out.acc[0] = self.b1;
        out.acc[1] = self.b1;
        self.accumulate_perspective(board, KijuColor::Black, &mut out.acc[0]);
        self.accumulate_perspective(board, KijuColor::White, &mut out.acc[1]);
    }

    /// Evaluates Head 0 (`base_cp`) of a pre-computed accumulator from `stm`'s perspective.
    #[inline]
    pub fn evaluate_accumulator(&self, acc: &NnueAccumulator, stm: KijuColor) -> i32 {
        let own_idx = stm.index();
        let opp_idx = stm.flip().index();
        self.eval_head(&acc.acc[own_idx], &acc.acc[opp_idx], 0)
    }

    /// Evaluates all 4 heads of a pre-computed accumulator from `stm`'s perspective.
    #[inline]
    pub fn evaluate_accumulator_multihead(
        &self,
        acc: &NnueAccumulator,
        stm: KijuColor,
    ) -> MultiHeadEval {
        let own_idx = stm.index();
        let opp_idx = stm.flip().index();
        let acc_own = &acc.acc[own_idx];
        let acc_opp = &acc.acc[opp_idx];
        MultiHeadEval {
            base_cp: self.eval_head(acc_own, acc_opp, 0),
            attack_cp: self.eval_head(acc_own, acc_opp, 1),
            safety_cp: self.eval_head(acc_own, acc_opp, 2),
            activity_cp: self.eval_head(acc_own, acc_opp, 3),
        }
    }

    /// Evaluates a pre-computed accumulator with `StyleHeadWeights` (fast path when neutral).
    #[inline]
    pub fn evaluate_accumulator_styled(
        &self,
        acc: &NnueAccumulator,
        stm: KijuColor,
        weights: StyleHeadWeights,
    ) -> i32 {
        if weights.is_neutral() {
            return self.evaluate_accumulator(acc, stm);
        }
        let own_idx = stm.index();
        let opp_idx = stm.flip().index();
        let acc_own = &acc.acc[own_idx];
        let acc_opp = &acc.acc[opp_idx];
        let base_cp = self.eval_head(acc_own, acc_opp, 0);
        let attack_cp = if weights.attack_bias_pct != 0 {
            self.eval_head(acc_own, acc_opp, 1)
        } else {
            0
        };
        let safety_cp = if weights.safety_bias_pct != 0 {
            self.eval_head(acc_own, acc_opp, 2)
        } else {
            0
        };
        let activity_cp = if weights.activity_bias_pct != 0 {
            self.eval_head(acc_own, acc_opp, 3)
        } else {
            0
        };
        MultiHeadEval {
            base_cp,
            attack_cp,
            safety_cp,
            activity_cp,
        }
        .combine(weights)
    }

    #[inline]
    fn eval_head(
        &self,
        acc_own: &[i16; NNUE_HIDDEN_DIM],
        acc_opp: &[i16; NNUE_HIDDEN_DIM],
        head: usize,
    ) -> i32 {
        let w_own = &self.w2[head][..NNUE_HIDDEN_DIM];
        let w_opp = &self.w2[head][NNUE_HIDDEN_DIM..];
        let sum = self.b2[head]
            + dot_clipped_i16(acc_own, w_own)
            + dot_clipped_i16(acc_opp, w_opp);
        (sum * 16) / (QA * QB)
    }

    #[inline]
    fn eval_head_scalar(
        &self,
        acc_own: &[i16; NNUE_HIDDEN_DIM],
        acc_opp: &[i16; NNUE_HIDDEN_DIM],
        head: usize,
    ) -> i32 {
        let w_own = &self.w2[head][..NNUE_HIDDEN_DIM];
        let w_opp = &self.w2[head][NNUE_HIDDEN_DIM..];
        let sum = self.b2[head]
            + dot_clipped_scalar(acc_own, w_own)
            + dot_clipped_scalar(acc_opp, w_opp);
        (sum * 16) / (QA * QB)
    }

    /// Incrementally updates `next` from `prev` after `mv` was played on `board_after`.
    pub fn update_accumulator_for_move(
        &self,
        prev: &NnueAccumulator,
        next: &mut NnueAccumulator,
        board_after: &Board,
        mv: KijuMove,
        captured: Option<KijuPiece>,
    ) {
        let Some(moved_after) = board_after.piece_at(mv.to_sq()) else {
            self.refresh_accumulator(board_after, next);
            return;
        };
        if moved_after.kind == KijuPieceKind::King
            || captured.map(|c| c.kind == KijuPieceKind::King).unwrap_or(false)
        {
            self.refresh_accumulator(board_after, next);
            return;
        }

        *next = *prev;
        let mover = moved_after.color;

        for persp in [KijuColor::Black, KijuColor::White] {
            let p_idx = persp.index();
            let own_king_sector = board_after
                .king_square(persp)
                .map(|sq| king_sector(orient_sq(sq, persp)))
                .unwrap_or(4);
            let enemy_king_sector = board_after
                .king_square(persp.flip())
                .map(|sq| king_sector(orient_sq(sq, persp)))
                .unwrap_or(4);

            let rel_mover = if mover == persp { 0usize } else { 1usize };

            if mv.is_drop() {
                // Hand count decreased by 1
                let new_cnt = board_after.hand_count(mover, moved_after.kind) as usize;
                if new_cnt < 6 {
                    if let Some(hi) = KijuPieceKind::HAND_KINDS.iter().position(|&k| k == moved_after.kind) {
                        let f = HAND_OFFSET + (rel_mover * 7 + hi) * 6 + new_cnt;
                        self.sub_feature(f, &mut next.acc[p_idx]);
                    }
                }
            } else {
                // Remove piece at `from`
                let kind_before = if mv.is_promote() {
                    moved_after.kind.unpromote()
                } else {
                    moved_after.kind
                };
                let rel_from = orient_sq(mv.from_sq(), persp) as usize;
                for f in board_piece_features(
                    own_king_sector,
                    enemy_king_sector,
                    rel_mover,
                    kind_before,
                    rel_from,
                ) {
                    self.sub_feature(f, &mut next.acc[p_idx]);
                }

                // Remove captured piece at `to` and add to hand
                if let Some(cap) = captured {
                    let rel_cap = if cap.color == persp { 0usize } else { 1usize };
                    let rel_to = orient_sq(mv.to_sq(), persp) as usize;
                    for f in board_piece_features(
                        own_king_sector,
                        enemy_king_sector,
                        rel_cap,
                        cap.kind,
                        rel_to,
                    ) {
                        self.sub_feature(f, &mut next.acc[p_idx]);
                    }

                    let hand_kind = cap.kind.unpromote();
                    let new_cnt = board_after.hand_count(mover, hand_kind) as usize;
                    if new_cnt > 0 && new_cnt <= 6 {
                        if let Some(hi) = KijuPieceKind::HAND_KINDS.iter().position(|&k| k == hand_kind) {
                            let f = HAND_OFFSET + (rel_mover * 7 + hi) * 6 + (new_cnt - 1);
                            self.add_feature(f, &mut next.acc[p_idx]);
                        }
                    }
                }
            }

            // Add moved piece at `to`
            let rel_to = orient_sq(mv.to_sq(), persp) as usize;
            for f in board_piece_features(
                own_king_sector,
                enemy_king_sector,
                rel_mover,
                moved_after.kind,
                rel_to,
            ) {
                self.add_feature(f, &mut next.acc[p_idx]);
            }
        }
    }

    /// Applies gentle post-game online SGD fine-tuning from a replayed game.
    /// Returns the number of positions learned.
    pub fn train_on_game(
        &mut self,
        start_sfen: &str,
        usi_moves: &[&str],
        outcome_black: f32,
        lr: f32,
    ) -> usize {
        let mut board = if start_sfen.trim().is_empty() || start_sfen.trim() == "startpos" {
            Board::startpos()
        } else {
            match Board::from_sfen(start_sfen) {
                Ok(b) => b,
                Err(_) => return 0,
            }
        };

        let lr = lr.clamp(0.0001, 0.05);
        let mut learned = 0usize;

        for (ply, mv_str) in usi_moves.iter().enumerate() {
            let Some(mv) = board.parse_usi_move(mv_str.trim()) else {
                break;
            };
            if !board.make_move(mv) {
                break;
            }
            if ply < 5 {
                continue;
            }

            let stm = board.side_to_move();
            let eval_cp = self.evaluate(&board) as f32;
            let p = 1.0f32 / (1.0f32 + (-eval_cp / 400.0f32).exp());
            let target = if stm == KijuColor::Black {
                outcome_black.clamp(0.0, 1.0)
            } else {
                1.0 - outcome_black.clamp(0.0, 1.0)
            };
            let grad = (target - p).clamp(-0.5, 0.5);

            // Update output bias gently
            let db2 = (grad * lr * 64.0).round() as i32;
            self.b2[0] = (self.b2[0] + db2).clamp(-100_000, 100_000);

            // Update output weights & active first-layer weights for both perspectives
            let mut acc_own = self.b1;
            let mut acc_opp = self.b1;
            self.accumulate_perspective(&board, stm, &mut acc_own);
            self.accumulate_perspective(&board, stm.flip(), &mut acc_opp);

            for i in 0..NNUE_HIDDEN_DIM {
                let a_own = (acc_own[i] as i32).clamp(0, 127) as f32;
                let a_opp = (acc_opp[i] as i32).clamp(0, 127) as f32;
                if a_own > 0.0 {
                    let dw = (grad * lr * (a_own / 127.0) * 12.0).round() as i32;
                    self.w2[0][i] = (self.w2[0][i] as i32 + dw).clamp(-2000, 2000) as i16;
                }
                if a_opp > 0.0 {
                    let dw = (grad * lr * (a_opp / 127.0) * 12.0).round() as i32;
                    self.w2[0][NNUE_HIDDEN_DIM + i] =
                        (self.w2[0][NNUE_HIDDEN_DIM + i] as i32 + dw).clamp(-2000, 2000) as i16;
                }
            }

            learned += 1;
        }

        learned
    }

    /// Serializes weights into `.kiju-nnue` v3 compact i8-quantized format (~1.61 MB) with FNV-1a checksum.
    pub fn to_bytes(&self) -> Vec<u8> {
        let max_abs = self
            .w1
            .iter()
            .map(|&v| (v as i32).abs())
            .max()
            .unwrap_or(1);
        let w1_scale: u16 = if max_abs <= 127 {
            1
        } else {
            ((max_abs + 126) / 127).clamp(1, u16::MAX as i32) as u16
        };
        let scale_i32 = w1_scale as i32;

        let total_len =
            28 + NNUE_HIDDEN_DIM * 2 + NNUE_INPUT_DIM * NNUE_HIDDEN_DIM + NNUE_HEADS * 4 + NNUE_HEADS * NNUE_HIDDEN_DIM * 4 + 8;
        let mut buf = Vec::with_capacity(total_len);
        buf.extend_from_slice(NNUE_MAGIC);
        buf.extend_from_slice(&NNUE_VERSION.to_le_bytes());
        buf.extend_from_slice(&(NNUE_INPUT_DIM as u32).to_le_bytes());
        buf.extend_from_slice(&(NNUE_HIDDEN_DIM as u32).to_le_bytes());
        buf.extend_from_slice(&(NNUE_HEADS as u32).to_le_bytes());
        buf.extend_from_slice(&w1_scale.to_le_bytes());
        buf.extend_from_slice(&0u16.to_le_bytes());
        for &v in &self.b1 {
            buf.extend_from_slice(&v.to_le_bytes());
        }
        for &v in &self.w1 {
            let q = if scale_i32 == 1 {
                (v as i32).clamp(-127, 127)
            } else {
                let half = if v >= 0 { scale_i32 / 2 } else { -(scale_i32 / 2) };
                ((v as i32 + half) / scale_i32).clamp(-127, 127)
            };
            buf.push((q as i8) as u8);
        }
        for &b in &self.b2 {
            buf.extend_from_slice(&b.to_le_bytes());
        }
        for head in 0..NNUE_HEADS {
            for &v in &self.w2[head] {
                buf.extend_from_slice(&v.to_le_bytes());
            }
        }
        let checksum = fnv1a_64(&buf);
        buf.extend_from_slice(&checksum.to_le_bytes());
        buf
    }

    /// Deserializes `.kiju-nnue` binary bytes (v1 32-dim, v2 64-dim, or v3 4-head 128-dim) and verifies checksum.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, String> {
        if bytes.len() < 28 {
            return Err("Invalid .kiju-nnue size: too short".to_string());
        }
        if &bytes[0..8] != NNUE_MAGIC {
            return Err("Invalid .kiju-nnue magic header".to_string());
        }
        let version = u32::from_le_bytes(bytes[8..12].try_into().unwrap());
        let in_dim = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
        let hid_dim = u32::from_le_bytes(bytes[16..20].try_into().unwrap()) as usize;

        if version == NNUE_VERSION {
            if in_dim != NNUE_INPUT_DIM || hid_dim != NNUE_HIDDEN_DIM {
                return Err("Unsupported .kiju-nnue v3 dimensions".to_string());
            }
            let heads = u32::from_le_bytes(bytes[20..24].try_into().unwrap()) as usize;
            let w1_scale = u16::from_le_bytes(bytes[24..26].try_into().unwrap()) as i16;
            if heads != NNUE_HEADS || w1_scale < 1 {
                return Err("Unsupported .kiju-nnue v3 head count or scale".to_string());
            }
            let expected_len =
                28 + hid_dim * 2 + in_dim * hid_dim + heads * 4 + heads * hid_dim * 4 + 8;
            if bytes.len() != expected_len {
                return Err(format!(
                    "Invalid .kiju-nnue v3 size: expected {} bytes, got {}",
                    expected_len,
                    bytes.len()
                ));
            }
            let payload_end = bytes.len() - 8;
            let stored_chk = u64::from_le_bytes(bytes[payload_end..].try_into().unwrap());
            if fnv1a_64(&bytes[..payload_end]) != stored_chk {
                return Err("Corrupted .kiju-nnue checksum".to_string());
            }

            let mut cursor = 28usize;
            let mut b1 = [0i16; NNUE_HIDDEN_DIM];
            for v in &mut b1 {
                *v = i16::from_le_bytes(bytes[cursor..cursor + 2].try_into().unwrap());
                cursor += 2;
            }
            let mut w1 = vec![0i16; NNUE_INPUT_DIM * NNUE_HIDDEN_DIM];
            for dst in &mut w1 {
                *dst = (bytes[cursor] as i8 as i16).saturating_mul(w1_scale);
                cursor += 1;
            }
            let mut b2 = [0i32; NNUE_HEADS];
            for v in &mut b2 {
                *v = i32::from_le_bytes(bytes[cursor..cursor + 4].try_into().unwrap());
                cursor += 4;
            }
            let mut w2 = [[0i16; NNUE_HIDDEN_DIM * 2]; NNUE_HEADS];
            for head in 0..NNUE_HEADS {
                for v in &mut w2[head] {
                    *v = i16::from_le_bytes(bytes[cursor..cursor + 2].try_into().unwrap());
                    cursor += 2;
                }
            }
            return Ok(Self { b1, w1, b2, w2 });
        }

        let is_v1 = version == NNUE_VERSION_V1 && hid_dim == NNUE_HIDDEN_DIM_V1;
        let is_v2 = version == NNUE_VERSION_V2 && hid_dim == NNUE_HIDDEN_DIM_V2;
        if (!is_v1 && !is_v2) || in_dim != NNUE_INPUT_DIM_LEGACY {
            return Err("Unsupported .kiju-nnue version or dimensions".to_string());
        }
        let expected_len =
            20 + hid_dim * 2 + NNUE_INPUT_DIM_LEGACY * hid_dim * 2 + 4 + hid_dim * 4 + 8;
        if bytes.len() != expected_len {
            return Err(format!(
                "Invalid .kiju-nnue size: expected {} bytes, got {}",
                expected_len,
                bytes.len()
            ));
        }

        let payload_end = bytes.len() - 8;
        let stored_chk = u64::from_le_bytes(bytes[payload_end..].try_into().unwrap());
        if fnv1a_64(&bytes[..payload_end]) != stored_chk {
            return Err("Corrupted .kiju-nnue checksum".to_string());
        }

        let mut cursor = 20usize;
        let mut b1 = [0i16; NNUE_HIDDEN_DIM];
        for v in b1.iter_mut().take(hid_dim) {
            *v = i16::from_le_bytes(bytes[cursor..cursor + 2].try_into().unwrap());
            cursor += 2;
        }
        let mut w1 = vec![0i16; NNUE_INPUT_DIM * NNUE_HIDDEN_DIM];
        let mut row_buf = [0i16; NNUE_HIDDEN_DIM];
        for f_leg in 0..NNUE_INPUT_DIM_LEGACY {
            for h in 0..hid_dim {
                row_buf[h] = i16::from_le_bytes(bytes[cursor..cursor + 2].try_into().unwrap());
                cursor += 2;
            }
            if f_leg < LEGACY_OWN_KING_OFFSET {
                let dst = f_leg * NNUE_HIDDEN_DIM;
                w1[dst..dst + hid_dim].copy_from_slice(&row_buf[..hid_dim]);
            } else if f_leg < LEGACY_ENEMY_KING_OFFSET {
                let rem = f_leg - LEGACY_OWN_KING_OFFSET;
                let sec_rel = rem / 81;
                let sq = rem % 81;
                for role in 0..4usize {
                    let f_v3 = OWN_KING_OFFSET + (sec_rel * 4 + role) * 81 + sq;
                    let dst = f_v3 * NNUE_HIDDEN_DIM;
                    w1[dst..dst + hid_dim].copy_from_slice(&row_buf[..hid_dim]);
                }
            } else if f_leg < LEGACY_HAND_OFFSET {
                let rem = f_leg - LEGACY_ENEMY_KING_OFFSET;
                let sec_rel = rem / 81;
                let sq = rem % 81;
                for role in 0..3usize {
                    let f_v3 = ENEMY_KING_OFFSET + (sec_rel * 3 + role) * 81 + sq;
                    let dst = f_v3 * NNUE_HIDDEN_DIM;
                    w1[dst..dst + hid_dim].copy_from_slice(&row_buf[..hid_dim]);
                }
            } else {
                let f_v3 = HAND_OFFSET + (f_leg - LEGACY_HAND_OFFSET);
                let dst = f_v3 * NNUE_HIDDEN_DIM;
                w1[dst..dst + hid_dim].copy_from_slice(&row_buf[..hid_dim]);
            }
        }
        let legacy_b2 = i32::from_le_bytes(bytes[cursor..cursor + 4].try_into().unwrap());
        cursor += 4;
        let mut b2 = [0i32; NNUE_HEADS];
        b2[0] = legacy_b2;
        let mut w2 = [[0i16; NNUE_HIDDEN_DIM * 2]; NNUE_HEADS];
        for h in 0..hid_dim {
            w2[0][h] = i16::from_le_bytes(bytes[cursor..cursor + 2].try_into().unwrap());
            cursor += 2;
        }
        for h in 0..hid_dim {
            w2[0][NNUE_HIDDEN_DIM + h] =
                i16::from_le_bytes(bytes[cursor..cursor + 2].try_into().unwrap());
            cursor += 2;
        }

        Ok(Self { b1, w1, b2, w2 })
    }

    /// Clean-license self-play TD-Leaf trainer: plays `games` self-play games
    /// with randomized 4-ply openings and updates quantized weights via SGD.
    pub fn train_selfplay(
        &mut self,
        games: usize,
        search_depth: u8,
        lr_scale: f32,
        seed: u64,
    ) -> SelfPlayStats {
        let mut f_b1 = [0.0f32; NNUE_HIDDEN_DIM];
        let mut f_w1: Vec<f32> = self.w1.iter().map(|&v| v as f32).collect();
        let mut f_b2 = self.b2[0] as f32;
        let mut f_w2 = [0.0f32; NNUE_HIDDEN_DIM * 2];
        for i in 0..NNUE_HIDDEN_DIM {
            f_b1[i] = self.b1[i] as f32;
        }
        for i in 0..(NNUE_HIDDEN_DIM * 2) {
            f_w2[i] = self.w2[0][i] as f32;
        }

        let mut total_positions = 0usize;
        let mut total_sq_err = 0.0f32;
        let mut rng = seed.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let nnue_arc = Arc::new(self.clone());

        let params = CompiledProfileParams {
            play_mode: PlayMode::Normal,
            human_time_pacing: HumanTimePacing::Off,
            ..CompiledProfileParams::default()
        };

        for g in 0..games {
            let mut board = Board::startpos();
            let mut tt = TranspositionTable::new(4);
            let mut game_samples: Vec<(Vec<usize>, Vec<usize>, KijuColor, i32)> = Vec::new();
            let mut outcome_black = 0.5f32;

            for ply in 0..160usize {
                let mut legal = Vec::with_capacity(96);
                board.generate_legal_moves(&mut legal);
                if legal.is_empty() {
                    outcome_black = if board.side_to_move() == KijuColor::Black { 0.0 } else { 1.0 };
                    break;
                }

                let chosen_mv: KijuMove;
                if ply < 4 {
                    rng = splitmix(rng ^ (g as u64) ^ (ply as u64));
                    chosen_mv = legal[(rng as usize) % legal.len()];
                } else {
                    let limits = GoLimits {
                        depth: Some(search_depth.max(1)),
                        ..GoLimits::default()
                    };
                    let time_mgr = TimeManager::new(
                        &limits,
                        board.side_to_move(),
                        0,
                        0,
                        false,
                        100,
                        search_depth.max(1),
                        0,
                        None,
                        ply,
                        PlayMode::Normal,
                        HumanTimePacing::Off,
                        false,
                        rng,
                    );
                    let mut searcher = Searcher::new(
                        &mut board,
                        time_mgr,
                        -3000,
                        params.clone(),
                        0,
                        rng,
                        1,
                        nnue_arc.clone(),
                        EvalMode::Hybrid,
                    );
                    while !searcher.step(&mut board, &mut tt, 50_000, 10) {}
                    chosen_mv = searcher.best_move_result();
                    let search_score = searcher.best_score_result();
                    if chosen_mv.is_none() {
                        outcome_black = if board.side_to_move() == KijuColor::Black { 0.0 } else { 1.0 };
                        break;
                    }
                    let (own_f, opp_f) = extract_feature_lists(&board);
                    game_samples.push((own_f, opp_f, board.side_to_move(), search_score));
                }

                if !board.make_move(chosen_mv) {
                    break;
                }
            }

            let lr = 0.015f32 * lr_scale;
            for (own_f, opp_f, stm, search_cp) in game_samples {
                let target_outcome = if stm == KijuColor::Black {
                    outcome_black
                } else {
                    1.0 - outcome_black
                };
                let target_search = sigmoid(search_cp as f32 / 600.0);
                let target = 0.7 * target_search + 0.3 * target_outcome;

                let mut acc_own = f_b1;
                let mut acc_opp = f_b1;
                for &f in &own_f {
                    let base = f * NNUE_HIDDEN_DIM;
                    for i in 0..NNUE_HIDDEN_DIM {
                        acc_own[i] += f_w1[base + i];
                    }
                }
                for &f in &opp_f {
                    let base = f * NNUE_HIDDEN_DIM;
                    for i in 0..NNUE_HIDDEN_DIM {
                        acc_opp[i] += f_w1[base + i];
                    }
                }

                let mut sum = f_b2;
                for i in 0..NNUE_HIDDEN_DIM {
                    sum += acc_own[i].clamp(0.0, 127.0) * f_w2[i];
                    sum += acc_opp[i].clamp(0.0, 127.0) * f_w2[NNUE_HIDDEN_DIM + i];
                }
                let pred_cp = (sum * 16.0) / ((QA * QB) as f32);
                let pred = sigmoid(pred_cp / 600.0);
                let err = pred - target;
                total_sq_err += err * err;
                total_positions += 1;

                let d_sum = err * pred * (1.0 - pred) * 0.25;
                f_b2 -= lr * d_sum;
                for i in 0..NNUE_HIDDEN_DIM {
                    let a_own = acc_own[i].clamp(0.0, 127.0);
                    let a_opp = acc_opp[i].clamp(0.0, 127.0);
                    let g_own = if acc_own[i] > 0.0 && acc_own[i] < 127.0 {
                        d_sum * f_w2[i]
                    } else {
                        0.0
                    };
                    let g_opp = if acc_opp[i] > 0.0 && acc_opp[i] < 127.0 {
                        d_sum * f_w2[NNUE_HIDDEN_DIM + i]
                    } else {
                        0.0
                    };
                    f_w2[i] -= lr * d_sum * a_own;
                    f_w2[NNUE_HIDDEN_DIM + i] -= lr * d_sum * a_opp;
                    f_b1[i] -= lr * (g_own + g_opp);
                    for &f in &own_f {
                        f_w1[f * NNUE_HIDDEN_DIM + i] -= lr * g_own;
                    }
                    for &f in &opp_f {
                        f_w1[f * NNUE_HIDDEN_DIM + i] -= lr * g_opp;
                    }
                }
            }
        }

        for i in 0..NNUE_HIDDEN_DIM {
            self.b1[i] = f_b1[i].round().clamp(-32000.0, 32000.0) as i16;
        }
        for (dst, &src) in self.w1.iter_mut().zip(f_w1.iter()) {
            *dst = src.round().clamp(-127.0, 127.0) as i16;
        }
        self.b2[0] = f_b2.round() as i32;
        for i in 0..(NNUE_HIDDEN_DIM * 2) {
            self.w2[0][i] = f_w2[i].round().clamp(-32000.0, 32000.0) as i16;
        }

        SelfPlayStats {
            games,
            positions: total_positions,
            final_mse: if total_positions > 0 {
                total_sq_err / (total_positions as f32)
            } else {
                0.0
            },
        }
    }

    /// Batch-trains on a TSV of games (`<start_sfen>\t<outcome_black>\t<move1[@eval_cp] ...>`).
    /// Applies endgame weighting (`endgame_boost` in the last 28 plies) and optional eval targets.
    pub fn train_on_kifu_batch(
        &mut self,
        batch_tsv: &str,
        base_lr: f32,
        endgame_boost: f32,
        reset_to_default: bool,
    ) -> SelfPlayStats {
        if reset_to_default {
            *self = Self::builtin_default();
        }

        let mut f_b1 = [0.0f32; NNUE_HIDDEN_DIM];
        for i in 0..NNUE_HIDDEN_DIM {
            f_b1[i] = self.b1[i] as f32;
        }
        let mut f_w1: Vec<f32> = self.w1.iter().map(|&v| v as f32).collect();
        let mut f_b2 = self.b2[0] as f32;
        let mut f_w2 = [0.0f32; NNUE_HIDDEN_DIM * 2];
        for i in 0..(NNUE_HIDDEN_DIM * 2) {
            f_w2[i] = self.w2[0][i] as f32;
        }

        let base_lr = base_lr.clamp(0.0005, 0.05);
        let boost = endgame_boost.max(1.0);
        let mut games_learned = 0usize;
        let mut total_positions = 0usize;
        let mut total_sq_err = 0.0f32;

        for raw_line in batch_tsv.lines() {
            let line = raw_line.trim();
            if line.is_empty() {
                continue;
            }
            let mut cols = line.splitn(3, '\t');
            let start_sfen = cols.next().unwrap_or("").trim();
            let outcome_str = cols.next().unwrap_or("0.5").trim();
            let moves_col = cols.next().unwrap_or("").trim();
            if moves_col.is_empty() {
                continue;
            }

            let mut board = if start_sfen.is_empty() || start_sfen == "startpos" {
                Board::startpos()
            } else {
                match Board::from_sfen(start_sfen) {
                    Ok(b) => b,
                    Err(_) => continue,
                }
            };
            let outcome_black = outcome_str.parse::<f32>().unwrap_or(0.5).clamp(0.0, 1.0);
            let tokens: Vec<&str> = moves_col.split_whitespace().collect();
            let total_plies = tokens.len();
            let mut game_pos = 0usize;

            for (ply, tok) in tokens.iter().enumerate() {
                let mut parts = tok.splitn(2, '@');
                let mv_str = parts.next().unwrap_or("").trim();
                let opt_eval_black_cp = parts
                    .next()
                    .and_then(|s| s.trim().parse::<i32>().ok());

                let Some(mv) = board.parse_usi_move(mv_str) else {
                    break;
                };
                if !board.make_move(mv) {
                    break;
                }

                let (own_f, opp_f) = extract_feature_lists(&board);
                let stm = board.side_to_move();

                let opening_factor = if ply < 4 { 0.5f32 } else { 1.0f32 };
                let remaining = total_plies.saturating_sub(ply + 1);
                let endgame_factor = if remaining <= 28 {
                    1.0 + (boost - 1.0) * ((28 - remaining) as f32 / 28.0)
                } else {
                    1.0
                };
                let lr = base_lr * opening_factor * endgame_factor;

                let target_outcome = if stm == KijuColor::Black {
                    outcome_black
                } else {
                    1.0 - outcome_black
                };
                let target = if let Some(black_cp) = opt_eval_black_cp {
                    let stm_cp = if stm == KijuColor::Black {
                        black_cp
                    } else {
                        -black_cp
                    };
                    0.70 * sigmoid(stm_cp as f32 / 600.0) + 0.30 * target_outcome
                } else {
                    target_outcome
                };

                let mut acc_own = f_b1;
                let mut acc_opp = f_b1;
                for &f in &own_f {
                    let base = f * NNUE_HIDDEN_DIM;
                    for i in 0..NNUE_HIDDEN_DIM {
                        acc_own[i] += f_w1[base + i];
                    }
                }
                for &f in &opp_f {
                    let base = f * NNUE_HIDDEN_DIM;
                    for i in 0..NNUE_HIDDEN_DIM {
                        acc_opp[i] += f_w1[base + i];
                    }
                }

                let mut sum = f_b2;
                for i in 0..NNUE_HIDDEN_DIM {
                    sum += acc_own[i].clamp(0.0, 127.0) * f_w2[i];
                    sum += acc_opp[i].clamp(0.0, 127.0) * f_w2[NNUE_HIDDEN_DIM + i];
                }
                let pred_cp = (sum * 16.0) / ((QA * QB) as f32);
                let pred = sigmoid(pred_cp / 600.0);
                let err = pred - target;
                total_sq_err += err * err;
                total_positions += 1;
                game_pos += 1;

                let d_sum = err * pred * (1.0 - pred) * 0.25;
                f_b2 -= lr * d_sum;
                for i in 0..NNUE_HIDDEN_DIM {
                    let a_own = acc_own[i].clamp(0.0, 127.0);
                    let a_opp = acc_opp[i].clamp(0.0, 127.0);
                    let g_own = if acc_own[i] > 0.0 && acc_own[i] < 127.0 {
                        d_sum * f_w2[i]
                    } else {
                        0.0
                    };
                    let g_opp = if acc_opp[i] > 0.0 && acc_opp[i] < 127.0 {
                        d_sum * f_w2[NNUE_HIDDEN_DIM + i]
                    } else {
                        0.0
                    };
                    f_w2[i] -= lr * d_sum * a_own;
                    f_w2[NNUE_HIDDEN_DIM + i] -= lr * d_sum * a_opp;
                    f_b1[i] -= lr * (g_own + g_opp);
                    for &f in &own_f {
                        f_w1[f * NNUE_HIDDEN_DIM + i] -= lr * g_own;
                    }
                    for &f in &opp_f {
                        f_w1[f * NNUE_HIDDEN_DIM + i] -= lr * g_opp;
                    }
                }
            }

            if game_pos > 0 {
                games_learned += 1;
            }
        }

        for i in 0..NNUE_HIDDEN_DIM {
            self.b1[i] = f_b1[i].round().clamp(-32000.0, 32000.0) as i16;
        }
        for (dst, &src) in self.w1.iter_mut().zip(f_w1.iter()) {
            *dst = src.round().clamp(-127.0, 127.0) as i16;
        }
        self.b2[0] = f_b2.round() as i32;
        for i in 0..(NNUE_HIDDEN_DIM * 2) {
            self.w2[0][i] = f_w2[i].round().clamp(-32000.0, 32000.0) as i16;
        }

        SelfPlayStats {
            games: games_learned,
            positions: total_positions,
            final_mse: if total_positions > 0 {
                total_sq_err / (total_positions as f32)
            } else {
                0.0
            },
        }
    }

    /// Mines prioritized surprise positions (70% top-surprise + 30% uniform) from self-play.
    pub fn mine_surprise_samples(
        &self,
        games: usize,
        shallow_depth: u8,
        deep_depth: u8,
        max_samples: usize,
        seed: u64,
    ) -> Vec<DistillSample> {
        let mut all_samples: Vec<DistillSample> = Vec::new();
        let nnue_arc = Arc::new(self.clone());
        let params = CompiledProfileParams {
            play_mode: PlayMode::Normal,
            human_time_pacing: HumanTimePacing::Off,
            ..CompiledProfileParams::default()
        };
        let mut rng = seed.wrapping_add(0x9E37_79B9_7F4A_7C15);

        for g in 0..games {
            let mut board = crate::sprt::opening_board_for_pair(g);
            let mut tt = TranspositionTable::new(4);
            let mut game_pos: Vec<(String, String, i32, i32)> = Vec::new();
            let mut outcome_black = 0.5f32;

            for ply in 0..100usize {
                let mut legal = Vec::with_capacity(64);
                board.generate_legal_moves(&mut legal);
                if legal.is_empty() {
                    outcome_black = if board.side_to_move() == KijuColor::Black { 0.0 } else { 1.0 };
                    break;
                }

                let sfen = board.to_normalized_sfen();
                let stm = board.side_to_move();
                let s_sign = if stm == KijuColor::Black { 1 } else { -1 };

                let eval_shallow = {
                    let limits = GoLimits {
                        depth: Some(shallow_depth.max(1)),
                        ..GoLimits::default()
                    };
                    let tm = TimeManager::new(
                        &limits, stm, 0, 0, false, 100, shallow_depth.max(1), 0, None, ply + 4,
                        PlayMode::Normal, HumanTimePacing::Off, false, rng,
                    );
                    let mut searcher = Searcher::new(
                        &mut board, tm, -3000, params.clone(), 0, rng, 1, nnue_arc.clone(), EvalMode::Hybrid,
                    );
                    let mut steps = 0usize;
                    while !searcher.step(&mut board, &mut tt, 4096, (steps as u64) * 5) && steps < 4096 {
                        steps += 1;
                    }
                    searcher.best_score_result() * s_sign
                };

                let (best_mv, eval_deep) = {
                    let limits = GoLimits {
                        depth: Some(deep_depth.max(shallow_depth + 1)),
                        ..GoLimits::default()
                    };
                    let tm = TimeManager::new(
                        &limits, stm, 0, 0, false, 100, deep_depth.max(shallow_depth + 1), 0, None, ply + 4,
                        PlayMode::Normal, HumanTimePacing::Off, false, rng ^ 0x55,
                    );
                    let mut searcher = Searcher::new(
                        &mut board, tm, -3000, params.clone(), 0, rng ^ 0x55, 1, nnue_arc.clone(), EvalMode::Hybrid,
                    );
                    let mut steps = 0usize;
                    while !searcher.step(&mut board, &mut tt, 4096, (steps as u64) * 5) && steps < 4096 {
                        steps += 1;
                    }
                    (searcher.best_move_result(), searcher.best_score_result() * s_sign)
                };

                let chosen = if best_mv.is_none() { legal[0] } else { best_mv };
                if ply % 2 == 0 {
                    game_pos.push((sfen, chosen.to_usi(), eval_shallow, eval_deep));
                }
                rng = splitmix(rng ^ (ply as u64));
                if !board.make_move(chosen) {
                    break;
                }
            }

            for (sfen, best_move, eval_shallow, eval_deep) in game_pos {
                let surprise = (eval_deep - eval_shallow).abs();
                all_samples.push(DistillSample {
                    sfen,
                    best_move,
                    eval_shallow,
                    eval_deep,
                    surprise,
                    outcome_black,
                });
            }
        }

        if all_samples.len() <= max_samples {
            return all_samples;
        }
        all_samples.sort_by(|a, b| b.surprise.cmp(&a.surprise));
        let top_k = (max_samples * 70 / 100).min(all_samples.len());
        let mut selected = all_samples[..top_k].to_vec();
        let rest = &all_samples[top_k..];
        let uniform_need = max_samples.saturating_sub(selected.len()).min(rest.len());
        if uniform_need > 0 {
            let step = (rest.len() / uniform_need).max(1);
            for i in (0..rest.len()).step_by(step).take(uniform_need) {
                selected.push(rest[i].clone());
            }
        }
        selected
    }

    /// Trains NNUE weights on distilled samples using sparse AdamW (`O(nnz)` per sample).
    pub fn train_on_distill_samples(&mut self, samples: &[DistillSample], lr: f32) -> SelfPlayStats {
        if samples.is_empty() {
            return SelfPlayStats {
                games: 0,
                positions: 0,
                final_mse: 0.0,
            };
        }
        let lr = lr.clamp(0.0001, 0.02);
        let beta1 = 0.9f32;
        let beta2 = 0.999f32;
        let eps = 1e-8f32;
        let wd = 1e-4f32;

        let mut f_b1 = [0.0f32; NNUE_HIDDEN_DIM];
        for i in 0..NNUE_HIDDEN_DIM {
            f_b1[i] = self.b1[i] as f32;
        }
        let mut f_w1: Vec<f32> = self.w1.iter().map(|&v| v as f32).collect();
        let mut m_w1 = vec![0.0f32; f_w1.len()];
        let mut v_w1 = vec![0.0f32; f_w1.len()];
        let mut f_b2 = self.b2[0] as f32;
        let mut f_w2 = [0.0f32; NNUE_HIDDEN_DIM * 2];
        for i in 0..(NNUE_HIDDEN_DIM * 2) {
            f_w2[i] = self.w2[0][i] as f32;
        }

        let mut total_sq_err = 0.0f32;
        let mut positions = 0usize;

        for (step_idx, sample) in samples.iter().enumerate() {
            let Ok(board) = Board::from_sfen(&sample.sfen) else {
                continue;
            };
            let (own_f, opp_f) = extract_feature_lists(&board);
            let stm = board.side_to_move();
            let s_sign = if stm == KijuColor::Black { 1.0 } else { -1.0 };
            let target_outcome = if stm == KijuColor::Black {
                sample.outcome_black
            } else {
                1.0 - sample.outcome_black
            };
            let target = 0.75 * sigmoid((sample.eval_deep as f32 * s_sign) / 600.0) + 0.25 * target_outcome;

            let mut acc_own = f_b1;
            let mut acc_opp = f_b1;
            for &f in &own_f {
                let base = f * NNUE_HIDDEN_DIM;
                for i in 0..NNUE_HIDDEN_DIM {
                    acc_own[i] += f_w1[base + i];
                }
            }
            for &f in &opp_f {
                let base = f * NNUE_HIDDEN_DIM;
                for i in 0..NNUE_HIDDEN_DIM {
                    acc_opp[i] += f_w1[base + i];
                }
            }

            let mut sum = f_b2;
            for i in 0..NNUE_HIDDEN_DIM {
                sum += acc_own[i].clamp(0.0, 127.0) * f_w2[i];
                sum += acc_opp[i].clamp(0.0, 127.0) * f_w2[NNUE_HIDDEN_DIM + i];
            }
            let pred_cp = (sum * 16.0) / ((QA * QB) as f32);
            let pred = sigmoid(pred_cp / 600.0);
            let err = pred - target;
            total_sq_err += err * err;
            positions += 1;

            let d_sum = err * pred * (1.0 - pred) * 0.25;
            let t = (step_idx + 1) as i32;
            let bc1 = 1.0 - beta1.powi(t);
            let bc2 = 1.0 - beta2.powi(t);
            f_b2 -= lr * d_sum;
            for i in 0..NNUE_HIDDEN_DIM {
                let a_own = acc_own[i].clamp(0.0, 127.0);
                let a_opp = acc_opp[i].clamp(0.0, 127.0);
                let g_own = if acc_own[i] > 0.0 && acc_own[i] < 127.0 { d_sum * f_w2[i] } else { 0.0 };
                let g_opp = if acc_opp[i] > 0.0 && acc_opp[i] < 127.0 { d_sum * f_w2[NNUE_HIDDEN_DIM + i] } else { 0.0 };
                f_w2[i] -= lr * d_sum * a_own;
                f_w2[NNUE_HIDDEN_DIM + i] -= lr * d_sum * a_opp;
                f_b1[i] -= lr * (g_own + g_opp);
                for &f in &own_f {
                    let idx = f * NNUE_HIDDEN_DIM + i;
                    m_w1[idx] = beta1 * m_w1[idx] + (1.0 - beta1) * g_own;
                    v_w1[idx] = beta2 * v_w1[idx] + (1.0 - beta2) * g_own * g_own;
                    let m_hat = m_w1[idx] / bc1;
                    let v_hat = v_w1[idx] / bc2;
                    f_w1[idx] -= lr * (m_hat / (v_hat.sqrt() + eps) + wd * f_w1[idx]);
                }
                for &f in &opp_f {
                    let idx = f * NNUE_HIDDEN_DIM + i;
                    m_w1[idx] = beta1 * m_w1[idx] + (1.0 - beta1) * g_opp;
                    v_w1[idx] = beta2 * v_w1[idx] + (1.0 - beta2) * g_opp * g_opp;
                    let m_hat = m_w1[idx] / bc1;
                    let v_hat = v_w1[idx] / bc2;
                    f_w1[idx] -= lr * (m_hat / (v_hat.sqrt() + eps) + wd * f_w1[idx]);
                }
            }
        }

        for i in 0..NNUE_HIDDEN_DIM {
            self.b1[i] = f_b1[i].round().clamp(-32000.0, 32000.0) as i16;
        }
        for (dst, &src) in self.w1.iter_mut().zip(f_w1.iter()) {
            *dst = src.round().clamp(-127.0, 127.0) as i16;
        }
        self.b2[0] = f_b2.round() as i32;
        for i in 0..(NNUE_HIDDEN_DIM * 2) {
            self.w2[0][i] = f_w2[i].round().clamp(-32000.0, 32000.0) as i16;
        }

        SelfPlayStats {
            games: samples.len(),
            positions,
            final_mse: if positions > 0 { total_sq_err / (positions as f32) } else { 0.0 },
        }
    }
}

#[inline]
fn own_king_role(kind: KijuPieceKind) -> usize {
    match kind {
        KijuPieceKind::Pawn | KijuPieceKind::Lance | KijuPieceKind::Knight => 0,
        KijuPieceKind::Silver => 1,
        KijuPieceKind::Gold
        | KijuPieceKind::ProPawn
        | KijuPieceKind::ProLance
        | KijuPieceKind::ProKnight
        | KijuPieceKind::ProSilver => 2,
        KijuPieceKind::Bishop
        | KijuPieceKind::Horse
        | KijuPieceKind::Rook
        | KijuPieceKind::Dragon
        | KijuPieceKind::King => 3,
    }
}

#[inline]
fn enemy_king_role(kind: KijuPieceKind) -> usize {
    match kind {
        KijuPieceKind::Pawn | KijuPieceKind::Lance | KijuPieceKind::Knight => 0,
        KijuPieceKind::Silver
        | KijuPieceKind::Gold
        | KijuPieceKind::ProPawn
        | KijuPieceKind::ProLance
        | KijuPieceKind::ProKnight
        | KijuPieceKind::ProSilver
        | KijuPieceKind::King => 1,
        KijuPieceKind::Bishop
        | KijuPieceKind::Horse
        | KijuPieceKind::Rook
        | KijuPieceKind::Dragon => 2,
    }
}

#[inline]
fn board_piece_features(
    own_king_sector: usize,
    enemy_king_sector: usize,
    rel_c: usize,
    kind: KijuPieceKind,
    rel_sq: usize,
) -> [usize; 3] {
    let f_psq = PSQ_OFFSET + (rel_c * 14 + kind.index()) * 81 + rel_sq;
    let f_ok = OWN_KING_OFFSET
        + ((own_king_sector * 2 + rel_c) * 4 + own_king_role(kind)) * 81
        + rel_sq;
    let f_ek = ENEMY_KING_OFFSET
        + ((enemy_king_sector * 2 + rel_c) * 3 + enemy_king_role(kind)) * 81
        + rel_sq;
    [f_psq, f_ok, f_ek]
}

#[inline]
fn dot_clipped_scalar(acc: &[i16], w: &[i16]) -> i32 {
    let mut sum = 0i32;
    for i in 0..NNUE_HIDDEN_DIM {
        let a = (acc[i] as i32).clamp(0, 127);
        sum += a * (w[i] as i32);
    }
    sum
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2")]
unsafe fn dot_clipped_avx2(acc: &[i16], w: &[i16]) -> i32 {
    use std::arch::x86_64::*;
    let zero = _mm256_setzero_si256();
    let max127 = _mm256_set1_epi16(127);
    let mut sum_v = _mm256_setzero_si256();
    let mut i = 0usize;
    while i + 16 <= NNUE_HIDDEN_DIM {
        let a = _mm256_loadu_si256(acc.as_ptr().add(i) as *const __m256i);
        let clamped = _mm256_min_epi16(_mm256_max_epi16(a, zero), max127);
        let b = _mm256_loadu_si256(w.as_ptr().add(i) as *const __m256i);
        let prod = _mm256_madd_epi16(clamped, b);
        sum_v = _mm256_add_epi32(sum_v, prod);
        i += 16;
    }
    let hi = _mm256_extracti128_si256(sum_v, 1);
    let lo = _mm256_castsi256_si128(sum_v);
    let sum128 = _mm_add_epi32(lo, hi);
    let shuf = _mm_shuffle_epi32(sum128, 0b_01_00_11_10);
    let s2 = _mm_add_epi32(sum128, shuf);
    let shuf2 = _mm_shuffle_epi32(s2, 0b_00_00_00_01);
    let s3 = _mm_add_epi32(s2, shuf2);
    _mm_cvtsi128_si32(s3)
}

#[cfg(target_arch = "x86_64")]
unsafe fn dot_clipped_sse2(acc: &[i16], w: &[i16]) -> i32 {
    use std::arch::x86_64::*;
    let zero = _mm_setzero_si128();
    let max127 = _mm_set1_epi16(127);
    let mut sum_v = _mm_setzero_si128();
    let mut i = 0usize;
    while i + 8 <= NNUE_HIDDEN_DIM {
        let a = _mm_loadu_si128(acc.as_ptr().add(i) as *const __m128i);
        let clamped = _mm_min_epi16(_mm_max_epi16(a, zero), max127);
        let b = _mm_loadu_si128(w.as_ptr().add(i) as *const __m128i);
        let prod = _mm_madd_epi16(clamped, b);
        sum_v = _mm_add_epi32(sum_v, prod);
        i += 8;
    }
    let shuf = _mm_shuffle_epi32(sum_v, 0b_01_00_11_10);
    let s2 = _mm_add_epi32(sum_v, shuf);
    let shuf2 = _mm_shuffle_epi32(s2, 0b_00_00_00_01);
    let s3 = _mm_add_epi32(s2, shuf2);
    _mm_cvtsi128_si32(s3)
}

#[inline]
fn dot_clipped_i16(acc: &[i16], w: &[i16]) -> i32 {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        use core::arch::wasm32::*;
        let zero = i16x8_splat(0);
        let max127 = i16x8_splat(127);
        let mut sum_v = i32x4_splat(0);
        let mut i = 0usize;
        while i + 8 <= NNUE_HIDDEN_DIM {
            let a = v128_load(acc.as_ptr().add(i) as *const v128);
            let clamped = i16x8_min(i16x8_max(a, zero), max127);
            let b = v128_load(w.as_ptr().add(i) as *const v128);
            let prod = i32x4_dot_i16x8(clamped, b);
            sum_v = i32x4_add(sum_v, prod);
            i += 8;
        }
        return i32x4_extract_lane::<0>(sum_v)
            + i32x4_extract_lane::<1>(sum_v)
            + i32x4_extract_lane::<2>(sum_v)
            + i32x4_extract_lane::<3>(sum_v);
    }
    #[cfg(target_arch = "x86_64")]
    unsafe {
        if std::arch::is_x86_feature_detected!("avx2") {
            return dot_clipped_avx2(acc, w);
        }
        return dot_clipped_sse2(acc, w);
    }
    #[allow(unreachable_code)]
    dot_clipped_scalar(acc, w)
}

#[inline]
fn orient_sq(sq: u8, persp: KijuColor) -> u8 {
    if persp == KijuColor::Black {
        sq
    } else {
        80 - sq
    }
}

#[inline]
fn king_sector(rel_sq: u8) -> usize {
    let f = (rel_sq / 9) / 3;
    let r = (rel_sq % 9) / 3;
    (f * 3 + r) as usize
}

fn extract_feature_lists(board: &Board) -> (Vec<usize>, Vec<usize>) {
    let stm = board.side_to_move();
    (
        extract_perspective_features(board, stm),
        extract_perspective_features(board, stm.flip()),
    )
}

fn extract_perspective_features(board: &Board, persp: KijuColor) -> Vec<usize> {
    let mut feats = Vec::with_capacity(140);
    let own_k = board
        .king_square(persp)
        .map(|sq| king_sector(orient_sq(sq, persp)))
        .unwrap_or(4);
    let enemy_k = board
        .king_square(persp.flip())
        .map(|sq| king_sector(orient_sq(sq, persp)))
        .unwrap_or(4);

    let mut occ = board.occupied_bb();
    while occ != 0 {
        let sq = occ.trailing_zeros() as u8;
        occ &= occ - 1;
        let Some(piece) = board.piece_at(sq) else {
            continue;
        };
        let rel_c = if piece.color == persp { 0usize } else { 1usize };
        let rel_sq = orient_sq(sq, persp) as usize;
        feats.extend_from_slice(&board_piece_features(
            own_k,
            enemy_k,
            rel_c,
            piece.kind,
            rel_sq,
        ));
    }

    for (rel_c, color) in [persp, persp.flip()].iter().enumerate() {
        for (hi, kind) in KijuPieceKind::HAND_KINDS.iter().enumerate() {
            let cnt = (board.hand_count(*color, *kind) as usize).min(6);
            for th in 0..cnt {
                feats.push(HAND_OFFSET + (rel_c * 7 + hi) * 6 + th);
            }
        }
    }
    feats
}

/// Extracts active NNUE v3 feature indices (`0..NNUE_INPUT_DIM`) for `persp` into `out`.
pub fn extract_active_features(board: &Board, persp: KijuColor, out: &mut Vec<u16>) {
    out.clear();
    out.reserve(128);
    let own_k = board
        .king_square(persp)
        .map(|sq| king_sector(orient_sq(sq, persp)))
        .unwrap_or(4);
    let enemy_k = board
        .king_square(persp.flip())
        .map(|sq| king_sector(orient_sq(sq, persp)))
        .unwrap_or(4);

    let mut occ = board.occupied_bb();
    while occ != 0 {
        let sq = occ.trailing_zeros() as u8;
        occ &= occ - 1;
        let Some(piece) = board.piece_at(sq) else {
            continue;
        };
        let rel_c = if piece.color == persp { 0usize } else { 1usize };
        let rel_sq = orient_sq(sq, persp) as usize;
        let [f0, f1, f2] = board_piece_features(own_k, enemy_k, rel_c, piece.kind, rel_sq);
        out.push(f0 as u16);
        out.push(f1 as u16);
        out.push(f2 as u16);
    }

    for (rel_c, color) in [persp, persp.flip()].iter().enumerate() {
        for (hi, kind) in KijuPieceKind::HAND_KINDS.iter().enumerate() {
            let cnt = (board.hand_count(*color, *kind) as usize).min(6);
            for th in 0..cnt {
                out.push((HAND_OFFSET + (rel_c * 7 + hi) * 6 + th) as u16);
            }
        }
    }
}

#[inline]
fn sigmoid(x: f32) -> f32 {
    1.0 / (1.0 + (-x).exp())
}

#[inline]
fn splitmix(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

fn fnv1a_64(data: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in data {
        h ^= b as u64;
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    h
}

/// Summary of a head-to-head match between a candidate and baseline NNUE.
#[derive(Debug, Clone, Copy)]
pub struct MatchEvalSummary {
    pub wins: usize,
    pub losses: usize,
    pub draws: usize,
    pub win_rate: f32,
}

/// Plays a single evaluation game between `cand_arc` and `base_arc`.
/// Returns 1.0 for candidate win, 0.0 for candidate loss, 0.5 for draw.
fn play_single_eval_game(
    cand_arc: Arc<KijuNnue>,
    base_arc: Arc<KijuNnue>,
    game_idx: usize,
    search_depth: u8,
    max_plies: usize,
    seed: u64,
) -> f32 {
    let cand_is_black = game_idx % 2 == 0;
    let mut board = Board::startpos();
    let mut tt_cand = TranspositionTable::new(1);
    let mut tt_base = TranspositionTable::new(1);
    let params = CompiledProfileParams::default();
    let mut result_cand: Option<f32> = None;
    let mut rng = splitmix(
        seed ^ 0xA5A5_5A5A_1234_5678
            ^ (game_idx as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15),
    );

    for ply in 0..max_plies {
        let mut legal = Vec::with_capacity(64);
        board.generate_legal_moves(&mut legal);
        if legal.is_empty() {
            let black_won = board.side_to_move() == KijuColor::White;
            result_cand = Some(if black_won == cand_is_black { 1.0 } else { 0.0 });
            break;
        }

        let chosen_mv = if ply < 4 {
            rng = splitmix(rng ^ (game_idx as u64) ^ (ply as u64));
            legal[(rng as usize) % legal.len()]
        } else {
            let is_cand_turn = (board.side_to_move() == KijuColor::Black) == cand_is_black;
            let limits = GoLimits {
                depth: Some(search_depth.max(1)),
                ..GoLimits::default()
            };
            let time_mgr = TimeManager::new(
                &limits,
                board.side_to_move(),
                0,
                0,
                false,
                100,
                search_depth.max(1),
                0,
                None,
                ply,
                PlayMode::Normal,
                params.human_time_pacing,
                false,
                rng ^ (ply as u64),
            );
            let mut searcher = Searcher::new(
                &mut board,
                time_mgr,
                -2000,
                params.clone(),
                0,
                rng ^ (ply as u64),
                1,
                if is_cand_turn {
                    cand_arc.clone()
                } else {
                    base_arc.clone()
                },
                EvalMode::Nnue,
            );
            let tt = if is_cand_turn { &mut tt_cand } else { &mut tt_base };
            let mut steps = 0usize;
            let max_steps = 4096usize;
            while !searcher.step(&mut board, tt, 4096, (steps as u64) * 5) && steps < max_steps {
                steps += 1;
            }
            let mv = searcher.best_move_result();
            if mv.is_none() {
                legal[0]
            } else {
                mv
            }
        };

        if !board.make_move(chosen_mv) {
            break;
        }
    }

    result_cand.unwrap_or(0.5)
}

/// Evaluates `candidate` against `baseline` over `games` alternating-color games.
pub fn evaluate_match(
    candidate: &KijuNnue,
    baseline: &KijuNnue,
    games: usize,
    search_depth: u8,
    max_plies: usize,
    seed: u64,
) -> MatchEvalSummary {
    let cand_arc = Arc::new(candidate.clone());
    let base_arc = Arc::new(baseline.clone());
    let mut wins = 0usize;
    let mut losses = 0usize;
    let mut draws = 0usize;

    for g in 0..games {
        let r = play_single_eval_game(
            cand_arc.clone(),
            base_arc.clone(),
            g,
            search_depth,
            max_plies,
            seed,
        );
        if r > 0.75 {
            wins += 1;
        } else if r < 0.25 {
            losses += 1;
        } else {
            draws += 1;
        }
    }

    let total = games.max(1) as f32;
    let win_rate = (wins as f32 + 0.5 * draws as f32) / total;
    MatchEvalSummary {
        wins,
        losses,
        draws,
        win_rate,
    }
}

/// Evaluates `candidate` against `baseline` in parallel across native OS threads.
#[cfg(not(target_arch = "wasm32"))]
pub fn evaluate_match_parallel(
    candidate: &KijuNnue,
    baseline: &KijuNnue,
    games: usize,
    search_depth: u8,
    max_plies: usize,
    seed: u64,
    threads: usize,
) -> MatchEvalSummary {
    let worker_count = if threads == 0 {
        std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1)
    } else {
        threads
    }
    .clamp(1, games.max(1));

    if worker_count <= 1 || games <= 1 {
        return evaluate_match(candidate, baseline, games, search_depth, max_plies, seed);
    }

    use std::sync::atomic::{AtomicUsize, Ordering};
    let cand_arc = Arc::new(candidate.clone());
    let base_arc = Arc::new(baseline.clone());
    let next_game = AtomicUsize::new(0);
    let wins = AtomicUsize::new(0);
    let losses = AtomicUsize::new(0);
    let draws = AtomicUsize::new(0);

    std::thread::scope(|s| {
        for _ in 0..worker_count {
            let cand_ref = &cand_arc;
            let base_ref = &base_arc;
            let next_ref = &next_game;
            let w_ref = &wins;
            let l_ref = &losses;
            let d_ref = &draws;
            s.spawn(move || loop {
                let g = next_ref.fetch_add(1, Ordering::Relaxed);
                if g >= games {
                    break;
                }
                let r = play_single_eval_game(
                    cand_ref.clone(),
                    base_ref.clone(),
                    g,
                    search_depth,
                    max_plies,
                    seed,
                );
                if r > 0.75 {
                    w_ref.fetch_add(1, Ordering::Relaxed);
                } else if r < 0.25 {
                    l_ref.fetch_add(1, Ordering::Relaxed);
                } else {
                    d_ref.fetch_add(1, Ordering::Relaxed);
                }
            });
        }
    });

    let w = wins.load(Ordering::Relaxed);
    let l = losses.load(Ordering::Relaxed);
    let d = draws.load(Ordering::Relaxed);
    let total = games.max(1) as f32;
    let win_rate = (w as f32 + 0.5 * d as f32) / total;
    MatchEvalSummary {
        wins: w,
        losses: l,
        draws: d,
        win_rate,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nnue_startpos_is_near_even() {
        let nnue = KijuNnue::builtin_default();
        let b = Board::startpos();
        let score = nnue.evaluate(&b);
        assert!(score.abs() < 150, "startpos nnue score={} should be near 0", score);
    }

    #[test]
    fn nnue_v1_32dim_auto_upgrades_to_v2_64dim() {
        for (ver, hid) in [(1u32, 32usize), (2u32, 64usize)] {
            let mut buf = Vec::new();
            buf.extend_from_slice(NNUE_MAGIC);
            buf.extend_from_slice(&ver.to_le_bytes());
            buf.extend_from_slice(&(NNUE_INPUT_DIM_LEGACY as u32).to_le_bytes());
            buf.extend_from_slice(&(hid as u32).to_le_bytes());
            for _ in 0..hid {
                buf.extend_from_slice(&10i16.to_le_bytes());
            }
            for f in 0..NNUE_INPUT_DIM_LEGACY {
                for h in 0..hid {
                    let v = if f < 2268 && h == 0 { 1i16 } else { 0i16 };
                    buf.extend_from_slice(&v.to_le_bytes());
                }
            }
            buf.extend_from_slice(&0i32.to_le_bytes());
            for _ in 0..hid {
                buf.extend_from_slice(&1i16.to_le_bytes());
            }
            for _ in 0..hid {
                buf.extend_from_slice(&(-1i16).to_le_bytes());
            }
            let chk = fnv1a_64(&buf);
            buf.extend_from_slice(&chk.to_le_bytes());
            let loaded = KijuNnue::from_bytes(&buf).expect("legacy v1/v2 must upgrade to v3");
            let b = Board::startpos();
            assert_eq!(loaded.evaluate(&b), 0);
        }
    }

    #[test]
    fn nnue_binary_roundtrip_and_checksum() {
        let nnue = KijuNnue::builtin_default();
        let mut bytes = nnue.to_bytes();
        assert!(
            bytes.len() <= 2_500_000,
            "v3 serialized size {} exceeds 2.5 MB",
            bytes.len()
        );
        let loaded = KijuNnue::from_bytes(&bytes).expect("valid .kiju-nnue v3 bytes");
        let b = Board::startpos();
        assert_eq!(nnue.evaluate_multihead(&b), loaded.evaluate_multihead(&b));

        // Corrupt one byte -> checksum must reject
        bytes[42] ^= 0xFF;
        assert!(KijuNnue::from_bytes(&bytes).is_err());
    }

    #[test]
    fn simd_and_scalar_multihead_match_across_250_positions() {
        let nnue = KijuNnue::builtin_default();
        let mut board = Board::startpos();
        let mut acc = NnueAccumulator::default();
        nnue.refresh_accumulator(&board, &mut acc);
        let mut moves = Vec::with_capacity(128);
        let mut rng = 0x1234_5678_9ABC_DEF0u64;

        for step in 0..250usize {
            assert_eq!(
                nnue.evaluate_multihead(&board),
                nnue.evaluate_multihead_scalar(&board),
                "SIMD vs scalar mismatch at step {}",
                step
            );
            assert_eq!(
                nnue.evaluate_multihead(&board),
                nnue.evaluate_accumulator_multihead(&acc, board.side_to_move()),
                "incremental vs refresh mismatch at step {}",
                step
            );

            moves.clear();
            board.generate_legal_moves(&mut moves);
            if moves.is_empty() {
                board = Board::startpos();
                nnue.refresh_accumulator(&board, &mut acc);
                continue;
            }
            rng = splitmix(rng ^ (step as u64));
            let mv = moves[(rng as usize) % moves.len()];
            let cap = if !mv.is_drop() { board.piece_at(mv.to_sq()) } else { None };
            assert!(board.make_move(mv));
            let mut next_acc = NnueAccumulator::default();
            nnue.update_accumulator_for_move(&acc, &mut next_acc, &board, mv, cap);
            acc = next_acc;
        }
    }

    #[test]
    fn style_head_weights_shift_styled_evaluation_cleanly() {
        let nnue = KijuNnue::builtin_default();
        let board = Board::from_sfen("4k4/9/4P4/9/9/9/7S1/6GK1/5G3 b - 1").unwrap();
        let base = nnue.evaluate(&board);
        assert_eq!(nnue.evaluate_styled(&board, StyleHeadWeights::default()), base);

        let atk_weights = StyleHeadWeights {
            attack_bias_pct: 100,
            safety_bias_pct: 0,
            activity_bias_pct: 0,
        };
        let safe_weights = StyleHeadWeights {
            attack_bias_pct: 0,
            safety_bias_pct: 100,
            activity_bias_pct: 0,
        };
        assert_ne!(nnue.evaluate_styled(&board, atk_weights), base);
        assert_ne!(nnue.evaluate_styled(&board, safe_weights), base);
    }

    #[test]
    fn see_distinguishes_winning_and_losing_captures() {
        // Black Rook on 5e, White Pawn on 5c defended by White Gold on 4b
        let b = Board::from_sfen("4k4/5g3/4p4/9/4R4/9/9/9/4K4 b - 1").unwrap();
        let rook_takes_pawn = b.parse_usi_move("5e5c").unwrap();
        assert!(!b.see_ge(rook_takes_pawn, 0), "Rook taking defended Pawn must be negative SEE");

        // Black Pawn on 5d, White Rook on 5c undefended
        let b2 = Board::from_sfen("4k4/9/4r4/4P4/9/9/9/9/4K4 b - 1").unwrap();
        let pawn_takes_rook = b2.parse_usi_move("5d5c").unwrap();
        assert!(b2.see(pawn_takes_rook) > 800);
    }

    #[test]
    fn incremental_accumulator_matches_full_evaluate() {
        let nnue = KijuNnue::builtin_default();
        let mut board = Board::startpos();
        let mut acc = NnueAccumulator::default();
        nnue.refresh_accumulator(&board, &mut acc);
        assert_eq!(nnue.evaluate(&board), nnue.evaluate_accumulator(&acc, board.side_to_move()));

        // Play a few moves (quiet, capture, promotion, drop)
        let mut moves = Vec::new();
        for _ in 0..8 {
            board.generate_legal_moves(&mut moves);
            if moves.is_empty() {
                break;
            }
            let mv = moves[moves.len() / 2];
            let cap = if !mv.is_drop() { board.piece_at(mv.to_sq()) } else { None };
            let _undo = board.make_move(mv);
            let mut next_acc = NnueAccumulator::default();
            nnue.update_accumulator_for_move(&acc, &mut next_acc, &board, mv, cap);
            assert_eq!(
                nnue.evaluate(&board),
                nnue.evaluate_accumulator(&next_acc, board.side_to_move()),
                "mismatch after move {}",
                mv.to_usi()
            );
            acc = next_acc;
        }
    }

    #[test]
    fn train_on_game_updates_weights_safely() {
        let mut nnue = KijuNnue::builtin_default();
        let moves = ["7g7f", "3c3d", "2g2f", "8c8d", "2f2e", "8d8e", "6i7h", "4a3b"];
        let learned = nnue.train_on_game("startpos", &moves, 1.0, 0.01);
        assert_eq!(learned, 3);
        let bytes = nnue.to_bytes();
        let reloaded = KijuNnue::from_bytes(&bytes).expect("valid .kiju-nnue after training");
        let b = Board::startpos();
        assert_eq!(nnue.evaluate(&b), reloaded.evaluate(&b));
    }

    #[test]
    fn evaluate_match_runs_cleanly() {
        let a = KijuNnue::builtin_default();
        let b = KijuNnue::builtin_default();
        let summary = evaluate_match(&a, &b, 2, 1, 20, 42);
        assert_eq!(summary.wins + summary.losses + summary.draws, 2);
        assert!((0.0..=1.0).contains(&summary.win_rate));
    }

    #[test]
    fn searcher_step_loop_reaches_target_depth_2() {
        let nnue = Arc::new(KijuNnue::builtin_default());
        let mut board = Board::startpos();
        let mut tt = TranspositionTable::new(1);
        let params = CompiledProfileParams::default();
        let limits = GoLimits {
            depth: Some(2),
            ..GoLimits::default()
        };
        let time_mgr = TimeManager::new(
            &limits,
            board.side_to_move(),
            0,
            0,
            false,
            100,
            2,
            0,
            None,
            0,
            PlayMode::Normal,
            params.human_time_pacing,
            false,
            42,
        );
        let mut searcher = Searcher::new(
            &mut board,
            time_mgr,
            -2000,
            params,
            0,
            42,
            1,
            nnue,
            EvalMode::Nnue,
        );
        let mut steps = 0usize;
        while !searcher.step(&mut board, &mut tt, 2048, (steps as u64) * 5) && steps < 4096 {
            steps += 1;
        }
        assert!(searcher.is_finished());
        assert!(
            searcher.completed_depth_result() >= 2,
            "expected completed_depth >= 2, got {}",
            searcher.completed_depth_result()
        );
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn evaluate_match_parallel_matches_serial() {
        let a = KijuNnue::builtin_default();
        let b = KijuNnue::builtin_default();
        let serial = evaluate_match(&a, &b, 4, 2, 24, 12345);
        let parallel = evaluate_match_parallel(&a, &b, 4, 2, 24, 12345, 2);
        assert_eq!(serial.wins, parallel.wins);
        assert_eq!(serial.losses, parallel.losses);
        assert_eq!(serial.draws, parallel.draws);
    }

    #[test]
    fn distill_mine_and_train_updates_weights_cleanly() {
        let mut nnue = KijuNnue::builtin_default();
        let samples = nnue.mine_surprise_samples(1, 1, 2, 8, 20261231);
        assert!(!samples.is_empty());
        let stats = nnue.train_on_distill_samples(&samples, 0.002);
        assert_eq!(stats.positions, samples.len());
    }

    #[test]
    fn train_on_kifu_batch_learns_with_eval_and_endgame_boost() {
        let mut nnue = KijuNnue::builtin_default();
        let tsv = "\
startpos\t1.0\t7g7f@20 3c3d@10 2g2f@40 8c8d@30 2f2e@60 8d8e@50
startpos\t0.0\t7g7f@-10 3c3d@-30 2g2f@-50 8c8d@-80 2f2e@-120 8d8e@-150";
        let stats = nnue.train_on_kifu_batch(tsv, 0.01, 2.5, true);
        assert_eq!(stats.games, 2);
        assert_eq!(stats.positions, 12);
        let bytes = nnue.to_bytes();
        let reloaded = KijuNnue::from_bytes(&bytes).expect("valid .kiju-nnue after batch training");
        let b = Board::startpos();
        assert_eq!(nnue.evaluate(&b), reloaded.evaluate(&b));
    }
}
