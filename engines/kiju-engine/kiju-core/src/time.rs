//! Time management for USI `go` commands.
//! Uses caller-provided monotonic `now_ms: u64` so Wasm never calls `std::time::Instant`.
//! Supports Blitz vs StandardLong time-scale detection, HumanTimePacing, and MateThinkDelay.

use crate::profile::{HumanTimePacing, PlayMode};
use crate::types::KijuColor;

#[derive(Copy, Clone, Eq, PartialEq, Debug)]
pub enum TimeScale {
    Blitz,
    StandardLong,
}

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
    pub time_scale: TimeScale,
    pub in_time_trouble: bool,
    pub pacing_mode: HumanTimePacing,
}

impl TimeManager {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        limits: &GoLimits,
        stm: KijuColor,
        now_ms: u64,
        min_thinking_ms: u64,
        use_full_time: bool,
        slow_mover_pct: u32,
        depth_limit_opt: u8,
        node_limit_opt: u64,
        initial_clock_ms: Option<u64>,
        game_ply: usize,
        play_mode: PlayMode,
        human_time_pacing: HumanTimePacing,
        is_recapture: bool,
        search_seed: u64,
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

        let remaining = match stm {
            KijuColor::Black => limits.btime_ms.unwrap_or(0),
            KijuColor::White => limits.wtime_ms.unwrap_or(0),
        };
        let init_clk = initial_clock_ms.unwrap_or(remaining);
        let time_scale = if init_clk > 0 && init_clk <= 180_000 {
            TimeScale::Blitz
        } else if init_clk == 0
            && (limits.byoyomi_ms.unwrap_or(0) <= 15_000 || limits.movetime_ms.unwrap_or(0) <= 15_000)
        {
            TimeScale::Blitz
        } else {
            TimeScale::StandardLong
        };

        let in_time_trouble = init_clk > 0 && remaining > 0 && remaining < 20_000;

        let effective_pacing = if human_time_pacing == HumanTimePacing::Off
            && play_mode == PlayMode::HumanPractical
        {
            HumanTimePacing::Natural
        } else {
            human_time_pacing
        };

        let (mut soft_limit_ms, mut hard_limit_ms) = if limits.infinite {
            (None, None)
        } else if let Some(mt) = limits.movetime_ms {
            let margin = min_thinking_ms.min(mt / 5);
            let safe = mt.saturating_sub(margin).max(10);
            (Some(safe), Some(safe))
        } else if let Some(byo) = limits.byoyomi_ms {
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
            let inc = match stm {
                KijuColor::Black => limits.binc_ms.unwrap_or(0),
                KijuColor::White => limits.winc_ms.unwrap_or(0),
            };
            let slow = slow_mover_pct.clamp(10, 300) as u64;
            let alloc = ((remaining / 30).saturating_add(inc * 7 / 10)) * slow / 100;
            let safe_ceil = remaining.saturating_sub(min_thinking_ms).max(10);
            let hard = safe_ceil.min(alloc.max(50)).max(10);
            let soft = if use_full_time {
                hard
            } else {
                (hard * 75 / 100).max(10)
            };
            (Some(soft), Some(hard))
        } else {
            (None, None)
        };

        // Apply HumanTimePacing for clock-based games (btime/wtime) when not UseFullTime
        if !use_full_time
            && effective_pacing != HumanTimePacing::Off
            && (limits.btime_ms.is_some() || limits.wtime_ms.is_some())
            && limits.movetime_ms.is_none()
        {
            if let (Some(soft), Some(hard)) = (soft_limit_ms, hard_limit_ms) {
                let mut mult_pct: u64 = match time_scale {
                    TimeScale::Blitz => {
                        if is_recapture {
                            25
                        } else {
                            50
                        }
                    }
                    TimeScale::StandardLong => {
                        if game_ply <= 20 {
                            60
                        } else if game_ply <= 70 {
                            match effective_pacing {
                                HumanTimePacing::DeepThinker => 185,
                                _ => 140,
                            }
                        } else {
                            90
                        }
                    }
                };

                if effective_pacing == HumanTimePacing::RapidBluff && game_ply >= 28 {
                    let h = splitmix64(search_seed ^ (game_ply as u64));
                    if (h % 100) < 45 {
                        mult_pct = 30;
                    } else {
                        mult_pct = 160;
                    }
                }

                let safe_ceil = remaining.saturating_sub(min_thinking_ms).max(10);
                let new_hard = (hard * mult_pct.max(100) / 100).min(safe_ceil).max(10);
                let new_soft = (soft * mult_pct / 100).min(new_hard).max(10);
                soft_limit_ms = Some(new_soft);
                hard_limit_ms = Some(new_hard);
            }
        }

        Self {
            start_ms: now_ms,
            soft_limit_ms,
            hard_limit_ms,
            max_depth,
            max_nodes,
            use_full_time,
            time_scale,
            in_time_trouble,
            pacing_mode: effective_pacing,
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
    pub fn should_stop_between_depths(&self, now_ms: u64, pv_changed: bool, uncertainty_cp: i32) -> bool {
        if let Some(soft) = self.soft_limit_ms {
            let mut effective_soft = soft;
            if !self.use_full_time
                && self.pacing_mode != HumanTimePacing::Off
                && (pv_changed || uncertainty_cp >= 140)
            {
                if let Some(hard) = self.hard_limit_ms {
                    effective_soft = (soft * 175 / 100).min(hard);
                }
            }
            if self.elapsed_ms(now_ms) >= effective_soft {
                return true;
            }
        }
        false
    }

    #[inline]
    pub fn mate_delay_satisfied(&self, now_ms: u64, mate_ply: u8, mate_think_delay: bool) -> bool {
        if !mate_think_delay || mate_ply < 5 {
            return true;
        }
        let Some(hard) = self.hard_limit_ms else {
            return true;
        };
        let target_ms = ((mate_ply as u64 - 3) * 350).min(hard * 80 / 100);
        self.elapsed_ms(now_ms) >= target_ms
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
