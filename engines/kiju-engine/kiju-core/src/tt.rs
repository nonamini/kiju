//! Lockless XOR 4-way Zobrist Transposition Table.

use crate::types::{KijuMove, ZobristHash};
use std::sync::atomic::{AtomicU64, AtomicU8, Ordering};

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

#[inline]
fn pack_tt_data(best_move: KijuMove, score: i16, depth: i8, bound: u8, age: u8) -> u64 {
    (best_move.raw() as u64)
        | (((score as u16) as u64) << 16)
        | (((depth as u8) as u64) << 32)
        | ((bound as u64) << 40)
        | ((age as u64) << 48)
}

#[inline]
fn unpack_tt_data(data: u64) -> (KijuMove, i16, i8, u8, u8) {
    let best_move = KijuMove((data & 0xFFFF) as u16);
    let score = ((data >> 16) & 0xFFFF) as u16 as i16;
    let depth = ((data >> 32) & 0xFF) as u8 as i8;
    let bound = ((data >> 40) & 0xFF) as u8;
    let age = ((data >> 48) & 0xFF) as u8;
    (best_move, score, depth, bound, age)
}

#[derive(Default)]
struct TTSlot {
    key_xor_data: AtomicU64,
    data: AtomicU64,
}

const CLUSTER_SIZE: usize = 4;

#[repr(align(64))]
#[derive(Default)]
struct TTCluster {
    slots: [TTSlot; CLUSTER_SIZE],
}

pub struct TranspositionTable {
    clusters: Vec<TTCluster>,
    mask: usize,
    age: AtomicU8,
}

impl TranspositionTable {
    pub fn new(size_mb: usize) -> Self {
        let mut tt = Self {
            clusters: Vec::new(),
            mask: 0,
            age: AtomicU8::new(0),
        };
        tt.resize_mb(size_mb);
        tt
    }

    pub fn resize_mb(&mut self, size_mb: usize) {
        #[cfg(not(target_arch = "wasm32"))]
        let max_mb = 2048usize;
        #[cfg(target_arch = "wasm32")]
        let max_mb = 256usize;

        let clamped_mb = size_mb.clamp(1, max_mb);
        let bytes = clamped_mb * 1024 * 1024;
        let cluster_size = std::mem::size_of::<TTCluster>().max(64);
        let raw_count = (bytes / cluster_size).max(256);
        let count = raw_count.next_power_of_two() >> if raw_count.is_power_of_two() { 0 } else { 1 };
        let final_count = count.max(256);
        self.clusters = (0..final_count).map(|_| TTCluster::default()).collect();
        self.mask = final_count - 1;
    }

    pub fn clear(&self) {
        for c in &self.clusters {
            for s in &c.slots {
                s.key_xor_data.store(0, Ordering::Relaxed);
                s.data.store(0, Ordering::Relaxed);
            }
        }
        self.age.store(0, Ordering::Relaxed);
    }

    pub fn new_search(&self) {
        self.age.fetch_add(1, Ordering::Relaxed);
    }

    #[inline]
    pub fn probe(&self, key: ZobristHash, ply: usize) -> Option<(KijuMove, i32, i8, Bound)> {
        if self.clusters.is_empty() {
            return None;
        }
        let idx = (key as usize) & self.mask;
        let cluster = &self.clusters[idx];
        for slot in &cluster.slots {
            let kd = slot.key_xor_data.load(Ordering::Relaxed);
            let d = slot.data.load(Ordering::Relaxed);
            if (kd ^ d) == key {
                let (best_move, raw_score, depth, bound_u8, _age) = unpack_tt_data(d);
                if bound_u8 != Bound::None as u8 {
                    let mut score = raw_score as i32;
                    if score > SCORE_MATE - 500 {
                        score -= ply as i32;
                    } else if score < -SCORE_MATE + 500 {
                        score += ply as i32;
                    }
                    let bound = match bound_u8 {
                        1 => Bound::Exact,
                        2 => Bound::Lower,
                        3 => Bound::Upper,
                        _ => Bound::None,
                    };
                    return Some((best_move, score, depth, bound));
                }
            }
        }
        None
    }

    #[inline]
    pub fn store(
        &self,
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
        let clamped_score = score.clamp(i16::MIN as i32, i16::MAX as i32) as i16;
        let cur_age = self.age.load(Ordering::Relaxed);
        let idx = (key as usize) & self.mask;
        let cluster = &self.clusters[idx];

        let mut replace_idx = 0usize;
        let mut worst_priority = i32::MAX;
        for (i, slot) in cluster.slots.iter().enumerate() {
            let kd = slot.key_xor_data.load(Ordering::Relaxed);
            let d = slot.data.load(Ordering::Relaxed);
            let (ex_mv, _, ex_depth, ex_bound, ex_age) = unpack_tt_data(d);
            if (kd ^ d) == key && ex_bound != Bound::None as u8 {
                let final_move = if best_move.is_none() {
                    ex_mv
                } else {
                    best_move
                };
                if ex_age != cur_age || depth >= ex_depth || bound == Bound::Exact {
                    let new_d = pack_tt_data(final_move, clamped_score, depth, bound as u8, cur_age);
                    slot.key_xor_data.store(key ^ new_d, Ordering::Relaxed);
                    slot.data.store(new_d, Ordering::Relaxed);
                }
                return;
            }
            if ex_bound == Bound::None as u8 {
                replace_idx = i;
                break;
            }
            let priority = (ex_depth as i32) - if ex_age != cur_age { 8 } else { 0 };
            if priority < worst_priority {
                worst_priority = priority;
                replace_idx = i;
            }
        }

        let new_d = pack_tt_data(best_move, clamped_score, depth, bound as u8, cur_age);
        cluster.slots[replace_idx]
            .key_xor_data
            .store(key ^ new_d, Ordering::Relaxed);
        cluster.slots[replace_idx]
            .data
            .store(new_d, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tt_4way_bucket_handles_collisions_negative_scores_and_mate_ply() {
        let tt = TranspositionTable::new(1);
        let base_key = 0x1000u64;
        for i in 0..4u64 {
            let k = base_key + (i << 20);
            let mv = KijuMove::new_normal(10 + i as u8, 20 + i as u8, i % 2 == 1);
            tt.store(k, mv, -1350 + (i as i32) * 100, -2 + i as i8, Bound::Exact, 0);
        }
        for i in 0..4u64 {
            let k = base_key + (i << 20);
            let hit = tt.probe(k, 0).expect("all 4 entries must fit in 4-way bucket");
            assert_eq!(hit.1, -1350 + (i as i32) * 100);
            assert_eq!(hit.2, -2 + i as i8);
        }

        // Positive & negative mate score ply adjustment
        tt.store(0xABCD, KijuMove::NONE, SCORE_MATE - 5, 2, Bound::Exact, 5);
        let mate_hit = tt.probe(0xABCD, 3).expect("mate entry");
        assert_eq!(mate_hit.1, SCORE_MATE - 3);

        tt.store(0xABCE, KijuMove::NONE, -SCORE_MATE + 6, 2, Bound::Lower, 6);
        let neg_mate_hit = tt.probe(0xABCE, 2).expect("negative mate entry");
        assert_eq!(neg_mate_hit.1, -SCORE_MATE + 2);
    }

    #[test]
    fn tt_lockless_xor_detects_simulated_tearing() {
        let tt = TranspositionTable::new(1);
        let key = 0xDEAD_BEEF_CAFE_BABEu64;
        tt.store(key, KijuMove::new_drop(0, 40), 250, 4, Bound::Exact, 0);
        assert!(tt.probe(key, 0).is_some());

        let idx = (key as usize) & tt.mask;
        for slot in &tt.clusters[idx].slots {
            let kd = slot.key_xor_data.load(Ordering::Relaxed);
            let d = slot.data.load(Ordering::Relaxed);
            if (kd ^ d) == key {
                slot.data.store(d ^ 1, Ordering::Relaxed);
                break;
            }
        }
        assert!(
            tt.probe(key, 0).is_none(),
            "XOR check must reject torn slot"
        );
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn tt_4thread_concurrent_probe_and_store_stress() {
        let tt = TranspositionTable::new(2);
        std::thread::scope(|s| {
            for tid in 0..4u64 {
                let tt_ref = &tt;
                s.spawn(move || {
                    let mut x = 0x9E37_79B9_7F4A_7C15u64 ^ tid;
                    for iter in 0..50_000u64 {
                        x ^= x << 13;
                        x ^= x >> 7;
                        x ^= x << 17;
                        let key = x & 0xFFFF_FFFF_FFFF_FF00u64;
                        let mv = KijuMove::new_normal((iter % 81) as u8, ((iter + 7) % 81) as u8, false);
                        let score = ((iter as i32 % 4000) - 2000) as i32;
                        tt_ref.store(key, mv, score, (iter % 12) as i8, Bound::Exact, 1);
                        if let Some((_, s, d, b)) = tt_ref.probe(key, 1) {
                            assert!((-SCORE_INF..=SCORE_INF).contains(&s));
                            assert!(d >= -10);
                            assert_ne!(b, Bound::None);
                        }
                    }
                });
            }
        });
    }
}
