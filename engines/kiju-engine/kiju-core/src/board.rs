//! Board abstraction boundary (Phase 1: backed by shogi_core + shogi_legality_lite).
//! External shogi crate types are strictly confined to this module so Phase 2 can
//! swap in a 100% scratch Bitboard implementation without touching search or eval.

use crate::types::{
    KijuColor, KijuMove, KijuPiece, KijuPieceKind, RepetitionStatus, ZobristHash,
};
use shogi_core::{Color, Hand, Move, PartialPosition, Piece, PieceKind, Square};
use shogi_usi_parser::FromUsi;

#[inline]
fn to_kiju_color(c: Color) -> KijuColor {
    match c {
        Color::Black => KijuColor::Black,
        Color::White => KijuColor::White,
    }
}

#[inline]
fn to_kiju_kind(k: PieceKind) -> KijuPieceKind {
    match k {
        PieceKind::Pawn => KijuPieceKind::Pawn,
        PieceKind::Lance => KijuPieceKind::Lance,
        PieceKind::Knight => KijuPieceKind::Knight,
        PieceKind::Silver => KijuPieceKind::Silver,
        PieceKind::Gold => KijuPieceKind::Gold,
        PieceKind::Bishop => KijuPieceKind::Bishop,
        PieceKind::Rook => KijuPieceKind::Rook,
        PieceKind::King => KijuPieceKind::King,
        PieceKind::ProPawn => KijuPieceKind::ProPawn,
        PieceKind::ProLance => KijuPieceKind::ProLance,
        PieceKind::ProKnight => KijuPieceKind::ProKnight,
        PieceKind::ProSilver => KijuPieceKind::ProSilver,
        PieceKind::ProBishop => KijuPieceKind::Horse,
        PieceKind::ProRook => KijuPieceKind::Dragon,
    }
}

#[inline]
fn to_shogi_kind(k: KijuPieceKind) -> PieceKind {
    match k {
        KijuPieceKind::Pawn => PieceKind::Pawn,
        KijuPieceKind::Lance => PieceKind::Lance,
        KijuPieceKind::Knight => PieceKind::Knight,
        KijuPieceKind::Silver => PieceKind::Silver,
        KijuPieceKind::Gold => PieceKind::Gold,
        KijuPieceKind::Bishop => PieceKind::Bishop,
        KijuPieceKind::Rook => PieceKind::Rook,
        KijuPieceKind::King => PieceKind::King,
        KijuPieceKind::ProPawn => PieceKind::ProPawn,
        KijuPieceKind::ProLance => PieceKind::ProLance,
        KijuPieceKind::ProKnight => PieceKind::ProKnight,
        KijuPieceKind::ProSilver => PieceKind::ProSilver,
        KijuPieceKind::Horse => PieceKind::ProBishop,
        KijuPieceKind::Dragon => PieceKind::ProRook,
    }
}

#[inline]
fn sq_to_idx(sq: Square) -> u8 {
    (sq.file() - 1) * 9 + (sq.rank() - 1)
}

#[inline]
fn idx_to_sq(idx: u8) -> Square {
    let file = (idx / 9) + 1;
    let rank = (idx % 9) + 1;
    Square::new(file, rank).expect("valid square index 0..80")
}

#[inline]
fn to_kiju_move(mv: Move) -> KijuMove {
    match mv {
        Move::Normal { from, to, promote } => {
            KijuMove::new_normal(sq_to_idx(from), sq_to_idx(to), promote)
        }
        Move::Drop { piece, to } => {
            let kind_idx = to_kiju_kind(piece.piece_kind())
                .hand_index()
                .expect("drop piece must be a hand kind") as u8;
            KijuMove::new_drop(kind_idx, sq_to_idx(to))
        }
    }
}

#[inline]
fn to_shogi_move(mv: KijuMove, side: Color) -> Move {
    if mv.is_drop() {
        let kind = to_shogi_kind(mv.drop_kind());
        Move::Drop {
            piece: Piece::new(kind, side),
            to: idx_to_sq(mv.to_sq()),
        }
    } else {
        Move::Normal {
            from: idx_to_sq(mv.from_sq()),
            to: idx_to_sq(mv.to_sq()),
            promote: mv.is_promote(),
        }
    }
}

#[inline]
pub const fn piece_material_cp(kind: KijuPieceKind) -> i32 {
    match kind {
        KijuPieceKind::Pawn => 100,
        KijuPieceKind::Lance => 320,
        KijuPieceKind::Knight => 350,
        KijuPieceKind::Silver => 500,
        KijuPieceKind::Gold => 580,
        KijuPieceKind::Bishop => 850,
        KijuPieceKind::Rook => 950,
        KijuPieceKind::King => 0,
        KijuPieceKind::ProPawn => 540,
        KijuPieceKind::ProLance => 540,
        KijuPieceKind::ProKnight => 550,
        KijuPieceKind::ProSilver => 560,
        KijuPieceKind::Horse => 1050,
        KijuPieceKind::Dragon => 1200,
    }
}

#[inline]
pub const fn hand_material_cp(kind: KijuPieceKind) -> i32 {
    match kind {
        KijuPieceKind::Pawn => 110,
        KijuPieceKind::Lance => 340,
        KijuPieceKind::Knight => 370,
        KijuPieceKind::Silver => 520,
        KijuPieceKind::Gold => 600,
        KijuPieceKind::Bishop => 880,
        KijuPieceKind::Rook => 980,
        _ => 0,
    }
}

struct ZobristKeys {
    board: [[[u64; 81]; 14]; 2],
    hand: [[[u64; 19]; 7]; 2],
    turn_white: u64,
}

const fn splitmix64(mut x: u64) -> (u64, u64) {
    x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z = z ^ (z >> 31);
    (x, z)
}

const fn generate_zobrist_keys() -> ZobristKeys {
    let mut state = 0x4B49_4A55_5F53_484F_u64;
    let mut board = [[[0u64; 81]; 14]; 2];
    let mut c = 0;
    while c < 2 {
        let mut p = 0;
        while p < 14 {
            let mut s = 0;
            while s < 81 {
                let (next_state, val) = splitmix64(state);
                state = next_state;
                board[c][p][s] = val;
                s += 1;
            }
            p += 1;
        }
        c += 1;
    }

    let mut hand = [[[0u64; 19]; 7]; 2];
    let mut hc = 0;
    while hc < 2 {
        let mut hp = 0;
        while hp < 7 {
            let mut cnt = 0;
            while cnt < 19 {
                let (next_state, val) = splitmix64(state);
                state = next_state;
                hand[hc][hp][cnt] = val;
                cnt += 1;
            }
            hp += 1;
        }
        hc += 1;
    }

    let (_, turn_white) = splitmix64(state);
    ZobristKeys {
        board,
        hand,
        turn_white,
    }
}

static ZOBRIST: ZobristKeys = generate_zobrist_keys();

#[derive(Clone)]
struct StateInfo {
    pos: PartialPosition,
    zobrist: ZobristHash,
    material_black_cp: i32,
    in_check: bool,
    _last_move: KijuMove,
    captured: Option<KijuPieceKind>,
    continuous_check_black: u16,
    continuous_check_white: u16,
}

#[derive(Clone)]
pub struct Board {
    history: Vec<StateInfo>,
    ply_from_root: usize,
}

impl Board {
    pub fn startpos() -> Self {
        Self::from_sfen("lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1")
            .expect("startpos sfen must be valid")
    }

    pub fn from_sfen(sfen: &str) -> Result<Self, String> {
        let trimmed = sfen.trim();
        let normalized = if trimmed.starts_with("sfen ") {
            trimmed.to_string()
        } else {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() == 3 {
                format!("sfen {} 1", trimmed)
            } else {
                format!("sfen {}", trimmed)
            }
        };

        let pos = PartialPosition::from_usi(&normalized)
            .map_err(|e| format!("Invalid SFEN '{}': {:?}", sfen, e))?;

        let mut board = Board {
            history: Vec::with_capacity(256),
            ply_from_root: 0,
        };
        let (zobrist, material_black_cp) = Self::compute_full_hash_and_material(&pos);
        let in_check = shogi_legality_lite::is_in_check_partial_lite(&pos);
        board.history.push(StateInfo {
            pos,
            zobrist,
            material_black_cp,
            in_check,
            _last_move: KijuMove::NONE,
            captured: None,
            continuous_check_black: 0,
            continuous_check_white: 0,
        });
        Ok(board)
    }

    fn compute_full_hash_and_material(pos: &PartialPosition) -> (ZobristHash, i32) {
        let mut h: u64 = 0;
        let mut mat: i32 = 0;

        for idx in 0..81u8 {
            let sq = idx_to_sq(idx);
            if let Some(piece) = pos.piece_at(sq) {
                let kc = to_kiju_color(piece.color());
                let kk = to_kiju_kind(piece.piece_kind());
                h ^= ZOBRIST.board[kc.index()][kk.index()][idx as usize];
                let val = piece_material_cp(kk);
                if kc == KijuColor::Black {
                    mat += val;
                } else {
                    mat -= val;
                }
            }
        }

        for color in [Color::Black, Color::White] {
            let kc = to_kiju_color(color);
            let hand: Hand = pos.hand_of_a_player(color);
            for kind in KijuPieceKind::HAND_KINDS {
                let sk = to_shogi_kind(kind);
                let count = hand.count(sk).unwrap_or(0) as usize;
                let clamped = count.min(18);
                if let Some(hi) = kind.hand_index() {
                    h ^= ZOBRIST.hand[kc.index()][hi][clamped];
                }
                let val = hand_material_cp(kind) * (count as i32);
                if kc == KijuColor::Black {
                    mat += val;
                } else {
                    mat -= val;
                }
            }
        }

        if pos.side_to_move() == Color::White {
            h ^= ZOBRIST.turn_white;
        }

        (h, mat)
    }

    #[inline]
    fn current(&self) -> &StateInfo {
        self.history.last().expect("board history must be non-empty")
    }

    #[inline]
    pub fn side_to_move(&self) -> KijuColor {
        to_kiju_color(self.current().pos.side_to_move())
    }

    #[inline]
    pub fn zobrist(&self) -> ZobristHash {
        self.current().zobrist
    }

    #[inline]
    pub fn material_from_stm(&self) -> i32 {
        let mat = self.current().material_black_cp;
        if self.side_to_move() == KijuColor::Black {
            mat
        } else {
            -mat
        }
    }

    #[inline]
    pub fn in_check(&self) -> bool {
        self.current().in_check
    }

    #[inline]
    pub fn last_captured(&self) -> Option<KijuPieceKind> {
        self.current().captured
    }

    #[inline]
    pub fn recent_moves(&self) -> (KijuMove, KijuMove) {
        let len = self.history.len();
        let last_opp = if len >= 1 {
            self.history[len - 1]._last_move
        } else {
            KijuMove::NONE
        };
        let prev_own = if len >= 2 {
            self.history[len - 2]._last_move
        } else {
            KijuMove::NONE
        };
        (last_opp, prev_own)
    }

    #[inline]
    pub fn ply(&self) -> usize {
        self.ply_from_root
    }

    pub fn reset_root_ply(&mut self) {
        self.ply_from_root = 0;
    }

    #[inline]
    pub fn piece_at(&self, sq_idx: u8) -> Option<KijuPiece> {
        let sq = idx_to_sq(sq_idx);
        self.current().pos.piece_at(sq).map(|p| KijuPiece {
            color: to_kiju_color(p.color()),
            kind: to_kiju_kind(p.piece_kind()),
        })
    }

    #[inline]
    pub fn hand_count(&self, color: KijuColor, kind: KijuPieceKind) -> u8 {
        let sc = match color {
            KijuColor::Black => Color::Black,
            KijuColor::White => Color::White,
        };
        let sk = to_shogi_kind(kind);
        self.current().pos.hand_of_a_player(sc).count(sk).unwrap_or(0)
    }

    pub fn king_square(&self, color: KijuColor) -> Option<u8> {
        let sc = match color {
            KijuColor::Black => Color::Black,
            KijuColor::White => Color::White,
        };
        self.current()
            .pos
            .king_position(sc)
            .map(sq_to_idx)
    }

    pub fn generate_legal_moves(&self, out: &mut Vec<KijuMove>) {
        out.clear();
        let moves = shogi_legality_lite::all_legal_moves_partial(&self.current().pos);
        out.reserve(moves.len());
        for mv in moves {
            out.push(to_kiju_move(mv));
        }
    }

    pub fn parse_usi_move(&self, usi: &str) -> Option<KijuMove> {
        let trimmed = usi.trim();
        let mut legal = Vec::new();
        self.generate_legal_moves(&mut legal);
        legal.into_iter().find(|m| m.to_usi() == trimmed)
    }

    pub fn make_move(&mut self, mv: KijuMove) -> bool {
        let prev = self.current();
        let mut next_pos = prev.pos.clone();
        let stm_color = prev.pos.side_to_move();
        let smv = to_shogi_move(mv, stm_color);

        let captured = if !mv.is_drop() {
            prev.pos
                .piece_at(idx_to_sq(mv.to_sq()))
                .map(|p| to_kiju_kind(p.piece_kind()))
        } else {
            None
        };

        if next_pos.make_move(smv).is_none() {
            return false;
        }

        let (zobrist, material_black_cp) = Self::compute_full_hash_and_material(&next_pos);
        let in_check = shogi_legality_lite::is_in_check_partial_lite(&next_pos);

        let mut cc_b = prev.continuous_check_black;
        let mut cc_w = prev.continuous_check_white;
        if stm_color == Color::Black {
            if in_check {
                cc_b = cc_b.saturating_add(1);
            } else {
                cc_b = 0;
            }
        } else if in_check {
            cc_w = cc_w.saturating_add(1);
        } else {
            cc_w = 0;
        }

        self.history.push(StateInfo {
            pos: next_pos,
            zobrist,
            material_black_cp,
            in_check,
            _last_move: mv,
            captured,
            continuous_check_black: cc_b,
            continuous_check_white: cc_w,
        });
        self.ply_from_root += 1;
        true
    }

    pub fn unmake_move(&mut self) {
        if self.history.len() > 1 {
            self.history.pop();
            self.ply_from_root = self.ply_from_root.saturating_sub(1);
        }
    }

    pub fn make_null_move(&mut self) {
        let prev = self.current();
        let mut next_pos = prev.pos.clone();
        let next_side = match prev.pos.side_to_move() {
            Color::Black => Color::White,
            Color::White => Color::Black,
        };
        next_pos.side_to_move_set(next_side);
        let zobrist = prev.zobrist ^ ZOBRIST.turn_white;
        let mat = prev.material_black_cp;
        self.history.push(StateInfo {
            pos: next_pos,
            zobrist,
            material_black_cp: mat,
            in_check: false,
            _last_move: KijuMove::NONE,
            captured: None,
            continuous_check_black: 0,
            continuous_check_white: 0,
        });
        self.ply_from_root += 1;
    }

    pub fn unmake_null_move(&mut self) {
        self.unmake_move();
    }

    /// Checks 4-fold repetition and perpetual-check foul.
    pub fn check_repetition(&self) -> RepetitionStatus {
        let cur = self.current();
        let target_hash = cur.zobrist;
        let mut count = 1usize;

        // Scan backwards in steps of 2 plies (same side to move).
        let len = self.history.len();
        if len < 5 {
            return RepetitionStatus::None;
        }

        let mut idx = len - 1;
        while idx >= 2 {
            idx -= 2;
            if self.history[idx].zobrist == target_hash {
                count += 1;
                if count >= 4 {
                    let stm = self.side_to_move();
                    let checker_ply_span = ((len - 1 - idx) / 2) as u16;
                    if stm == KijuColor::Black {
                        if cur.continuous_check_white >= checker_ply_span {
                            return RepetitionStatus::PerpetualCheckWin;
                        }
                        if cur.continuous_check_black >= checker_ply_span {
                            return RepetitionStatus::PerpetualCheckLoss;
                        }
                    } else {
                        if cur.continuous_check_black >= checker_ply_span {
                            return RepetitionStatus::PerpetualCheckWin;
                        }
                        if cur.continuous_check_white >= checker_ply_span {
                            return RepetitionStatus::PerpetualCheckLoss;
                        }
                    }
                    return RepetitionStatus::Draw;
                }
            }
        }
        RepetitionStatus::None
    }

    /// Checks if the side to move can legally declare an impasse win (28/27-point rule).
    pub fn can_declare_impasse_win(&self) -> bool {
        let cur = self.current();
        if cur.in_check {
            return false;
        }
        let stm = self.side_to_move();
        let Some(king_sq) = self.king_square(stm) else {
            return false;
        };
        let king_rank = king_sq % 9;
        let in_promo_zone = match stm {
            KijuColor::Black => king_rank <= 2,
            KijuColor::White => king_rank >= 6,
        };
        if !in_promo_zone {
            return false;
        }

        let mut pieces_in_zone = 0u32;
        let mut points = 0u32;

        for idx in 0..81u8 {
            let rank = idx % 9;
            let zone = match stm {
                KijuColor::Black => rank <= 2,
                KijuColor::White => rank >= 6,
            };
            if !zone {
                continue;
            }
            if let Some(p) = self.piece_at(idx) {
                if p.color == stm && p.kind != KijuPieceKind::King {
                    pieces_in_zone += 1;
                    let base = p.kind.unpromote();
                    points += match base {
                        KijuPieceKind::Rook | KijuPieceKind::Bishop => 5,
                        _ => 1,
                    };
                }
            }
        }

        if pieces_in_zone < 10 {
            return false;
        }

        for kind in KijuPieceKind::HAND_KINDS {
            let c = self.hand_count(stm, kind) as u32;
            let pts = match kind {
                KijuPieceKind::Rook | KijuPieceKind::Bishop => 5,
                _ => 1,
            };
            points += c * pts;
        }

        let required = if stm == KijuColor::Black { 28 } else { 27 };
        points >= required
    }

    /// Generates canonical 3-field normalized SFEN (`<board> <b|w> <hand>`) without ply number.
    pub fn to_normalized_sfen(&self) -> String {
        let mut board_str = String::with_capacity(80);
        for rank in 0..9u8 {
            if rank > 0 {
                board_str.push('/');
            }
            let mut empty = 0u8;
            for file_rev in 0..9u8 {
                let file = 8 - file_rev; // 8 ('9') down to 0 ('1')
                let sq = file * 9 + rank;
                if let Some(p) = self.piece_at(sq) {
                    if empty > 0 {
                        board_str.push((b'0' + empty) as char);
                        empty = 0;
                    }
                    let (promoted, ch) = match p.kind {
                        KijuPieceKind::Pawn => (false, 'P'),
                        KijuPieceKind::Lance => (false, 'L'),
                        KijuPieceKind::Knight => (false, 'N'),
                        KijuPieceKind::Silver => (false, 'S'),
                        KijuPieceKind::Gold => (false, 'G'),
                        KijuPieceKind::Bishop => (false, 'B'),
                        KijuPieceKind::Rook => (false, 'R'),
                        KijuPieceKind::King => (false, 'K'),
                        KijuPieceKind::ProPawn => (true, 'P'),
                        KijuPieceKind::ProLance => (true, 'L'),
                        KijuPieceKind::ProKnight => (true, 'N'),
                        KijuPieceKind::ProSilver => (true, 'S'),
                        KijuPieceKind::Horse => (true, 'B'),
                        KijuPieceKind::Dragon => (true, 'R'),
                    };
                    if promoted {
                        board_str.push('+');
                    }
                    let out_ch = if p.color == KijuColor::Black {
                        ch
                    } else {
                        ch.to_ascii_lowercase()
                    };
                    board_str.push(out_ch);
                } else {
                    empty += 1;
                }
            }
            if empty > 0 {
                board_str.push((b'0' + empty) as char);
            }
        }

        let turn_ch = match self.side_to_move() {
            KijuColor::Black => 'b',
            KijuColor::White => 'w',
        };

        let mut hand_str = String::new();
        let hand_order = [
            (KijuPieceKind::Rook, 'R'),
            (KijuPieceKind::Bishop, 'B'),
            (KijuPieceKind::Gold, 'G'),
            (KijuPieceKind::Silver, 'S'),
            (KijuPieceKind::Knight, 'N'),
            (KijuPieceKind::Lance, 'L'),
            (KijuPieceKind::Pawn, 'P'),
        ];
        for color in [KijuColor::Black, KijuColor::White] {
            for &(kind, ch) in &hand_order {
                let cnt = self.hand_count(color, kind);
                if cnt > 0 {
                    if cnt > 1 {
                        hand_str.push_str(&cnt.to_string());
                    }
                    let c = if color == KijuColor::Black {
                        ch
                    } else {
                        ch.to_ascii_lowercase()
                    };
                    hand_str.push(c);
                }
            }
        }
        if hand_str.is_empty() {
            hand_str.push('-');
        }

        format!("{} {} {}", board_str, turn_ch, hand_str)
    }

    pub fn perft(&mut self, depth: u32) -> u64 {
        if depth == 0 {
            return 1;
        }
        let mut moves = Vec::with_capacity(96);
        self.generate_legal_moves(&mut moves);
        if depth == 1 {
            return moves.len() as u64;
        }
        let mut nodes = 0u64;
        for mv in moves {
            if self.make_move(mv) {
                nodes += self.perft(depth - 1);
                self.unmake_move();
            }
        }
        nodes
    }
}
