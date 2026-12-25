//! Time management for USI `go` commands.
//! Uses caller-provided monotonic `now_ms: u64` so Wasm never calls `std::time::Instant`.

use crate::types::KijuColor;

#[derive(Clone, Debug, Default)]
pub struct GoLimits {
    pub depth: Option<u8>,
    pub nodes: Option<u64>,
    pub movetime_ms: Option<u64>,
    pub byoyomi_ms: Option<u64>,
    pub btime_ms: Option<u64>,
    pub wtime_ms: Option<u64>,
    pub binc_ms: Option<u64>,
    pub winc_ms: Option<u64>,
    pub infinite: bool,
}

#[derive(Clone, Debug)]
pub struct TimeManager {
    pub start_ms: u64,
    pub soft_limit_ms: Option<u64>,
    pub hard_limit_ms: Option<u64>,
    pub max_depth: u8,
    pub max_nodes: Option<u64>,
    pub use_full_time: bool,
}

impl TimeManager {
    pub fn new(
        limits: &GoLimits,
        stm: KijuColor,
        now_ms: u64,
        min_thinking_ms: u64,
        use_full_time: bool,
        slow_mover_pct: u32,
        depth_limit_opt: u8,
        node_limit_opt: u64,
    ) -> Self {
        let mut max_depth = limits.depth.unwrap_or(30);
        if depth_limit_opt > 0 {
            max_depth = max_depth.min(depth_limit_opt);
        }
        max_depth = max_depth.clamp(1, 30);

        let max_nodes = match (limits.nodes, node_limit_opt) {
            (Some(a), b) if b > 0 => Some(a.min(b)),
            (Some(a), _) => Some(a),
            (None, b) if b > 0 => Some(b),
            _ => None,
        };

        let (soft_limit_ms, hard_limit_ms) = if limits.infinite || limits.depth.is_some() {
            (None, None)
        } else if let Some(mt) = limits.movetime_ms {
            let safe = mt.saturating_sub(min_thinking_ms).max(10);
            let soft = if use_full_time { safe } else { safe };
            (Some(soft), Some(safe))
        } else if let Some(byo) = limits.byoyomi_ms {
            let remaining = match stm {
                KijuColor::Black => limits.btime_ms.unwrap_or(0),
                KijuColor::White => limits.wtime_ms.unwrap_or(0),
            };
            let base = if remaining > 0 {
                (remaining / 25).saturating_add(byo / 2)
            } else {
                byo
            };
            let hard = base.saturating_sub(min_thinking_ms).max(10);
            let soft = if use_full_time {
                hard
            } else {
                (hard * 85 / 100).max(10)
            };
            (Some(soft), Some(hard))
        } else if limits.btime_ms.is_some() || limits.wtime_ms.is_some() {
            let remaining = match stm {
                KijuColor::Black => limits.btime_ms.unwrap_or(0),
                KijuColor::White => limits.wtime_ms.unwrap_or(0),
            };
            let inc = match stm {
                KijuColor::Black => limits.binc_ms.unwrap_or(0),
                KijuColor::White => limits.winc_ms.unwrap_or(0),
            };
            let slow = slow_mover_pct.clamp(10, 300) as u64;
            let alloc = ((remaining / 30).saturating_add(inc * 7 / 10)) * slow / 100;
            let hard = remaining
                .saturating_sub(min_thinking_ms)
                .min(alloc.max(50))
                .max(10);
            let soft = if use_full_time {
                hard
            } else {
                (hard * 75 / 100).max(10)
            };
            (Some(soft), Some(hard))
        } else {
            (None, None)
        };

        Self {
            start_ms: now_ms,
            soft_limit_ms,
            hard_limit_ms,
            max_depth,
            max_nodes,
            use_full_time,
        }
    }

    #[inline]
    pub fn elapsed_ms(&self, now_ms: u64) -> u64 {
        now_ms.saturating_sub(self.start_ms)
    }

    #[inline]
    pub fn should_stop_hard(&self, now_ms: u64, nodes: u64) -> bool {
        if let Some(max_n) = self.max_nodes {
            if nodes >= max_n {
                return true;
            }
        }
        if let Some(hard) = self.hard_limit_ms {
            if self.elapsed_ms(now_ms) >= hard {
                return true;
            }
        }
        false
    }

    #[inline]
    pub fn should_stop_between_depths(&self, now_ms: u64) -> bool {
        if let Some(soft) = self.soft_limit_ms {
            if self.elapsed_ms(now_ms) >= soft {
                return true;
            }
        }
        false
    }
}
