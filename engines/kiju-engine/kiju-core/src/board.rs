//! 100% scratch Bitboard-backed Shogi board with incremental make/unmake,
//! pin-aware legal & tactical move generation, and scratch SFEN/USI parsing.
//! Zero external shogi crate dependencies.

use crate::bitboard::{
    bishop_attacks, lance_attacks, piece_attacks, rook_attacks,
    BETWEEN_BB, BOARD_MASK, FILE_MASK, LAST_RANK, LAST_TWO_RANKS, LINE_BB, PROMO_ZONE,
    STEP_GOLD, STEP_KING, STEP_KNIGHT, STEP_PAWN, STEP_SILVER,
};
use crate::types::{
    KijuColor, KijuMove, KijuPiece, KijuPieceKind, RepetitionStatus, ZobristHash,
};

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
struct UndoState {
    zobrist: ZobristHash,
    material_black_cp: i32,
    in_check: bool,
    last_move: KijuMove,
    moved_piece: Option<KijuPiece>,
    captured_piece: Option<KijuPiece>,
    continuous_check_black: u16,
    continuous_check_white: u16,
    is_null: bool,
}

#[derive(Clone)]
pub struct Board {
    squares: [Option<KijuPiece>; 81],
    piece_bb: [[u128; 14]; 2],
    color_bb: [u128; 2],
    occ_bb: u128,
    hands: [[u8; 7]; 2],
    king_sq: [Option<u8>; 2],
    stm: KijuColor,
    history: Vec<UndoState>,
    ply_from_root: usize,
}

impl Board {
    pub fn startpos() -> Self {
        Self::from_sfen("lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1")
            .expect("startpos sfen must be valid")
    }

    pub fn from_sfen(sfen: &str) -> Result<Self, String> {
        let trimmed = sfen.trim();
        let stripped = trimmed
            .strip_prefix("sfen ")
            .unwrap_or(trimmed)
            .trim();
        let parts: Vec<&str> = stripped.split_whitespace().collect();
        if parts.len() < 2 {
            return Err(format!("Invalid SFEN '{}': expected board and turn", sfen));
        }

        let board_str = parts[0];
        let turn_str = parts[1];
        let hand_str = parts.get(2).copied().unwrap_or("-");

        let stm = match turn_str {
            "b" => KijuColor::Black,
            "w" => KijuColor::White,
            _ => return Err(format!("Invalid SFEN turn '{}'", turn_str)),
        };

        let mut board = Board {
            squares: [None; 81],
            piece_bb: [[0u128; 14]; 2],
            color_bb: [0u128; 2],
            occ_bb: 0,
            hands: [[0u8; 7]; 2],
            king_sq: [None; 2],
            stm,
            history: Vec::with_capacity(256),
            ply_from_root: 0,
        };

        let ranks: Vec<&str> = board_str.split('/').collect();
        if ranks.len() != 9 {
            return Err(format!("Invalid SFEN board '{}': expected 9 ranks", board_str));
        }

        for (rank_idx, rank_str) in ranks.iter().enumerate() {
            let mut file_rev = 0usize; // 0 = file '9' (idx 8) .. 8 = file '1' (idx 0)
            let bytes = rank_str.as_bytes();
            let mut i = 0;
            while i < bytes.len() {
                let b = bytes[i];
                if b.is_ascii_digit() && b != b'0' {
                    file_rev += (b - b'0') as usize;
                    i += 1;
                    continue;
                }
                let promoted = if b == b'+' {
                    i += 1;
                    if i >= bytes.len() {
                        return Err(format!("Trailing '+' in SFEN '{}'", board_str));
                    }
                    true
                } else {
                    false
                };
                if file_rev >= 9 {
                    return Err(format!("Rank overflow in SFEN '{}'", rank_str));
                }
                let ch = bytes[i] as char;
                i += 1;
                let color = if ch.is_ascii_uppercase() {
                    KijuColor::Black
                } else {
                    KijuColor::White
                };
                let base_kind = match ch.to_ascii_uppercase() {
                    'P' => KijuPieceKind::Pawn,
                    'L' => KijuPieceKind::Lance,
                    'N' => KijuPieceKind::Knight,
                    'S' => KijuPieceKind::Silver,
                    'G' => KijuPieceKind::Gold,
                    'B' => KijuPieceKind::Bishop,
                    'R' => KijuPieceKind::Rook,
                    'K' => KijuPieceKind::King,
                    _ => return Err(format!("Unknown piece '{}' in SFEN", ch)),
                };
                let kind = if promoted {
                    let pk = base_kind.promote();
                    if pk == base_kind {
                        return Err(format!("Piece '{}' cannot be promoted in SFEN", ch));
                    }
                    pk
                } else {
                    base_kind
                };

                let file_idx = 8 - file_rev;
                let sq = (file_idx * 9 + rank_idx) as u8;
                board.put_piece(sq, KijuPiece { color, kind });
                file_rev += 1;
            }
            if file_rev != 9 {
                return Err(format!("Rank '{}' does not sum to 9 files", rank_str));
            }
        }

        if hand_str != "-" {
            let bytes = hand_str.as_bytes();
            let mut i = 0;
            while i < bytes.len() {
                let mut count = 0u8;
                while i < bytes.len() && bytes[i].is_ascii_digit() {
                    count = count.saturating_mul(10).saturating_add(bytes[i] - b'0');
                    i += 1;
                }
                if count == 0 {
                    count = 1;
                }
                if i >= bytes.len() {
                    return Err(format!("Trailing count in hand '{}'", hand_str));
                }
                let ch = bytes[i] as char;
                i += 1;
                let color = if ch.is_ascii_uppercase() {
                    KijuColor::Black
                } else {
                    KijuColor::White
                };
                let kind = match ch.to_ascii_uppercase() {
                    'P' => KijuPieceKind::Pawn,
                    'L' => KijuPieceKind::Lance,
                    'N' => KijuPieceKind::Knight,
                    'S' => KijuPieceKind::Silver,
                    'G' => KijuPieceKind::Gold,
                    'B' => KijuPieceKind::Bishop,
                    'R' => KijuPieceKind::Rook,
                    _ => return Err(format!("Invalid hand piece '{}' in SFEN", ch)),
                };
                let hi = kind.hand_index().unwrap();
                board.hands[color.index()][hi] =
                    board.hands[color.index()][hi].saturating_add(count);
            }
        }

        let (zobrist, material_black_cp) = board.compute_full_hash_and_material();
        let in_check = board.compute_in_check(stm);
        board.history.push(UndoState {
            zobrist,
            material_black_cp,
            in_check,
            last_move: KijuMove::NONE,
            moved_piece: None,
            captured_piece: None,
            continuous_check_black: 0,
            continuous_check_white: 0,
            is_null: false,
        });
        Ok(board)
    }

    #[inline]
    fn put_piece(&mut self, sq: u8, piece: KijuPiece) {
        let bit = 1u128 << (sq as usize);
        self.squares[sq as usize] = Some(piece);
        self.piece_bb[piece.color.index()][piece.kind.index()] |= bit;
        self.color_bb[piece.color.index()] |= bit;
        self.occ_bb |= bit;
        if piece.kind == KijuPieceKind::King {
            self.king_sq[piece.color.index()] = Some(sq);
        }
    }

    #[inline]
    fn remove_piece(&mut self, sq: u8) -> Option<KijuPiece> {
        let piece = self.squares[sq as usize]?;
        let nbit = !(1u128 << (sq as usize));
        self.squares[sq as usize] = None;
        self.piece_bb[piece.color.index()][piece.kind.index()] &= nbit;
        self.color_bb[piece.color.index()] &= nbit;
        self.occ_bb &= nbit;
        if piece.kind == KijuPieceKind::King {
            self.king_sq[piece.color.index()] = None;
        }
        Some(piece)
    }

    fn compute_full_hash_and_material(&self) -> (ZobristHash, i32) {
        let mut h: u64 = 0;
        let mut mat: i32 = 0;

        let mut occ = self.occ_bb;
        while occ != 0 {
            let sq = occ.trailing_zeros() as usize;
            occ &= occ - 1;
            if let Some(piece) = self.squares[sq] {
                h ^= ZOBRIST.board[piece.color.index()][piece.kind.index()][sq];
                let val = piece_material_cp(piece.kind);
                if piece.color == KijuColor::Black {
                    mat += val;
                } else {
                    mat -= val;
                }
            }
        }

        for color in [KijuColor::Black, KijuColor::White] {
            for kind in KijuPieceKind::HAND_KINDS {
                let hi = kind.hand_index().unwrap();
                let count = self.hands[color.index()][hi] as usize;
                h ^= ZOBRIST.hand[color.index()][hi][count.min(18)];
                let val = hand_material_cp(kind) * (count as i32);
                if color == KijuColor::Black {
                    mat += val;
                } else {
                    mat -= val;
                }
            }
        }

        if self.stm == KijuColor::White {
            h ^= ZOBRIST.turn_white;
        }

        (h, mat)
    }

    #[inline]
    fn current(&self) -> &UndoState {
        self.history.last().expect("board history must be non-empty")
    }

    #[inline]
    pub fn occupied_bb(&self) -> u128 {
        self.occ_bb
    }

    #[inline]
    pub fn color_bb(&self, color: KijuColor) -> u128 {
        self.color_bb[color.index()]
    }

    #[inline]
    pub fn piece_bb(&self, color: KijuColor, kind: KijuPieceKind) -> u128 {
        self.piece_bb[color.index()][kind.index()]
    }

    #[inline]
    pub fn side_to_move(&self) -> KijuColor {
        self.stm
    }

    #[inline]
    pub fn zobrist(&self) -> ZobristHash {
        self.current().zobrist
    }

    #[inline]
    pub fn material_from_stm(&self) -> i32 {
        let mat = self.current().material_black_cp;
        if self.stm == KijuColor::Black {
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
        self.current().captured_piece.map(|p| p.kind)
    }

    #[inline]
    pub fn recent_moves(&self) -> (KijuMove, KijuMove) {
        let len = self.history.len();
        let last_opp = if len >= 1 {
            self.history[len - 1].last_move
        } else {
            KijuMove::NONE
        };
        let prev_own = if len >= 2 {
            self.history[len - 2].last_move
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
        self.squares.get(sq_idx as usize).copied().flatten()
    }

    #[inline]
    pub fn hand_count(&self, color: KijuColor, kind: KijuPieceKind) -> u8 {
        match kind.hand_index() {
            Some(hi) => self.hands[color.index()][hi],
            None => 0,
        }
    }

    #[inline]
    pub fn king_square(&self, color: KijuColor) -> Option<u8> {
        self.king_sq[color.index()]
    }

    /// Returns a bitboard of all pieces of `attacker` attacking `sq` given `occ`.
    #[inline]
    pub fn attackers_to(&self, sq: u8, attacker: KijuColor, occ: u128) -> u128 {
        let ac = attacker.index();
        let dc = attacker.flip().index();
        let s = sq as usize;
        let pbb = &self.piece_bb[ac];

        let golds = pbb[KijuPieceKind::Gold.index()]
            | pbb[KijuPieceKind::ProPawn.index()]
            | pbb[KijuPieceKind::ProLance.index()]
            | pbb[KijuPieceKind::ProKnight.index()]
            | pbb[KijuPieceKind::ProSilver.index()];

        let rook_or_dragon =
            pbb[KijuPieceKind::Rook.index()] | pbb[KijuPieceKind::Dragon.index()];
        let bishop_or_horse =
            pbb[KijuPieceKind::Bishop.index()] | pbb[KijuPieceKind::Horse.index()];
        let king_or_royal = pbb[KijuPieceKind::King.index()]
            | pbb[KijuPieceKind::Horse.index()]
            | pbb[KijuPieceKind::Dragon.index()];

        // Reverse-lookup: a piece of `attacker` attacks `sq` iff `sq` is in its attack mask,
        // which equals `STEP_*(defender)[sq]` for asymmetric steppers.
        (STEP_PAWN[dc][s] & pbb[KijuPieceKind::Pawn.index()])
            | (STEP_KNIGHT[dc][s] & pbb[KijuPieceKind::Knight.index()])
            | (STEP_SILVER[dc][s] & pbb[KijuPieceKind::Silver.index()])
            | (STEP_GOLD[dc][s] & golds)
            | (STEP_KING[s] & king_or_royal)
            | (lance_attacks(attacker.flip(), s, occ) & pbb[KijuPieceKind::Lance.index()])
            | (rook_attacks(s, occ) & rook_or_dragon)
            | (bishop_attacks(s, occ) & bishop_or_horse)
    }

    #[inline]
    fn compute_in_check(&self, color: KijuColor) -> bool {
        match self.king_sq[color.index()] {
            Some(ksq) => self.attackers_to(ksq, color.flip(), self.occ_bb) != 0,
            None => false,
        }
    }

    /// Computes pinned pieces for `color` (friendly pieces that cannot leave their pin ray).
    fn compute_pinned(&self, color: KijuColor) -> u128 {
        let Some(ksq) = self.king_sq[color.index()] else {
            return 0;
        };
        let k = ksq as usize;
        let enemy = color.flip();
        let ebb = &self.piece_bb[enemy.index()];

        let rook_snipers = (ebb[KijuPieceKind::Rook.index()] | ebb[KijuPieceKind::Dragon.index()])
            & rook_attacks(k, 0);
        let bishop_snipers =
            (ebb[KijuPieceKind::Bishop.index()] | ebb[KijuPieceKind::Horse.index()])
                & bishop_attacks(k, 0);
        let lance_snipers =
            ebb[KijuPieceKind::Lance.index()] & lance_attacks(color, k, 0);

        let mut snipers = rook_snipers | bishop_snipers | lance_snipers;
        let mut pinned = 0u128;
        let friendly = self.color_bb[color.index()];

        while snipers != 0 {
            let ssq = snipers.trailing_zeros() as usize;
            snipers &= snipers - 1;
            let between = BETWEEN_BB[k][ssq] & self.occ_bb;
            if between.count_ones() == 1 && (between & friendly) != 0 {
                pinned |= between;
            }
        }
        pinned
    }

    /// Checks whether dropping a Pawn of `stm` on `drop_sq` causes an immediate Uchifuzume foul.
    fn is_uchifuzume(&self, stm: KijuColor, drop_sq: u8) -> bool {
        let enemy = stm.flip();
        let Some(ek_sq) = self.king_sq[enemy.index()] else {
            return false;
        };
        // Pawn drop must be directly in front of the enemy King
        let expected_drop_bb = STEP_PAWN[enemy.index()][ek_sq as usize];
        let drop_bit = 1u128 << (drop_sq as usize);
        if (expected_drop_bb & drop_bit) == 0 {
            return false;
        }

        // The dropped pawn must be defended (otherwise the enemy King can capture it)
        let occ_after = self.occ_bb | drop_bit;
        if self.attackers_to(drop_sq, stm, occ_after) == 0 {
            //Wait: check if King can capture even if defended? If defended, King cannot capture.
            // If NOT defended, King can capture unless another escape check fails, so NOT mate!
            return false;
        }

        // Can any non-King enemy piece capture the dropped pawn without leaving enemy King in check?
        let mut defenders =
            self.attackers_to(drop_sq, enemy, occ_after) & !(1u128 << (ek_sq as usize));
        if defenders != 0 {
            let pinned_enemy = self.compute_pinned_with_occ(enemy, occ_after);
            while defenders != 0 {
                let dsq = defenders.trailing_zeros() as usize;
                defenders &= defenders - 1;
                let dbit = 1u128 << dsq;
                if (pinned_enemy & dbit) == 0
                    || (LINE_BB[ek_sq as usize][dsq] & drop_bit) != 0
                {
                    return false;
                }
            }
        }

        // Can the enemy King escape to any adjacent square not occupied by enemy and not attacked?
        let occ_without_ek = occ_after ^ (1u128 << (ek_sq as usize));
        let mut escapes = STEP_KING[ek_sq as usize] & !self.color_bb[enemy.index()] & !drop_bit;
        while escapes != 0 {
            let esq = escapes.trailing_zeros() as u8;
            escapes &= escapes - 1;
            if self.attackers_to(esq, stm, occ_without_ek | (1u128 << (esq as usize))) == 0 {
                return false;
            }
        }

        true
    }

    fn compute_pinned_with_occ(&self, color: KijuColor, occ: u128) -> u128 {
        let Some(ksq) = self.king_sq[color.index()] else {
            return 0;
        };
        let k = ksq as usize;
        let enemy = color.flip();
        let ebb = &self.piece_bb[enemy.index()];

        let rook_snipers = (ebb[KijuPieceKind::Rook.index()] | ebb[KijuPieceKind::Dragon.index()])
            & rook_attacks(k, 0);
        let bishop_snipers =
            (ebb[KijuPieceKind::Bishop.index()] | ebb[KijuPieceKind::Horse.index()])
                & bishop_attacks(k, 0);
        let lance_snipers =
            ebb[KijuPieceKind::Lance.index()] & lance_attacks(color, k, 0);

        let mut snipers = rook_snipers | bishop_snipers | lance_snipers;
        let mut pinned = 0u128;
        let friendly = self.color_bb[color.index()];

        while snipers != 0 {
            let ssq = snipers.trailing_zeros() as usize;
            snipers &= snipers - 1;
            let between = BETWEEN_BB[k][ssq] & occ;
            if between.count_ones() == 1 && (between & friendly) != 0 {
                pinned |= between;
            }
        }
        pinned
    }

    pub fn generate_legal_moves(&self, out: &mut Vec<KijuMove>) {
        out.clear();
        self.generate_moves_internal(out, false);
    }

    /// Generates legal captures and promotions (used by quiescence search when not in check).
    pub fn generate_tactical_moves(&self, out: &mut Vec<KijuMove>) {
        out.clear();
        self.generate_moves_internal(out, true);
    }

    fn generate_moves_internal(&self, out: &mut Vec<KijuMove>, tactical_only: bool) {
        let stm = self.stm;
        let c = stm.index();
        let enemy = stm.flip();
        let friendly_bb = self.color_bb[c];
        let enemy_bb = self.color_bb[enemy.index()];
        let ksq_opt = self.king_sq[c];

        let checkers = match ksq_opt {
            Some(ksq) => self.attackers_to(ksq, enemy, self.occ_bb),
            None => 0,
        };
        let num_checkers = checkers.count_ones();

        // 1. King moves (always legal if destination is not friendly and not attacked)
        if let Some(ksq) = ksq_opt {
            let occ_no_king = self.occ_bb ^ (1u128 << (ksq as usize));
            let mut kmoves = STEP_KING[ksq as usize] & !friendly_bb;
            if tactical_only && num_checkers == 0 {
                kmoves &= enemy_bb;
            }
            while kmoves != 0 {
                let to = kmoves.trailing_zeros() as u8;
                kmoves &= kmoves - 1;
                if self.attackers_to(to, enemy, occ_no_king | (1u128 << (to as usize))) == 0 {
                    out.push(KijuMove::new_normal(ksq, to, false));
                }
            }
        }

        // Double check: only King moves are legal
        if num_checkers >= 2 {
            return;
        }

        let target_mask = if num_checkers == 1 {
            let checker_sq = checkers.trailing_zeros() as usize;
            let ksq = ksq_opt.unwrap() as usize;
            (1u128 << checker_sq) | BETWEEN_BB[ksq][checker_sq]
        } else {
            BOARD_MASK
        };

        let pinned = self.compute_pinned(stm);
        let promo_zone = PROMO_ZONE[c];
        let last_rank = LAST_RANK[c];
        let last_two = LAST_TWO_RANKS[c];

        // 2. Non-king board moves
        let mut non_king = friendly_bb;
        if let Some(ksq) = ksq_opt {
            non_king &= !(1u128 << (ksq as usize));
        }

        while non_king != 0 {
            let from = non_king.trailing_zeros() as u8;
            non_king &= non_king - 1;
            let piece = self.squares[from as usize].unwrap();
            let from_bit = 1u128 << (from as usize);

            let mut dests = piece_attacks(stm, piece.kind, from as usize, self.occ_bb)
                & !friendly_bb
                & target_mask;

            if (pinned & from_bit) != 0 {
                if let Some(ksq) = ksq_opt {
                    dests &= LINE_BB[ksq as usize][from as usize];
                }
            }

            if tactical_only && num_checkers == 0 {
                let can_from_promo = (from_bit & promo_zone) != 0;
                let can_promote_kind = piece.kind.promote() != piece.kind;
                if !can_promote_kind || !can_from_promo {
                    let promo_dests = if can_promote_kind { promo_zone } else { 0 };
                    dests &= enemy_bb | promo_dests;
                }
            }

            let in_from_promo = (from_bit & promo_zone) != 0;
            while dests != 0 {
                let to = dests.trailing_zeros() as u8;
                dests &= dests - 1;
                let to_bit = 1u128 << (to as usize);
                let in_promo = in_from_promo || (to_bit & promo_zone) != 0;

                match piece.kind {
                    KijuPieceKind::Pawn | KijuPieceKind::Lance => {
                        if (to_bit & last_rank) != 0 {
                            out.push(KijuMove::new_normal(from, to, true));
                        } else if in_promo {
                            out.push(KijuMove::new_normal(from, to, true));
                            if !tactical_only || (to_bit & enemy_bb) != 0 {
                                out.push(KijuMove::new_normal(from, to, false));
                            }
                        } else {
                            out.push(KijuMove::new_normal(from, to, false));
                        }
                    }
                    KijuPieceKind::Knight => {
                        if (to_bit & last_two) != 0 {
                            out.push(KijuMove::new_normal(from, to, true));
                        } else if in_promo {
                            out.push(KijuMove::new_normal(from, to, true));
                            if !tactical_only || (to_bit & enemy_bb) != 0 {
                                out.push(KijuMove::new_normal(from, to, false));
                            }
                        } else {
                            out.push(KijuMove::new_normal(from, to, false));
                        }
                    }
                    KijuPieceKind::Silver | KijuPieceKind::Bishop | KijuPieceKind::Rook => {
                        if in_promo {
                            out.push(KijuMove::new_normal(from, to, true));
                            if !tactical_only || (to_bit & enemy_bb) != 0 {
                                out.push(KijuMove::new_normal(from, to, false));
                            }
                        } else {
                            out.push(KijuMove::new_normal(from, to, false));
                        }
                    }
                    _ => {
                        out.push(KijuMove::new_normal(from, to, false));
                    }
                }
            }
        }

        // 3. Drops (never generated in tactical_only mode when not in check)
        if tactical_only && num_checkers == 0 {
            return;
        }

        let empty_target = !self.occ_bb & target_mask;
        if empty_target == 0 {
            return;
        }

        for kind in KijuPieceKind::HAND_KINDS {
            let hi = kind.hand_index().unwrap();
            if self.hands[c][hi] == 0 {
                continue;
            }
            let mut drop_sq_bb = match kind {
                KijuPieceKind::Pawn => {
                    let pawns = self.piece_bb[c][KijuPieceKind::Pawn.index()];
                    let mut mask = empty_target & !last_rank;
                    let mut f = 0;
                    while f < 9 {
                        if (pawns & FILE_MASK[f]) != 0 {
                            mask &= !FILE_MASK[f];
                        }
                        f += 1;
                    }
                    mask
                }
                KijuPieceKind::Lance => empty_target & !last_rank,
                KijuPieceKind::Knight => empty_target & !last_two,
                _ => empty_target,
            };

            while drop_sq_bb != 0 {
                let to = drop_sq_bb.trailing_zeros() as u8;
                drop_sq_bb &= drop_sq_bb - 1;
                if kind == KijuPieceKind::Pawn && self.is_uchifuzume(stm, to) {
                    continue;
                }
                out.push(KijuMove::new_drop(hi as u8, to));
            }
        }
    }

    pub fn parse_usi_move(&self, usi: &str) -> Option<KijuMove> {
        let trimmed = usi.trim();
        let bytes = trimmed.as_bytes();
        let parsed = if bytes.len() == 4 && bytes[1] == b'*' {
            let hi = match (bytes[0] as char).to_ascii_uppercase() {
                'P' => 0u8,
                'L' => 1,
                'N' => 2,
                'S' => 3,
                'G' => 4,
                'B' => 5,
                'R' => 6,
                _ => return None,
            };
            let to = parse_sq(bytes[2], bytes[3])?;
            KijuMove::new_drop(hi, to)
        } else if (bytes.len() == 4 || (bytes.len() == 5 && bytes[4] == b'+'))
            && bytes[1] != b'*'
        {
            let from = parse_sq(bytes[0], bytes[1])?;
            let to = parse_sq(bytes[2], bytes[3])?;
            let promote = bytes.len() == 5;
            KijuMove::new_normal(from, to, promote)
        } else {
            return None;
        };

        let mut legal = Vec::with_capacity(96);
        self.generate_legal_moves(&mut legal);
        if legal.contains(&parsed) {
            Some(parsed)
        } else {
            None
        }
    }

    pub fn make_move(&mut self, mv: KijuMove) -> bool {
        let prev = self.current();
        let mut h = prev.zobrist ^ ZOBRIST.turn_white;
        let mut mat = prev.material_black_cp;
        let mut cc_b = prev.continuous_check_black;
        let mut cc_w = prev.continuous_check_white;

        let stm = self.stm;
        let sign = if stm == KijuColor::Black { 1 } else { -1 };

        let (moved_piece, captured_piece) = if mv.is_drop() {
            let hi = mv.drop_hand_idx() as usize;
            let kind = mv.drop_kind();
            let to = mv.to_sq();
            let old_cnt = self.hands[stm.index()][hi];
            if old_cnt == 0 || self.squares[to as usize].is_some() {
                return false;
            }
            let new_cnt = old_cnt - 1;
            self.hands[stm.index()][hi] = new_cnt;
            h ^= ZOBRIST.hand[stm.index()][hi][(old_cnt as usize).min(18)];
            h ^= ZOBRIST.hand[stm.index()][hi][(new_cnt as usize).min(18)];
            mat -= sign * hand_material_cp(kind);

            let p = KijuPiece { color: stm, kind };
            self.put_piece(to, p);
            h ^= ZOBRIST.board[stm.index()][kind.index()][to as usize];
            mat += sign * piece_material_cp(kind);
            (Some(p), None)
        } else {
            let from = mv.from_sq();
            let to = mv.to_sq();
            let Some(moving) = self.remove_piece(from) else {
                return false;
            };
            h ^= ZOBRIST.board[stm.index()][moving.kind.index()][from as usize];

            let captured = self.remove_piece(to);
            if let Some(cap) = captured {
                h ^= ZOBRIST.board[cap.color.index()][cap.kind.index()][to as usize];
                // Captured piece belongs to opponent (`-sign`), removing it adds `sign * piece_val`
                mat += sign * piece_material_cp(cap.kind);
                let base_cap = cap.kind.unpromote();
                if let Some(hi) = base_cap.hand_index() {
                    let old_cnt = self.hands[stm.index()][hi];
                    let new_cnt = old_cnt + 1;
                    self.hands[stm.index()][hi] = new_cnt;
                    h ^= ZOBRIST.hand[stm.index()][hi][(old_cnt as usize).min(18)];
                    h ^= ZOBRIST.hand[stm.index()][hi][(new_cnt as usize).min(18)];
                    mat += sign * hand_material_cp(base_cap);
                }
            }

            let new_kind = if mv.is_promote() {
                moving.kind.promote()
            } else {
                moving.kind
            };
            if new_kind != moving.kind {
                mat += sign * (piece_material_cp(new_kind) - piece_material_cp(moving.kind));
            }
            let placed = KijuPiece {
                color: stm,
                kind: new_kind,
            };
            self.put_piece(to, placed);
            h ^= ZOBRIST.board[stm.index()][new_kind.index()][to as usize];
            (Some(moving), captured)
        };

        let next_stm = stm.flip();
        self.stm = next_stm;
        let in_check = self.compute_in_check(next_stm);

        if stm == KijuColor::Black {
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

        self.history.push(UndoState {
            zobrist: h,
            material_black_cp: mat,
            in_check,
            last_move: mv,
            moved_piece,
            captured_piece,
            continuous_check_black: cc_b,
            continuous_check_white: cc_w,
            is_null: false,
        });
        self.ply_from_root += 1;
        true
    }

    pub fn unmake_move(&mut self) {
        if self.history.len() <= 1 {
            return;
        }
        let undo = self.history.pop().unwrap();
        self.ply_from_root = self.ply_from_root.saturating_sub(1);
        self.stm = self.stm.flip();

        if undo.is_null {
            return;
        }

        let mv = undo.last_move;
        let stm = self.stm;
        if mv.is_drop() {
            let to = mv.to_sq();
            let hi = mv.drop_hand_idx() as usize;
            self.remove_piece(to);
            self.hands[stm.index()][hi] += 1;
        } else {
            let from = mv.from_sq();
            let to = mv.to_sq();
            self.remove_piece(to);
            if let Some(orig) = undo.moved_piece {
                self.put_piece(from, orig);
            }
            if let Some(cap) = undo.captured_piece {
                self.put_piece(to, cap);
                if let Some(hi) = cap.kind.unpromote().hand_index() {
                    self.hands[stm.index()][hi] = self.hands[stm.index()][hi].saturating_sub(1);
                }
            }
        }
    }

    pub fn make_null_move(&mut self) {
        let prev = self.current();
        let zobrist = prev.zobrist ^ ZOBRIST.turn_white;
        let mat = prev.material_black_cp;
        self.stm = self.stm.flip();
        self.history.push(UndoState {
            zobrist,
            material_black_cp: mat,
            in_check: false,
            last_move: KijuMove::NONE,
            moved_piece: None,
            captured_piece: None,
            continuous_check_black: 0,
            continuous_check_white: 0,
            is_null: true,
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
                    let stm = self.stm;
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
        let stm = self.stm;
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

        let mut zone_bb = self.color_bb[stm.index()] & PROMO_ZONE[stm.index()];
        zone_bb &= !(1u128 << (king_sq as usize));
        while zone_bb != 0 {
            let sq = zone_bb.trailing_zeros() as usize;
            zone_bb &= zone_bb - 1;
            if let Some(p) = self.squares[sq] {
                pieces_in_zone += 1;
                let base = p.kind.unpromote();
                points += match base {
                    KijuPieceKind::Rook | KijuPieceKind::Bishop => 5,
                    _ => 1,
                };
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
                let file = 8 - file_rev;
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

        let turn_ch = match self.stm {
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

    /// Static Exchange Evaluation (SEE) in centipawns from the side-to-move's perspective.
    pub fn see(&self, mv: KijuMove) -> i32 {
        let to = mv.to_sq();
        let mut occ = self.occ_bb;
        let mut gain = [0i32; 32];
        let mut d = 0usize;

        let mut next_victim_val: i32;
        if mv.is_drop() {
            gain[0] = 0;
            next_victim_val = piece_material_cp(mv.drop_kind());
        } else {
            let from = mv.from_sq();
            let Some(moving) = self.piece_at(from) else {
                return 0;
            };
            let captured_val = self
                .piece_at(to)
                .map(|p| piece_material_cp(p.kind))
                .unwrap_or(0);
            let placed_kind = if mv.is_promote() {
                moving.kind.promote()
            } else {
                moving.kind
            };
            let promo_gain = if mv.is_promote() {
                piece_material_cp(placed_kind) - piece_material_cp(moving.kind)
            } else {
                0
            };
            gain[0] = captured_val + promo_gain;
            next_victim_val = piece_material_cp(placed_kind);
            occ ^= 1u128 << (from as usize);
        }
        occ |= 1u128 << (to as usize);

        let mut side = self.stm.flip();
        const LVA_ORDER: [KijuPieceKind; 14] = [
            KijuPieceKind::Pawn,
            KijuPieceKind::Lance,
            KijuPieceKind::Knight,
            KijuPieceKind::ProPawn,
            KijuPieceKind::ProLance,
            KijuPieceKind::ProKnight,
            KijuPieceKind::Silver,
            KijuPieceKind::ProSilver,
            KijuPieceKind::Gold,
            KijuPieceKind::Bishop,
            KijuPieceKind::Rook,
            KijuPieceKind::Horse,
            KijuPieceKind::Dragon,
            KijuPieceKind::King,
        ];

        loop {
            d += 1;
            if d >= gain.len() {
                break;
            }
            gain[d] = next_victim_val - gain[d - 1];
            if (-gain[d - 1]).max(gain[d]) < 0 {
                break;
            }

            let attackers = self.attackers_to(to, side, occ) & occ;
            if attackers == 0 {
                break;
            }

            let mut found: Option<(u8, KijuPieceKind)> = None;
            for &kind in &LVA_ORDER {
                let bb = attackers & self.piece_bb[side.index()][kind.index()];
                if bb != 0 {
                    let sq = bb.trailing_zeros() as u8;
                    found = Some((sq, kind));
                    break;
                }
            }

            let Some((att_sq, att_kind)) = found else {
                break;
            };
            occ ^= 1u128 << (att_sq as usize);
            if att_kind == KijuPieceKind::King {
                let opp_attackers = self.attackers_to(to, side.flip(), occ) & occ;
                if opp_attackers != 0 {
                    // King capture is illegal if the square remains defended
                    break;
                }
            }
            next_victim_val = piece_material_cp(att_kind);
            side = side.flip();
        }

        while d > 1 {
            d -= 1;
            gain[d - 1] = -((-gain[d - 1]).max(gain[d]));
        }
        gain[0]
    }

    #[inline]
    pub fn see_ge(&self, mv: KijuMove, threshold: i32) -> bool {
        self.see(mv) >= threshold
    }

    /// Returns true if the side to move has at least one legal move.
    pub fn has_any_legal_move(&self) -> bool {
        let mut moves = Vec::with_capacity(32);
        self.generate_legal_moves(&mut moves);
        !moves.is_empty()
    }

    /// Generates all legal moves that give check to the opponent's king.
    pub fn generate_checking_moves(&mut self, out: &mut Vec<KijuMove>) {
        out.clear();
        if self.king_sq[self.stm.flip().index()].is_none() {
            return;
        }
        let mut all_moves = Vec::with_capacity(64);
        self.generate_legal_moves(&mut all_moves);
        for mv in all_moves {
            self.make_move(mv);
            let gives_check = self.in_check();
            self.unmake_move();
            if gives_check {
                out.push(mv);
            }
        }
    }

    /// Returns a 1-ply mate move if one exists for the side to move.
    pub fn find_mate_1ply(&mut self) -> Option<KijuMove> {
        let mut checks = Vec::with_capacity(16);
        self.generate_checking_moves(&mut checks);
        for mv in checks {
            self.make_move(mv);
            let is_mate = !self.has_any_legal_move();
            self.unmake_move();
            if is_mate {
                return Some(mv);
            }
        }
        None
    }
}

#[inline]
fn parse_sq(file_b: u8, rank_b: u8) -> Option<u8> {
    if !(b'1'..=b'9').contains(&file_b) || !(b'a'..=b'i').contains(&rank_b) {
        return None;
    }
    let file = file_b - b'1';
    let rank = rank_b - b'a';
    Some(file * 9 + rank)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_find_mate_1ply_atama_kin() {
        // Sente has Gold in hand, Gote King on 5a, Sente Pawn on 5c -> G*5b is 1-ply mate
        let mut board = Board::from_sfen("4k4/9/4P4/9/9/9/9/9/4K4 b G 1").unwrap();
        let mate = board.find_mate_1ply();
        assert_eq!(mate.map(|m| m.to_usi()), Some("G*5b".to_string()));
    }

    #[test]
    fn test_find_mate_1ply_startpos_none() {
        let mut board = Board::startpos();
        assert!(board.find_mate_1ply().is_none());
    }
}
