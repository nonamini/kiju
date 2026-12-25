//! YaneuraOu-compatible opening book parser, normalizer, and selector.
//! Uses 3-field normalized SFEN keys (`<board> <b|w> <hand>`) so transpositions hit reliably.

use crate::board::Board;
use std::collections::HashMap;

#[derive(Clone, Debug)]
pub struct BookEntry {
    pub best_move: String,
    pub ponder: Option<String>,
    pub score: i32,
    pub depth: u8,
    pub count: u32,
}

#[derive(Clone, Debug, Default)]
pub struct OpeningBook {
    entries: HashMap<String, Vec<BookEntry>>,
}

impl OpeningBook {
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Parses `#YANEURAOU-DB2016 1.00` (and plain `sfen ...` blocks) into an OpeningBook.
    pub fn parse_yaneura_db(text: &str) -> Self {
        let mut entries: HashMap<String, Vec<BookEntry>> = HashMap::new();
        let mut current_key: Option<String> = None;

        for raw_line in text.lines() {
            let line = raw_line.trim();
            if line.is_empty() || line.starts_with('#') || line.starts_with("//") {
                continue;
            }
            if let Some(rest) = line.strip_prefix("sfen ") {
                current_key = normalize_sfen_key(rest);
                continue;
            }
            let Some(key) = current_key.as_ref() else {
                continue;
            };
            let tokens: Vec<&str> = line.split_whitespace().collect();
            if tokens.is_empty() {
                continue;
            }
            let best_move = tokens[0].to_string();
            let ponder = tokens
                .get(1)
                .filter(|&&s| s != "none" && s != "None")
                .map(|s| s.to_string());
            let score = tokens
                .get(2)
                .and_then(|s| s.parse::<i32>().ok())
                .unwrap_or(0);
            let depth = tokens
                .get(3)
                .and_then(|s| s.parse::<u8>().ok())
                .unwrap_or(1);
            let count = tokens
                .get(4)
                .and_then(|s| s.parse::<u32>().ok())
                .unwrap_or(1)
                .max(1);

            entries.entry(key.clone()).or_default().push(BookEntry {
                best_move,
                ponder,
                score,
                depth,
                count,
            });
        }

        Self { entries }
    }

    /// License-clean built-in mini opening book covering orthodox Ibisha & Furibisha lines.
    pub fn builtin_default() -> Self {
        Self::parse_yaneura_db(BUILTIN_BOOK_DB)
    }

    /// Selects a legal book move for `board`, weighted by `count` and `furibisha_bias`.
    pub fn select_move(
        &self,
        board: &Board,
        furibisha_bias: i32,
        narrow: bool,
        seed: u64,
    ) -> Option<BookEntry> {
        let key = board.to_normalized_sfen();
        let list = self.entries.get(&key)?;

        let mut weighted: Vec<(&BookEntry, u64)> = Vec::new();
        for entry in list {
            if board.parse_usi_move(&entry.best_move).is_none() {
                continue;
            }
            let mut w = entry.count.max(1) as i64;
            let mv = entry.best_move.as_str();
            let is_furibisha_move = matches!(
                mv,
                "2h6h" | "2h5h" | "2h7h" | "2h8h" | "5g5f" | "6g6f" | "7h6h" | "8b4b" | "8b5b" | "8b3b" | "4c4d" | "5c5d"
            );
            let is_ibisha_move = matches!(
                mv,
                "2g2f" | "2f2e" | "8c8d" | "8d8e" | "4i4h" | "6i7h" | "7i6h"
            );
            if furibisha_bias > 20 && is_furibisha_move {
                w = w * 3 + 20;
            } else if furibisha_bias < -10 && is_ibisha_move {
                w = w * 3 + 20;
            }
            weighted.push((entry, w.max(1) as u64));
        }

        if weighted.is_empty() {
            return None;
        }

        if narrow {
            let best = weighted.into_iter().max_by_key(|&(_, w)| w)?.0;
            return Some(best.clone());
        }

        let total_w: u64 = weighted.iter().map(|&(_, w)| w).sum();
        if total_w == 0 {
            return Some(weighted[0].0.clone());
        }
        let r = splitmix64(seed ^ board.zobrist()) % total_w;
        let mut acc = 0u64;
        for (entry, w) in weighted {
            acc += w;
            if r < acc {
                return Some(entry.clone());
            }
        }
        None
    }
}

/// Normalizes any SFEN string into canonical 3-field `<board> <b|w> <hand>` form.
pub fn normalize_sfen_key(sfen: &str) -> Option<String> {
    let trimmed = sfen.trim().strip_prefix("sfen ").unwrap_or(sfen.trim());
    let parts: Vec<&str> = trimmed.split_whitespace().collect();
    if parts.len() < 3 {
        return None;
    }
    let board = parts[0];
    let turn = parts[1];
    let hand_raw = parts[2];
    let hand = canonicalize_hand(hand_raw);
    Some(format!("{} {} {}", board, turn, hand))
}

fn canonicalize_hand(hand_raw: &str) -> String {
    if hand_raw == "-" || hand_raw.is_empty() {
        return "-".to_string();
    }
    // Order: R, B, G, S, N, L, P, r, b, g, s, n, l, p
    let mut counts = [0u32; 14];
    let mut num = 0u32;
    for ch in hand_raw.chars() {
        if let Some(d) = ch.to_digit(10) {
            num = num * 10 + d;
            continue;
        }
        let cnt = if num == 0 { 1 } else { num };
        num = 0;
        let idx = match ch {
            'R' => Some(0),
            'B' => Some(1),
            'G' => Some(2),
            'S' => Some(3),
            'N' => Some(4),
            'L' => Some(5),
            'P' => Some(6),
            'r' => Some(7),
            'b' => Some(8),
            'g' => Some(9),
            's' => Some(10),
            'n' => Some(11),
            'l' => Some(12),
            'p' => Some(13),
            _ => None,
        };
        if let Some(i) = idx {
            counts[i] += cnt;
        }
    }
    let chars = ['R', 'B', 'G', 'S', 'N', 'L', 'P', 'r', 'b', 'g', 's', 'n', 'l', 'p'];
    let mut out = String::new();
    for (i, &c) in chars.iter().enumerate() {
        if counts[i] > 0 {
            if counts[i] > 1 {
                out.push_str(&counts[i].to_string());
            }
            out.push(c);
        }
    }
    if out.is_empty() {
        "-".to_string()
    } else {
        out
    }
}

#[inline]
fn splitmix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

const BUILTIN_BOOK_DB: &str = r#"#YANEURAOU-DB2016 1.00
sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1
7g7f 3c3d 10 1 100
2g2f 8c8d 10 1 90
5g5f 3c3d 0 1 25
sfen lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2
3c3d 2g2f 0 1 80
8c8d 2g2f 0 1 70
sfen lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P4P1/PP1PPPP1P/1B5R1/LNSGKGSNL w - 2
8c8d 2f2e 0 1 60
3c3d 2f2e 0 1 60
sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w - 2
8c8d 2f2e 0 1 70
3c3d 7g7f 0 1 70
sfen lnsgkgsnl/1r5b1/p1ppppppp/1p7/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL b - 3
2f2e 8d8e 0 1 70
7g7f 8d8e 0 1 70
sfen lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2
3c3d 6g6f 0 1 50
sfen lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3
2g2f 8c8d 10 1 60
6g6f 8c8d 5 1 40
2h5h 8c8d 0 1 30
sfen lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B2R4/LNSGKGSNL w - 4
8c8d 5g5f 0 1 50
sfen lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2PP5/PP2PPPPP/1B5R1/LNSGKGSNL w - 4
8c8d 2h6h 0 1 50
sfen lnsgkgsnl/1r5b1/p1pppp1pp/1p4p2/9/2PP5/PP2PPPPP/1B5R1/LNSGKGSNL b - 5
2h6h 8d8e 0 1 60
2h7h 8d8e 0 1 30
"#;
