//! Zobrist Transposition Table.

use crate::types::{KijuMove, ZobristHash};

pub const SCORE_INF: i32 = 30000;
pub const SCORE_MATE: i32 = 29000;

#[derive(Copy, Clone, Eq, PartialEq, Debug)]
#[repr(u8)]
pub enum Bound {
    None = 0,
    Exact = 1,
    Lower = 2,
    Upper = 3,
}

#[derive(Copy, Clone, Default)]
pub struct TTEntry {
    pub key: u64,
    pub best_move: KijuMove,
    pub score: i16,
    pub depth: i8,
    pub bound: u8,
    pub age: u8,
}

pub struct TranspositionTable {
    entries: Vec<TTEntry>,
    mask: usize,
    age: u8,
}

impl TranspositionTable {
    pub fn new(size_mb: usize) -> Self {
        let mut tt = Self {
            entries: Vec::new(),
            mask: 0,
            age: 0,
        };
        tt.resize_mb(size_mb);
        tt
    }

    pub fn resize_mb(&mut self, size_mb: usize) {
        let clamped_mb = size_mb.clamp(1, 256);
        let bytes = clamped_mb * 1024 * 1024;
        let entry_size = std::mem::size_of::<TTEntry>().max(16);
        let raw_count = (bytes / entry_size).max(1024);
        let count = raw_count.next_power_of_two() >> if raw_count.is_power_of_two() { 0 } else { 1 };
        let final_count = count.max(1024);
        self.entries = vec![TTEntry::default(); final_count];
        self.mask = final_count - 1;
    }

    pub fn clear(&mut self) {
        for e in &mut self.entries {
            *e = TTEntry::default();
        }
        self.age = 0;
    }

    pub fn new_search(&mut self) {
        self.age = self.age.wrapping_add(1);
    }

    #[inline]
    pub fn probe(&self, key: ZobristHash, ply: usize) -> Option<(KijuMove, i32, i8, Bound)> {
        if self.entries.is_empty() {
            return None;
        }
        let idx = (key as usize) & self.mask;
        let e = self.entries[idx];
        if e.key != key || e.bound == Bound::None as u8 {
            return None;
        }
        let mut score = e.score as i32;
        if score > SCORE_MATE - 500 {
            score -= ply as i32;
        } else if score < -SCORE_MATE + 500 {
            score += ply as i32;
        }
        let bound = match e.bound {
            1 => Bound::Exact,
            2 => Bound::Lower,
            3 => Bound::Upper,
            _ => Bound::None,
        };
        Some((e.best_move, score, e.depth, bound))
    }

    #[inline]
    pub fn store(
        &mut self,
        key: ZobristHash,
        best_move: KijuMove,
        mut score: i32,
        depth: i8,
        bound: Bound,
        ply: usize,
    ) {
        if self.entries.is_empty() {
            return;
        }
        if score > SCORE_MATE - 500 {
            score += ply as i32;
        } else if score < -SCORE_MATE + 500 {
            score -= ply as i32;
        }
        let idx = (key as usize) & self.mask;
        let existing = self.entries[idx];
        if existing.key != key || existing.age != self.age || depth >= existing.depth {
            let final_move = if best_move.is_none() && existing.key == key {
                existing.best_move
            } else {
                best_move
            };
            self.entries[idx] = TTEntry {
                key,
                best_move: final_move,
                score: score.clamp(i16::MIN as i32, i16::MAX as i32) as i16,
                depth,
                bound: bound as u8,
                age: self.age,
            };
        }
    }
}
