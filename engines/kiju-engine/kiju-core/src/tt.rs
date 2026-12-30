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

const CLUSTER_SIZE: usize = 4;

#[derive(Copy, Clone, Default)]
struct TTCluster {
    entries: [TTEntry; CLUSTER_SIZE],
}

pub struct TranspositionTable {
    clusters: Vec<TTCluster>,
    mask: usize,
    age: u8,
}

impl TranspositionTable {
    pub fn new(size_mb: usize) -> Self {
        let mut tt = Self {
            clusters: Vec::new(),
            mask: 0,
            age: 0,
        };
        tt.resize_mb(size_mb);
        tt
    }

    pub fn resize_mb(&mut self, size_mb: usize) {
        let clamped_mb = size_mb.clamp(1, 256);
        let bytes = clamped_mb * 1024 * 1024;
        let cluster_size = std::mem::size_of::<TTCluster>().max(64);
        let raw_count = (bytes / cluster_size).max(256);
        let count = raw_count.next_power_of_two() >> if raw_count.is_power_of_two() { 0 } else { 1 };
        let final_count = count.max(256);
        self.clusters = vec![TTCluster::default(); final_count];
        self.mask = final_count - 1;
    }

    pub fn clear(&mut self) {
        for c in &mut self.clusters {
            *c = TTCluster::default();
        }
        self.age = 0;
    }

    pub fn new_search(&mut self) {
        self.age = self.age.wrapping_add(1);
    }

    #[inline]
    pub fn probe(&self, key: ZobristHash, ply: usize) -> Option<(KijuMove, i32, i8, Bound)> {
        if self.clusters.is_empty() {
            return None;
        }
        let idx = (key as usize) & self.mask;
        let cluster = &self.clusters[idx];
        for &e in &cluster.entries {
            if e.key == key && e.bound != Bound::None as u8 {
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
                return Some((e.best_move, score, e.depth, bound));
            }
        }
        None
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
        if self.clusters.is_empty() {
            return;
        }
        if score > SCORE_MATE - 500 {
            score += ply as i32;
        } else if score < -SCORE_MATE + 500 {
            score -= ply as i32;
        }
        let idx = (key as usize) & self.mask;
        let cluster = &mut self.clusters[idx];

        let mut replace_idx = 0usize;
        let mut worst_priority = i32::MAX;
        for (i, existing) in cluster.entries.iter().enumerate() {
            if existing.key == key {
                let final_move = if best_move.is_none() {
                    existing.best_move
                } else {
                    best_move
                };
                if existing.age != self.age || depth >= existing.depth || bound == Bound::Exact {
                    cluster.entries[i] = TTEntry {
                        key,
                        best_move: final_move,
                        score: score.clamp(i16::MIN as i32, i16::MAX as i32) as i16,
                        depth,
                        bound: bound as u8,
                        age: self.age,
                    };
                }
                return;
            }
            if existing.bound == Bound::None as u8 {
                replace_idx = i;
                break;
            }
            let priority = (existing.depth as i32) - if existing.age != self.age { 8 } else { 0 };
            if priority < worst_priority {
                worst_priority = priority;
                replace_idx = i;
            }
        }

        cluster.entries[replace_idx] = TTEntry {
            key,
            best_move,
            score: score.clamp(i16::MIN as i32, i16::MAX as i32) as i16,
            depth,
            bound: bound as u8,
            age: self.age,
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tt_4way_bucket_handles_collisions_and_mate_ply() {
        let mut tt = TranspositionTable::new(1);
        let base_key = 0x1000u64;
        // Force 4 keys into the same bucket
        for i in 0..4u64 {
            let k = base_key + (i << 20);
            tt.store(k, KijuMove::NONE, 100 + i as i32, 3, Bound::Exact, 0);
        }
        for i in 0..4u64 {
            let k = base_key + (i << 20);
            let hit = tt.probe(k, 0).expect("all 4 entries must fit in 4-way bucket");
            assert_eq!(hit.1, 100 + i as i32);
        }
        // Mate score ply adjustment
        tt.store(0xABCD, KijuMove::NONE, SCORE_MATE - 5, 2, Bound::Exact, 5);
        let mate_hit = tt.probe(0xABCD, 3).expect("mate entry");
        assert_eq!(mate_hit.1, SCORE_MATE - 3);
    }
}
