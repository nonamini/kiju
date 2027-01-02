//! Lazy SMP multi-threaded search runner (native targets only; no-op stub on wasm32).

#[cfg(not(target_arch = "wasm32"))]
mod native {
    use crate::board::Board;
    use crate::nnue::{EvalMode, KijuNnue};
    use crate::profile::{CompiledProfileParams, HumanTimePacing, PlayMode};
    use crate::search::Searcher;
    use crate::time::{GoLimits, TimeManager};
    use crate::tt::TranspositionTable;
    use crate::types::KijuMove;
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::Arc;
    use std::thread::JoinHandle;
    use std::time::Instant;

    pub struct SmpHelperGroup {
        stop_flag: Arc<AtomicBool>,
        shared_nodes: Arc<AtomicU64>,
        handles: Vec<JoinHandle<()>>,
    }

    impl SmpHelperGroup {
        #[allow(clippy::too_many_arguments)]
        pub fn spawn(
            num_helpers: usize,
            board: &Board,
            tt: Arc<TranspositionTable>,
            nnue: Arc<KijuNnue>,
            eval_mode: EvalMode,
            base_params: &CompiledProfileParams,
            handicap_baseline_black_cp: i32,
            search_counter: u64,
            depth_limit: u8,
            stop_flag: Arc<AtomicBool>,
            shared_nodes: Arc<AtomicU64>,
        ) -> Self {
            let mut helper_params = base_params.clone();
            helper_params.play_mode = PlayMode::Normal;
            helper_params.mate_think_delay = false;
            helper_params.human_time_pacing = HumanTimePacing::Off;

            let mut handles = Vec::with_capacity(num_helpers);
            for idx in 0..num_helpers {
                let helper_id = idx + 1;
                let mut b = board.clone();
                let tt_ref = Arc::clone(&tt);
                let nnue_ref = Arc::clone(&nnue);
                let params_ref = helper_params.clone();
                let stop_ref = Arc::clone(&stop_flag);
                let nodes_ref = Arc::clone(&shared_nodes);

                let handle = std::thread::spawn(move || {
                    let start = Instant::now();
                    let limits = GoLimits {
                        infinite: true,
                        depth: if depth_limit > 0 { Some(depth_limit) } else { None },
                        ..GoLimits::default()
                    };
                    let time_mgr = TimeManager::new(
                        &limits,
                        b.side_to_move(),
                        0,
                        0,
                        true,
                        100,
                        depth_limit,
                        0,
                        None,
                        0,
                        PlayMode::Normal,
                        HumanTimePacing::Off,
                        false,
                        search_counter.wrapping_add(helper_id as u64),
                    );
                    let mut searcher = Searcher::new(
                        &mut b,
                        time_mgr,
                        -30000,
                        params_ref,
                        handicap_baseline_black_cp,
                        search_counter,
                        1,
                        nnue_ref,
                        eval_mode,
                    );
                    searcher.configure_smp_helper(helper_id, nodes_ref, Arc::clone(&stop_ref));
                    while !stop_ref.load(Ordering::Relaxed) {
                        let elapsed_ms = start.elapsed().as_millis() as u64;
                        if searcher.step(&mut b, &tt_ref, 2048, elapsed_ms) {
                            break;
                        }
                    }
                    searcher.flush_shared_nodes();
                });
                handles.push(handle);
            }

            Self {
                stop_flag,
                shared_nodes,
                handles,
            }
        }

        pub fn request_stop(&self) {
            self.stop_flag.store(true, Ordering::Release);
        }

        pub fn shared_nodes(&self) -> u64 {
            self.shared_nodes.load(Ordering::Relaxed)
        }

        pub fn stop_and_join(&mut self) {
            self.stop_flag.store(true, Ordering::Release);
            for h in self.handles.drain(..) {
                let _ = h.join();
            }
        }
    }

    impl Drop for SmpHelperGroup {
        fn drop(&mut self) {
            self.stop_and_join();
        }
    }

    /// Runs a synchronous Lazy SMP search using `std::thread::scope` (borrowing `tt` directly).
    #[allow(clippy::too_many_arguments)]
    pub fn run_lazy_smp_search(
        board: &Board,
        tt: &TranspositionTable,
        nnue: &Arc<KijuNnue>,
        eval_mode: EvalMode,
        params: &CompiledProfileParams,
        limits: &GoLimits,
        depth_limit: u8,
        threads: usize,
    ) -> (KijuMove, i32, u64, Vec<String>) {
        let num_threads = threads.clamp(1, 64);
        let shared_nodes = Arc::new(AtomicU64::new(0));
        let stop_flag = Arc::new(AtomicBool::new(false));
        let start = Instant::now();

        let mut helper_params = params.clone();
        helper_params.play_mode = PlayMode::Normal;
        helper_params.mate_think_delay = false;
        helper_params.human_time_pacing = HumanTimePacing::Off;

        let mut best_mv = KijuMove::NONE;
        let mut best_score = 0;
        let mut out_lines = Vec::new();

        std::thread::scope(|s| {
            for idx in 0..(num_threads - 1) {
                let helper_id = idx + 1;
                let mut hb = board.clone();
                let h_params = helper_params.clone();
                let h_stop = Arc::clone(&stop_flag);
                let h_nodes = Arc::clone(&shared_nodes);
                s.spawn(move || {
                    let h_limits = GoLimits {
                        infinite: true,
                        depth: if depth_limit > 0 { Some(depth_limit) } else { None },
                        ..GoLimits::default()
                    };
                    let time_mgr = TimeManager::new(
                        &h_limits,
                        hb.side_to_move(),
                        0,
                        0,
                        true,
                        100,
                        depth_limit,
                        0,
                        None,
                        0,
                        PlayMode::Normal,
                        HumanTimePacing::Off,
                        false,
                        helper_id as u64,
                    );
                    let mut searcher = Searcher::new(
                        &mut hb,
                        time_mgr,
                        -30000,
                        h_params,
                        0,
                        1,
                        1,
                        Arc::clone(nnue),
                        eval_mode,
                    );
                    searcher.configure_smp_helper(helper_id, h_nodes, Arc::clone(&h_stop));
                    while !h_stop.load(Ordering::Relaxed) {
                        let elapsed_ms = start.elapsed().as_millis() as u64;
                        if searcher.step(&mut hb, tt, 2048, elapsed_ms) {
                            break;
                        }
                    }
                    searcher.flush_shared_nodes();
                });
            }

            let mut mb = board.clone();
            let time_mgr = TimeManager::new(
                limits,
                mb.side_to_move(),
                0,
                0,
                false,
                100,
                depth_limit,
                0,
                None,
                0,
                params.play_mode,
                params.human_time_pacing,
                false,
                1,
            );
            let mut main_searcher = Searcher::new(
                &mut mb,
                time_mgr,
                -8000,
                params.clone(),
                0,
                1,
                1,
                Arc::clone(nnue),
                eval_mode,
            );
            if num_threads > 1 {
                main_searcher.attach_smp_main(Arc::clone(&shared_nodes), Arc::clone(&stop_flag));
            }
            loop {
                let elapsed_ms = start.elapsed().as_millis() as u64;
                if main_searcher.step(&mut mb, tt, 2048, elapsed_ms) {
                    break;
                }
            }
            stop_flag.store(true, Ordering::Release);
            main_searcher.flush_shared_nodes();
            best_mv = main_searcher.best_move_result();
            best_score = main_searcher.best_score_result();
            out_lines = std::mem::take(&mut main_searcher.output_lines);
        });

        let total_nodes = shared_nodes.load(Ordering::Relaxed);
        (best_mv, best_score, total_nodes, out_lines)
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub use native::{run_lazy_smp_search, SmpHelperGroup};

#[cfg(target_arch = "wasm32")]
pub struct SmpHelperGroup;

#[cfg(target_arch = "wasm32")]
impl SmpHelperGroup {
    pub fn request_stop(&self) {}
    pub fn stop_and_join(&mut self) {}
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use crate::board::Board;
    use crate::nnue::{EvalMode, KijuNnue};
    use crate::profile::CompiledProfileParams;
    use crate::time::GoLimits;
    use crate::tt::TranspositionTable;
    use std::sync::atomic::{AtomicBool, AtomicU64};
    use std::sync::Arc;
    use std::time::Instant;

    #[test]
    fn lazy_smp_4threads_outscales_1thread_nps() {
        let board = Board::from_sfen(
            "lnsgk1snl/1r4gb1/p1pppp1pp/1p4p2/7P1/2P6/PP1PPPP1P/1BG4R1/LNS1KGSNL b - 1",
        )
        .expect("valid midgame sfen");
        let nnue = Arc::new(KijuNnue::builtin_default());
        let params = CompiledProfileParams::default();
        let limits = GoLimits {
            movetime_ms: Some(400),
            ..GoLimits::default()
        };

        let mut best_ratio = 0.0f64;
        for _attempt in 0..2 {
            let tt1 = TranspositionTable::new(16);
            let (_, _, nodes_1, _) = run_lazy_smp_search(
                &board,
                &tt1,
                &nnue,
                EvalMode::Hybrid,
                &params,
                &limits,
                0,
                1,
            );
            let tt4 = TranspositionTable::new(16);
            let (_, _, nodes_4, _) = run_lazy_smp_search(
                &board,
                &tt4,
                &nnue,
                EvalMode::Hybrid,
                &params,
                &limits,
                0,
                4,
            );
            let ratio = (nodes_4 as f64) / (nodes_1.max(1) as f64);
            if ratio > best_ratio {
                best_ratio = ratio;
            }
            if best_ratio >= 2.5 {
                break;
            }
        }
        assert!(
            best_ratio >= 2.5,
            "expected 4-thread Lazy SMP NPS >= 2.5x 1-thread, got {:.2}x",
            best_ratio
        );
    }

    #[test]
    fn lazy_smp_stops_within_50ms_without_hanging() {
        let board = Board::startpos();
        let tt = Arc::new(TranspositionTable::new(8));
        let nnue = Arc::new(KijuNnue::builtin_default());
        let params = CompiledProfileParams::default();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let shared_nodes = Arc::new(AtomicU64::new(0));

        let mut helpers = SmpHelperGroup::spawn(
            3,
            &board,
            Arc::clone(&tt),
            Arc::clone(&nnue),
            EvalMode::Hybrid,
            &params,
            0,
            1,
            0,
            Arc::clone(&stop_flag),
            Arc::clone(&shared_nodes),
        );
        std::thread::sleep(std::time::Duration::from_millis(20));
        let t0 = Instant::now();
        helpers.request_stop();
        helpers.stop_and_join();
        let elapsed_ms = t0.elapsed().as_millis();
        assert!(
            elapsed_ms < 50,
            "expected Lazy SMP stop+join < 50ms, took {}ms",
            elapsed_ms
        );
    }
}
