//! Core engine types for KijuEngine (DennoKiju-Type0).
//! Intentionally decoupled from external shogi crates to allow seamless Phase 2 replacement.

pub type ZobristHash = u64;

#[derive(Copy, Clone, Eq, PartialEq, Debug, Hash)]
#[repr(u8)]
pub enum KijuColor {
    Black = 0,
    White = 1,
}

impl KijuColor {
    #[inline]
    pub const fn flip(self) -> Self {
        match self {
            KijuColor::Black => KijuColor::White,
            KijuColor::White => KijuColor::Black,
        }
    }

    #[inline]
    pub const fn index(self) -> usize {
        self as usize
    }
}

#[derive(Copy, Clone, Eq, PartialEq, Debug, Hash)]
#[repr(u8)]
pub enum KijuPieceKind {
    Pawn = 0,
    Lance = 1,
    Knight = 2,
    Silver = 3,
    Gold = 4,
    Bishop = 5,
    Rook = 6,
    King = 7,
    ProPawn = 8,
    ProLance = 9,
    ProKnight = 10,
    ProSilver = 11,
    Horse = 12,
    Dragon = 13,
}

impl KijuPieceKind {
    #[inline]
    pub const fn index(self) -> usize {
        self as usize
    }

    #[inline]
    pub const fn unpromote(self) -> Self {
        match self {
            KijuPieceKind::ProPawn => KijuPieceKind::Pawn,
            KijuPieceKind::ProLance => KijuPieceKind::Lance,
            KijuPieceKind::ProKnight => KijuPieceKind::Knight,
            KijuPieceKind::ProSilver => KijuPieceKind::Silver,
            KijuPieceKind::Horse => KijuPieceKind::Bishop,
            KijuPieceKind::Dragon => KijuPieceKind::Rook,
            other => other,
        }
    }

    #[inline]
    pub const fn promote(self) -> Self {
        match self {
            KijuPieceKind::Pawn => KijuPieceKind::ProPawn,
            KijuPieceKind::Lance => KijuPieceKind::ProLance,
            KijuPieceKind::Knight => KijuPieceKind::ProKnight,
            KijuPieceKind::Silver => KijuPieceKind::ProSilver,
            KijuPieceKind::Bishop => KijuPieceKind::Horse,
            KijuPieceKind::Rook => KijuPieceKind::Dragon,
            other => other,
        }
    }

    #[inline]
    pub const fn hand_index(self) -> Option<usize> {
        match self {
            KijuPieceKind::Pawn => Some(0),
            KijuPieceKind::Lance => Some(1),
            KijuPieceKind::Knight => Some(2),
            KijuPieceKind::Silver => Some(3),
            KijuPieceKind::Gold => Some(4),
            KijuPieceKind::Bishop => Some(5),
            KijuPieceKind::Rook => Some(6),
            _ => None,
        }
    }

    pub const HAND_KINDS: [KijuPieceKind; 7] = [
        KijuPieceKind::Pawn,
        KijuPieceKind::Lance,
        KijuPieceKind::Knight,
        KijuPieceKind::Silver,
        KijuPieceKind::Gold,
        KijuPieceKind::Bishop,
        KijuPieceKind::Rook,
    ];
}

#[derive(Copy, Clone, Eq, PartialEq, Debug)]
pub struct KijuPiece {
    pub color: KijuColor,
    pub kind: KijuPieceKind,
}

/// Compact 16-bit move encoding:
/// - Normal move: bits 0..7 = to (0..80), bits 7..14 = from (0..80), bit 14 = promotion (1), bit 15 = 0
/// - Drop move:   bits 0..7 = to (0..80), bits 7..10 = hand_index (0..6), bit 15 = 1
#[derive(Copy, Clone, Eq, PartialEq, Debug, Hash, Default)]
pub struct KijuMove(pub u16);

impl KijuMove {
    pub const NONE: KijuMove = KijuMove(0);

    #[inline]
    pub const fn raw(self) -> u16 {
        self.0
    }

    #[inline]
    pub const fn new_normal(from: u8, to: u8, promote: bool) -> Self {
        let val = (to as u16) | ((from as u16) << 7) | (if promote { 1 << 14 } else { 0 });
        KijuMove(val)
    }

    #[inline]
    pub const fn new_drop(kind_idx: u8, to: u8) -> Self {
        let val = (to as u16) | ((kind_idx as u16) << 7) | (1 << 15);
        KijuMove(val)
    }

    #[inline]
    pub const fn is_none(self) -> bool {
        self.0 == 0
    }

    #[inline]
    pub const fn is_drop(self) -> bool {
        (self.0 & (1 << 15)) != 0
    }

    #[inline]
    pub const fn is_promote(self) -> bool {
        !self.is_drop() && (self.0 & (1 << 14)) != 0
    }

    #[inline]
    pub const fn to_sq(self) -> u8 {
        (self.0 & 0x7F) as u8
    }

    #[inline]
    pub const fn from_sq(self) -> u8 {
        ((self.0 >> 7) & 0x7F) as u8
    }

    #[inline]
    pub const fn drop_hand_idx(self) -> u8 {
        ((self.0 >> 7) & 0x07) as u8
    }

    #[inline]
    pub fn drop_kind(self) -> KijuPieceKind {
        KijuPieceKind::HAND_KINDS[self.drop_hand_idx() as usize]
    }

    /// Formats a move in USI notation (e.g., "7g7f", "7g7f+", "P*5e").
    /// Square index: file_idx (0..8 for 1..9) * 9 + rank_idx (0..8 for a..i).
    pub fn to_usi(self) -> String {
        if self.is_none() {
            return "resign".to_string();
        }
        let to = self.to_sq();
        let to_file = (b'1' + (to / 9)) as char;
        let to_rank = (b'a' + (to % 9)) as char;
        if self.is_drop() {
            let piece_char = match self.drop_hand_idx() {
                0 => 'P',
                1 => 'L',
                2 => 'N',
                3 => 'S',
                4 => 'G',
                5 => 'B',
                6 => 'R',
                _ => '?',
            };
            format!("{}*{}{}", piece_char, to_file, to_rank)
        } else {
            let from = self.from_sq();
            let from_file = (b'1' + (from / 9)) as char;
            let from_rank = (b'a' + (from % 9)) as char;
            if self.is_promote() {
                format!("{}{}{}{}+", from_file, from_rank, to_file, to_rank)
            } else {
                format!("{}{}{}{}", from_file, from_rank, to_file, to_rank)
            }
        }
    }
}

#[derive(Copy, Clone, Eq, PartialEq, Debug)]
pub enum RepetitionStatus {
    None,
    Draw,
    PerpetualCheckWin,
    PerpetualCheckLoss,
}
