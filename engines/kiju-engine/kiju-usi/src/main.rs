//! Native USI binary for DennoKiju-Type0 (ShogiGUI / ShogiDokoro / Local .exe).

use kiju_core::nnue::{evaluate_match_parallel, KijuNnue};
use kiju_core::UsiEngine;
use std::io::{self, BufRead, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};

fn scan_profiles_dir(engine: &mut UsiEngine) {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            dirs.push(parent.join("profiles"));
        }
    }
    dirs.push(PathBuf::from("profiles"));

    for dir in dirs {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) == Some("json") {
                if let Ok(content) = std::fs::read_to_string(&path) {
                    let _ = engine.register_external_profile(&content);
                }
            }
        }
    }
}

fn auto_load_default_book(engine: &mut UsiEngine) {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            candidates.push(parent.join("standard_book.db"));
            candidates.push(parent.join("book.db"));
        }
    }
    candidates.push(PathBuf::from("standard_book.db"));
    candidates.push(PathBuf::from("book.db"));

    for path in candidates {
        if path.is_file() {
            if let Ok(content) = std::fs::read_to_string(&path) {
                if engine.load_book_data(&content) > 0 {
                    break;
                }
            }
        }
    }
}

fn auto_load_default_nnue(engine: &mut UsiEngine) {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            candidates.push(parent.join("kiju.kiju-nnue"));
            candidates.push(parent.join("kiju.nnue"));
            candidates.push(parent.join("default.kiju-nnue"));
        }
    }
    candidates.push(PathBuf::from("kiju.kiju-nnue"));
    candidates.push(PathBuf::from("kiju.nnue"));
    candidates.push(PathBuf::from("default.kiju-nnue"));

    for path in candidates {
        if path.is_file() {
            if let Ok(bytes) = std::fs::read(&path) {
                if engine.load_nnue_bytes(&bytes).is_ok() {
                    break;
                }
            }
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(|s| s.as_str()) == Some("--train-selfplay") {
        let out_path = args.get(2).map(|s| s.as_str()).unwrap_or("default.kiju-nnue");
        let games = args.get(3).and_then(|s| s.parse::<usize>().ok()).unwrap_or(8);
        let depth = args.get(4).and_then(|s| s.parse::<u8>().ok()).unwrap_or(2);
        let mut net = KijuNnue::builtin_default();
        let stats = net.train_selfplay(games, depth, 1.0, 20261226);
        let bytes = net.to_bytes();
        if let Err(err) = std::fs::write(out_path, &bytes) {
            eprintln!("Failed to write {}: {}", out_path, err);
            std::process::exit(1);
        }
        println!(
            "Trained {} games ({} positions), final_mse={:.6}, wrote {} ({} bytes)",
            stats.games,
            stats.positions,
            stats.final_mse,
            out_path,
            bytes.len()
        );
        return;
    }

    if args.get(1).map(|s| s.as_str()) == Some("--selfplay-loop") {
        let mut generations: usize = 3;
        let mut games: usize = 12;
        let mut eval_games: usize = 8;
        let mut depth: u8 = 2;
        let mut threads: usize = 0;
        let mut threshold: f32 = 0.52;
        let mut out_path = String::from("kiju.kiju-nnue");

        let mut i = 2;
        while i < args.len() {
            match args[i].as_str() {
                "--generations" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        generations = v.max(1);
                        i += 1;
                    }
                }
                "--games" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        games = v.max(1);
                        i += 1;
                    }
                }
                "--eval-games" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        eval_games = v.max(1);
                        i += 1;
                    }
                }
                "--depth" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u8>().ok()) {
                        depth = v.max(1);
                        i += 1;
                    }
                }
                "--threads" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        threads = v;
                        i += 1;
                    }
                }
                "--threshold" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<f32>().ok()) {
                        threshold = v.clamp(0.0, 1.0);
                        i += 1;
                    }
                }
                "--out" => {
                    if let Some(v) = args.get(i + 1) {
                        out_path = v.clone();
                        i += 1;
                    }
                }
                _ => {}
            }
            i += 1;
        }

        let mut best = if let Ok(bytes) = std::fs::read(&out_path) {
            KijuNnue::from_bytes(&bytes).unwrap_or_else(|_| KijuNnue::builtin_default())
        } else {
            KijuNnue::builtin_default()
        };

        for gen_idx in 1..=generations {
            let seed = 20261227u64 ^ ((gen_idx as u64) * 0x9E37_79B9_7F4A_7C15);
            let mut candidate = best.clone();
            let stats = candidate.train_selfplay(games, depth, 0.25, seed);
            let summary = evaluate_match_parallel(
                &candidate,
                &best,
                eval_games,
                depth,
                120,
                seed ^ 0x5555,
                threads,
            );
            let promoted = summary.win_rate >= threshold;
            println!(
                "[selfplay-loop] gen={}/{} train_games={} pos={} mse={:.6} wins={} losses={} draws={} win_rate={:.2} -> {}",
                gen_idx,
                generations,
                stats.games,
                stats.positions,
                stats.final_mse,
                summary.wins,
                summary.losses,
                summary.draws,
                summary.win_rate,
                if promoted { "PROMOTED" } else { "REJECTED" }
            );
            if promoted {
                best = candidate;
                if let Err(err) = std::fs::write(&out_path, best.to_bytes()) {
                    eprintln!("Failed to write {}: {}", out_path, err);
                    std::process::exit(1);
                }
            }
        }
        return;
    }

    let start_time = Instant::now();
    let (tx, rx) = mpsc::channel::<String>();
    let stop_flag = Arc::new(AtomicBool::new(false));
    let stop_flag_reader = Arc::clone(&stop_flag);

    std::thread::spawn(move || {
        let stdin = io::stdin();
        for line_res in stdin.lock().lines() {
            match line_res {
                Ok(line) => {
                    let trimmed = line.trim();
                    if trimmed == "stop" || trimmed == "quit" {
                        stop_flag_reader.store(true, Ordering::SeqCst);
                    }
                    let is_quit = trimmed == "quit";
                    if tx.send(line).is_err() || is_quit {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });

    let mut engine = UsiEngine::new();
    engine.set_file_loader(|path| std::fs::read_to_string(path).map_err(|e| e.to_string()));
    engine.set_binary_file_loader(|path| std::fs::read(path).map_err(|e| e.to_string()));
    scan_profiles_dir(&mut engine);
    auto_load_default_book(&mut engine);
    auto_load_default_nnue(&mut engine);
    let mut stdout = io::stdout().lock();

    loop {
        while let Ok(line) = rx.try_recv() {
            let now_ms = start_time.elapsed().as_millis() as u64;
            engine.handle_command(&line, now_ms);
            for out in engine.drain_output() {
                let _ = writeln!(stdout, "{}", out);
            }
            let _ = stdout.flush();
            if engine.should_quit {
                return;
            }
        }

        if engine.is_searching() {
            if stop_flag.swap(false, Ordering::SeqCst) {
                let now_ms = start_time.elapsed().as_millis() as u64;
                engine.handle_command("stop", now_ms);
            }
            let now_ms = start_time.elapsed().as_millis() as u64;
            engine.step(4000, now_ms);
            for out in engine.drain_output() {
                let _ = writeln!(stdout, "{}", out);
            }
            let _ = stdout.flush();
        } else {
            match rx.recv_timeout(Duration::from_millis(50)) {
                Ok(line) => {
                    let now_ms = start_time.elapsed().as_millis() as u64;
                    engine.handle_command(&line, now_ms);
                    for out in engine.drain_output() {
                        let _ = writeln!(stdout, "{}", out);
                    }
                    let _ = stdout.flush();
                    if engine.should_quit {
                        return;
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
    }
}
