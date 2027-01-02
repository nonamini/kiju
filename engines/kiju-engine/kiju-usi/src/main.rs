//! Native USI binary for DennoKiju-Type0 (ShogiGUI / ShogiDokoro / Local .exe).

use kiju_core::board::Board;
use kiju_core::book::{extract_book_training_samples, ComputedBookConfig, OpeningBook};
use kiju_core::distill::{parse_usi_info_score_cp, DistillRecord, DistillWriter};
use kiju_core::nnue::{evaluate_match_parallel, EvalMode, KijuNnue};
use kiju_core::profile::{CompiledProfileParams, PlayMode, ProfileSchema};
use kiju_core::search::Searcher;
use kiju_core::sprt::{
    compute_sprt, play_paired_eval_game, SprtConfig, SprtStatus, DIVERSIFIED_OPENING_MOVES,
};
use kiju_core::spsa::{run_spsa_tuning, SpsaConfig};
use kiju_core::testset::run_testset;
use kiju_core::time::{GoLimits, TimeManager};
use kiju_core::tt::TranspositionTable;
use kiju_core::types::{KijuColor, RepetitionStatus};
use kiju_core::UsiEngine;
use std::io::{self, BufRead, BufReader, BufWriter, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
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

struct ExternalUsiProcess {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

impl ExternalUsiProcess {
    fn spawn(exe_path: &str) -> Result<Self, String> {
        Self::spawn_with_options(exe_path, &[])
    }

    fn spawn_with_options(exe_path: &str, options: &[(String, String)]) -> Result<Self, String> {
        let resolved = std::fs::canonicalize(exe_path).unwrap_or_else(|_| PathBuf::from(exe_path));
        let mut cmd = Command::new(&resolved);
        if let Some(dir) = resolved.parent() {
            if !dir.as_os_str().is_empty() && dir.is_dir() {
                cmd.current_dir(dir);
            }
        }
        let mut child = cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed to spawn {}: {}", exe_path, e))?;
        let stdin = child.stdin.take().ok_or("Missing child stdin")?;
        let stdout = BufReader::new(child.stdout.take().ok_or("Missing child stdout")?);
        let mut proc = Self {
            child,
            stdin,
            stdout,
        };
        proc.send("usi")?;
        proc.wait_for("usiok")?;
        for (k, v) in options {
            proc.send(&format!("setoption name {} value {}", k, v))?;
        }
        proc.send("isready")?;
        proc.wait_for("readyok")?;
        proc.send("usinewgame")?;
        Ok(proc)
    }

    fn evaluate_sfen(&mut self, sfen: &str, go_cmd: &str) -> Result<i32, String> {
        self.send(&format!("position sfen {}", sfen))?;
        self.send(go_cmd)?;
        let mut line = String::new();
        let mut last_score: Option<i32> = None;
        loop {
            line.clear();
            let n = self.stdout.read_line(&mut line).map_err(|e| e.to_string())?;
            if n == 0 {
                return Err("EOF waiting for bestmove".to_string());
            }
            let trimmed = line.trim();
            if let Some(cp) = parse_usi_info_score_cp(trimmed) {
                last_score = Some(cp);
            }
            if trimmed.starts_with("bestmove ") {
                return Ok(last_score.unwrap_or(0));
            }
        }
    }

    fn send(&mut self, cmd: &str) -> Result<(), String> {
        writeln!(self.stdin, "{}", cmd).map_err(|e| e.to_string())?;
        self.stdin.flush().map_err(|e| e.to_string())
    }

    fn wait_for(&mut self, expected: &str) -> Result<(), String> {
        let mut line = String::new();
        loop {
            line.clear();
            let n = self.stdout.read_line(&mut line).map_err(|e| e.to_string())?;
            if n == 0 {
                return Err(format!("EOF waiting for {}", expected));
            }
            if line.trim() == expected {
                return Ok(());
            }
        }
    }

    fn search_bestmove(&mut self, moves: &[String], movetime_ms: u64) -> Result<String, String> {
        if moves.is_empty() {
            self.send("position startpos")?;
        } else {
            self.send(&format!("position startpos moves {}", moves.join(" ")))?;
        }
        self.send(&format!("go movetime {}", movetime_ms))?;
        let mut line = String::new();
        loop {
            line.clear();
            let n = self.stdout.read_line(&mut line).map_err(|e| e.to_string())?;
            if n == 0 {
                return Err("EOF waiting for bestmove".to_string());
            }
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("bestmove ") {
                let mv = rest.split_whitespace().next().unwrap_or("resign");
                return Ok(mv.to_string());
            }
        }
    }
}

impl Drop for ExternalUsiProcess {
    fn drop(&mut self) {
        let _ = self.send("quit");
        let _ = self.child.wait();
    }
}

fn load_nnue_or_default(opt_path: Option<&str>) -> KijuNnue {
    if let Some(p) = opt_path {
        if let Ok(bytes) = std::fs::read(p) {
            if let Ok(net) = KijuNnue::from_bytes(&bytes) {
                return net;
            }
        }
    }
    KijuNnue::builtin_default()
}

fn run_sprt_cli(args: &[String]) {
    let mut cand_path: Option<String> = None;
    let mut base_path: Option<String> = None;
    let mut anchor_exe: Option<String> = None;
    let mut max_games: usize = 100;
    let mut depth: u8 = 2;
    let mut threads: usize = 0;
    let mut movetime_ms: u64 = 100;
    let mut eval_mode = EvalMode::Nnue;
    let mut cfg = SprtConfig::default();

    let mut i = 2;
    while i < args.len() {
        match args[i].as_str() {
            "--candidate" => {
                if let Some(v) = args.get(i + 1) {
                    cand_path = Some(v.clone());
                    i += 1;
                }
            }
            "--baseline" => {
                if let Some(v) = args.get(i + 1) {
                    base_path = Some(v.clone());
                    i += 1;
                }
            }
            "--anchor-exe" => {
                if let Some(v) = args.get(i + 1) {
                    anchor_exe = Some(v.clone());
                    i += 1;
                }
            }
            "--games" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                    max_games = v.max(2);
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
            "--movetime" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u64>().ok()) {
                    movetime_ms = v.max(20);
                    i += 1;
                }
            }
            "--eval-mode" => {
                if let Some(v) = args.get(i + 1).and_then(|s| EvalMode::from_str_name(s)) {
                    eval_mode = v;
                    i += 1;
                }
            }
            "--elo0" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<f64>().ok()) {
                    cfg.elo0 = v;
                    i += 1;
                }
            }
            "--elo1" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<f64>().ok()) {
                    cfg.elo1 = v;
                    i += 1;
                }
            }
            "--alpha" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<f64>().ok()) {
                    cfg.alpha = v;
                    i += 1;
                }
            }
            "--beta" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<f64>().ok()) {
                    cfg.beta = v;
                    i += 1;
                }
            }
            _ => {}
        }
        i += 1;
    }

    let cand = Arc::new(load_nnue_or_default(cand_path.as_deref()));
    let mut wins = 0usize;
    let mut losses = 0usize;
    let mut draws = 0usize;

    if let Some(exe) = anchor_exe {
        let mut ext = match ExternalUsiProcess::spawn(&exe) {
            Ok(p) => p,
            Err(e) => {
                eprintln!("{}", e);
                std::process::exit(1);
            }
        };
        let _ = ext.send("setoption name UseBook value false");
        let _ = ext.send(&format!("setoption name EvalMode value {}", eval_mode.as_str()));
        let _ = ext.send("setoption name ResignThreshold value -3000");
        let _ = ext.send("isready");
        let _ = ext.wait_for("readyok");
        let params = CompiledProfileParams::default();
        for g in 0..max_games {
            let pair_idx = g / 2;
            let cand_is_black = g % 2 == 0;
            let mut board = Board::startpos();
            let mut moves_hist: Vec<String> = Vec::new();
            let line = DIVERSIFIED_OPENING_MOVES[pair_idx % DIVERSIFIED_OPENING_MOVES.len()];
            for &m in line {
                if let Some(mv) = board.parse_usi_move(m) {
                    if board.make_move(mv) {
                        moves_hist.push(m.to_string());
                    }
                }
            }
            let mut tt = TranspositionTable::new(1);
            let mut res: Option<f32> = None;
            for ply in 0..160usize {
                let mut legal = Vec::with_capacity(64);
                board.generate_legal_moves(&mut legal);
                if legal.is_empty() {
                    let black_won = board.side_to_move() == KijuColor::White;
                    res = Some(if black_won == cand_is_black { 1.0 } else { 0.0 });
                    break;
                }
                let is_cand = (board.side_to_move() == KijuColor::Black) == cand_is_black;
                let mv_str = if is_cand {
                    let limits = GoLimits {
                        movetime_ms: Some(movetime_ms),
                        ..GoLimits::default()
                    };
                    let tm = TimeManager::new(
                        &limits,
                        board.side_to_move(),
                        0,
                        0,
                        false,
                        100,
                        30,
                        0,
                        None,
                        ply + 4,
                        PlayMode::Normal,
                        params.human_time_pacing,
                        false,
                        g as u64,
                    );
                    let mut searcher = Searcher::new(
                        &mut board,
                        tm,
                        -3000,
                        params.clone(),
                        0,
                        g as u64,
                        1,
                        cand.clone(),
                        eval_mode,
                    );
                    let t0 = Instant::now();
                    while !searcher.step(&mut board, &mut tt, 2048, t0.elapsed().as_millis() as u64) {}
                    let mv = searcher.best_move_result();
                    if mv.is_none() {
                        legal[0].to_usi()
                    } else {
                        mv.to_usi()
                    }
                } else {
                    ext.search_bestmove(&moves_hist, movetime_ms)
                        .unwrap_or_else(|_| "resign".to_string())
                };
                if mv_str == "resign" {
                    res = Some(if is_cand { 0.0 } else { 1.0 });
                    break;
                }
                let Some(mv) = board.parse_usi_move(&mv_str) else {
                    break;
                };
                if !board.make_move(mv) {
                    break;
                }
                moves_hist.push(mv_str);
            }
            match res {
                Some(r) if r > 0.75 => wins += 1,
                Some(r) if r < 0.25 => losses += 1,
                _ => draws += 1,
            }
            let sprt = compute_sprt(wins, losses, draws, cfg);
            println!(
                "[sprt] games={} W={} L={} D={} win_rate={:.3} elo={:.1} (+/-{:.1}) los={:.3} llr={:.3} bounds=[{:.3},{:.3}] status={}",
                sprt.total, sprt.wins, sprt.losses, sprt.draws, sprt.win_rate, sprt.elo_diff, sprt.elo_error_95, sprt.los, sprt.llr, sprt.lower_bound, sprt.upper_bound, sprt.status.as_str()
            );
            if sprt.status != SprtStatus::Running {
                break;
            }
        }
        return;
    }

    let base = Arc::new(load_nnue_or_default(base_path.as_deref()));
    let worker_count = if threads == 0 {
        std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1)
    } else {
        threads
    }
    .clamp(1, 32);

    let batch_size = (worker_count * 2).max(4);
    let mut played = 0usize;
    while played < max_games {
        let batch = batch_size.min(max_games - played);
        let next_idx = AtomicUsize::new(0);
        let bw = AtomicUsize::new(0);
        let bl = AtomicUsize::new(0);
        let bd = AtomicUsize::new(0);

        std::thread::scope(|s| {
            for _ in 0..worker_count {
                let c_ref = &cand;
                let b_ref = &base;
                let n_ref = &next_idx;
                let w_ref = &bw;
                let l_ref = &bl;
                let d_ref = &bd;
                s.spawn(move || loop {
                    let local_i = n_ref.fetch_add(1, Ordering::Relaxed);
                    if local_i >= batch {
                        break;
                    }
                    let g = played + local_i;
                    let r = play_paired_eval_game(
                        c_ref.clone(),
                        b_ref.clone(),
                        g / 2,
                        g % 2 == 0,
                        depth,
                        120,
                        20261231,
                    );
                    if r > 0.75 {
                        w_ref.fetch_add(1, Ordering::Relaxed);
                    } else if r < 0.25 {
                        l_ref.fetch_add(1, Ordering::Relaxed);
                    } else {
                        d_ref.fetch_add(1, Ordering::Relaxed);
                    }
                });
            }
        });

        wins += bw.load(Ordering::Relaxed);
        losses += bl.load(Ordering::Relaxed);
        draws += bd.load(Ordering::Relaxed);
        played += batch;

        let sprt = compute_sprt(wins, losses, draws, cfg);
        println!(
            "[sprt] games={} W={} L={} D={} win_rate={:.3} elo={:.1} (+/-{:.1}) los={:.3} llr={:.3} bounds=[{:.3},{:.3}] status={}",
            sprt.total, sprt.wins, sprt.losses, sprt.draws, sprt.win_rate, sprt.elo_diff, sprt.elo_error_95, sprt.los, sprt.llr, sprt.lower_bound, sprt.upper_bound, sprt.status.as_str()
        );
        if sprt.status != SprtStatus::Running {
            break;
        }
    }
}

fn run_testset_cli(args: &[String]) {
    let mut depth: u8 = 2;
    let mut telemetry_out: Option<String> = None;
    let mut i = 2;
    while i < args.len() {
        match args[i].as_str() {
            "--depth" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u8>().ok()) {
                    depth = v.max(1);
                    i += 1;
                }
            }
            "--telemetry-out" => {
                if let Some(v) = args.get(i + 1) {
                    telemetry_out = Some(v.clone());
                    i += 1;
                }
            }
            _ => {}
        }
        i += 1;
    }

    let nnue = KijuNnue::builtin_default();
    let (summary, telemetries) = run_testset(&nnue, depth);
    for item in &summary.items {
        println!(
            "[testset:item] id={} category={} status={} best_move={} nodes={}",
            item.id,
            item.category,
            if item.passed { "PASS" } else { "FAIL" },
            item.best_move,
            item.nodes
        );
    }
    println!(
        "[testset] solved={}/{} rate={:.1}% total_nodes={} avg_nodes={}",
        summary.solved,
        summary.total,
        summary.solve_rate * 100.0,
        summary.total_nodes,
        summary.avg_nodes
    );

    if let Some(path) = telemetry_out {
        let lines: Vec<String> = telemetries.iter().map(|t| t.to_json_line()).collect();
        if let Err(e) = std::fs::write(&path, lines.join("\n") + "\n") {
            eprintln!("Failed to write telemetry {}: {}", path, e);
            std::process::exit(1);
        }
        println!("[testset] wrote telemetry JSONL to {}", path);
    }
}

fn run_distill_mine_cli(args: &[String]) {
    let mut games: usize = 8;
    let mut shallow_depth: u8 = 2;
    let mut deep_depth: u8 = 4;
    let mut max_samples: usize = 256;
    let mut out_path = String::from("kiju.kiju-nnue");
    let mut tsv_out: Option<String> = None;

    let mut i = 2;
    while i < args.len() {
        match args[i].as_str() {
            "--games" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                    games = v.max(1);
                    i += 1;
                }
            }
            "--shallow" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u8>().ok()) {
                    shallow_depth = v.max(1);
                    i += 1;
                }
            }
            "--deep" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u8>().ok()) {
                    deep_depth = v.max(2);
                    i += 1;
                }
            }
            "--max-samples" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                    max_samples = v.max(16);
                    i += 1;
                }
            }
            "--out" => {
                if let Some(v) = args.get(i + 1) {
                    out_path = v.clone();
                    i += 1;
                }
            }
            "--tsv-out" => {
                if let Some(v) = args.get(i + 1) {
                    tsv_out = Some(v.clone());
                    i += 1;
                }
            }
            _ => {}
        }
        i += 1;
    }

    let mut net = load_nnue_or_default(Some(&out_path));
    let samples = net.mine_surprise_samples(games, shallow_depth, deep_depth, max_samples, 20261231);
    let avg_surprise = if samples.is_empty() {
        0.0
    } else {
        samples.iter().map(|s| s.surprise as f64).sum::<f64>() / samples.len() as f64
    };
    if let Some(tsv_path) = tsv_out {
        let mut lines = Vec::with_capacity(samples.len());
        for s in &samples {
            lines.push(format!("{}\t{}\t{}@{}", s.sfen, s.outcome_black, s.best_move, s.eval_deep));
        }
        let _ = std::fs::write(&tsv_path, lines.join("\n") + "\n");
    }
    let stats = net.train_on_distill_samples(&samples, 0.002);
    if let Err(e) = std::fs::write(&out_path, net.to_bytes()) {
        eprintln!("Failed to write {}: {}", out_path, e);
        std::process::exit(1);
    }
    println!(
        "[distill] samples={} avg_surprise={:.1} final_mse={:.6} wrote={}",
        stats.positions, avg_surprise, stats.final_mse, out_path
    );
}

fn run_gen_distill_cli(args: &[String]) {
    let mut teacher_exe: Option<String> = None;
    let mut teacher_options: Vec<(String, String)> = Vec::new();
    let mut teacher_nodes: Option<u64> = None;
    let mut teacher_depth: Option<u8> = None;
    let mut workers: usize = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(2)
        .clamp(1, 32);
    let mut games: usize = 64;
    let mut max_plies: usize = 120;
    let mut book_path: Option<String> = None;
    let mut out_path = String::from("distill.kiju-dist");
    let mut seed: u64 = 20270103;

    let mut i = 1usize;
    while i < args.len() {
        match args[i].as_str() {
            "--teacher" => {
                if let Some(v) = args.get(i + 1) {
                    teacher_exe = Some(v.clone());
                    i += 1;
                }
            }
            "--teacher-option" => {
                if let Some(v) = args.get(i + 1) {
                    if let Some((k, val)) = v.split_once('=') {
                        teacher_options.push((k.trim().to_string(), val.trim().to_string()));
                    }
                    i += 1;
                }
            }
            "--teacher-nodes" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u64>().ok()) {
                    teacher_nodes = Some(v.max(100));
                    i += 1;
                }
            }
            "--teacher-depth" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u8>().ok()) {
                    teacher_depth = Some(v.clamp(1, 20));
                    i += 1;
                }
            }
            "--workers" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                    workers = v.clamp(1, 32);
                    i += 1;
                }
            }
            "--games" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                    games = v.max(1);
                    i += 1;
                }
            }
            "--max-plies" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                    max_plies = v.clamp(16, 256);
                    i += 1;
                }
            }
            "--book" => {
                if let Some(v) = args.get(i + 1) {
                    book_path = Some(v.clone());
                    i += 1;
                }
            }
            "--out" => {
                if let Some(v) = args.get(i + 1) {
                    out_path = v.clone();
                    i += 1;
                }
            }
            "--seed" => {
                if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u64>().ok()) {
                    seed = v;
                    i += 1;
                }
            }
            _ => {}
        }
        i += 1;
    }

    let out_p = std::path::Path::new(&out_path);
    if let Some(parent) = out_p.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }
    let file = std::fs::File::create(&out_path).unwrap_or_else(|e| {
        eprintln!("Failed to create {}: {}", out_path, e);
        std::process::exit(1);
    });
    let writer = Arc::new(Mutex::new(
        DistillWriter::new(BufWriter::new(file)).unwrap_or_else(|e| {
            eprintln!("Failed to write KIJUDIST header: {}", e);
            std::process::exit(1);
        }),
    ));

    let book = Arc::new(
        book_path
            .as_deref()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .map(|t| OpeningBook::parse_yaneura_db(&t))
            .filter(|b| !b.is_empty())
            .unwrap_or_else(OpeningBook::builtin_default),
    );
    let nnue = Arc::new(KijuNnue::builtin_default());
    let params = CompiledProfileParams::default();

    let teacher_go_cmd = if let Some(n) = teacher_nodes {
        format!("go nodes {}", n)
    } else if let Some(d) = teacher_depth {
        format!("go depth {}", d)
    } else if teacher_exe.is_some() {
        "go nodes 8000".to_string()
    } else {
        "go depth 4".to_string()
    };
    let self_teacher_depth = teacher_depth.unwrap_or(4);
    let self_teacher_nodes = teacher_nodes;

    let next_game = AtomicUsize::new(0);
    let completed_games = AtomicUsize::new(0);
    let worker_count = workers.min(games);
    let t_start = Instant::now();

    const HANDICAP_SFENS: [&str; 3] = [
        "lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1",
        "lnsgkgsnl/7b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1",
        "lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1",
    ];

    std::thread::scope(|s| {
        for wid in 0..worker_count {
            let writer_ref = Arc::clone(&writer);
            let book_ref = Arc::clone(&book);
            let nnue_ref = Arc::clone(&nnue);
            let params_ref = &params;
            let next_ref = &next_game;
            let done_ref = &completed_games;
            let teacher_path = teacher_exe.as_deref();
            let teacher_opts = &teacher_options;
            let go_cmd = &teacher_go_cmd;

            s.spawn(move || {
                let mut ext = teacher_path.map(|exe| {
                    ExternalUsiProcess::spawn_with_options(exe, teacher_opts).unwrap_or_else(|e| {
                        eprintln!("[gen-distill:w{}] {}", wid, e);
                        std::process::exit(1);
                    })
                });
                let tt = TranspositionTable::new(4);

                loop {
                    let g = next_ref.fetch_add(1, Ordering::Relaxed);
                    if g >= games {
                        break;
                    }
                    if let Some(proc) = ext.as_mut() {
                        let _ = proc.send("usinewgame");
                        let _ = proc.send("isready");
                        let _ = proc.wait_for("readyok");
                    }

                    let mut rng = seed ^ ((g as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15));
                    let mut next_rand = || {
                        rng ^= rng << 13;
                        rng ^= rng >> 7;
                        rng ^= rng << 17;
                        rng
                    };

                    let mut board = if g % 8 == 7 {
                        Board::from_sfen(HANDICAP_SFENS[(g / 8) % HANDICAP_SFENS.len()])
                            .unwrap_or_else(|_| Board::startpos())
                    } else {
                        let mut b = Board::startpos();
                        let line = DIVERSIFIED_OPENING_MOVES[g % DIVERSIFIED_OPENING_MOVES.len()];
                        for &m_str in line {
                            if let Some(mv) = b.parse_usi_move(m_str) {
                                let _ = b.make_move(mv);
                            }
                        }
                        for _ in 0..4 {
                            if let Some(entry) = book_ref.select_move(&b, 0, false, next_rand()) {
                                if let Some(mv) = b.parse_usi_move(&entry.best_move) {
                                    let _ = b.make_move(mv);
                                    continue;
                                }
                            }
                            break;
                        }
                        b
                    };

                    let mut snapshots: Vec<(Board, i32, u16)> = Vec::new();
                    let mut outcome_black = 0.5f32;
                    let mut adjudicate_streak = 0i32;

                    for ply in 0..max_plies {
                        if board.can_declare_impasse_win() {
                            outcome_black = if board.side_to_move() == KijuColor::Black {
                                1.0
                            } else {
                                0.0
                            };
                            break;
                        }
                        match board.check_repetition() {
                            RepetitionStatus::Draw => {
                                outcome_black = 0.5;
                                break;
                            }
                            RepetitionStatus::PerpetualCheckWin => {
                                outcome_black = if board.side_to_move() == KijuColor::Black {
                                    1.0
                                } else {
                                    0.0
                                };
                                break;
                            }
                            RepetitionStatus::PerpetualCheckLoss => {
                                outcome_black = if board.side_to_move() == KijuColor::Black {
                                    0.0
                                } else {
                                    1.0
                                };
                                break;
                            }
                            RepetitionStatus::None => {}
                        }

                        let mut legal = Vec::with_capacity(64);
                        board.generate_legal_moves(&mut legal);
                        if legal.is_empty() {
                            outcome_black = if board.side_to_move() == KijuColor::White {
                                1.0
                            } else {
                                0.0
                            };
                            break;
                        }

                        let shallow_limits = GoLimits {
                            depth: Some(2),
                            ..GoLimits::default()
                        };
                        let tm = TimeManager::new(
                            &shallow_limits,
                            board.side_to_move(),
                            0,
                            0,
                            false,
                            100,
                            2,
                            0,
                            None,
                            ply + 6,
                            PlayMode::Normal,
                            params_ref.human_time_pacing,
                            false,
                            next_rand(),
                        );
                        let mut shallow_s = Searcher::new(
                            &mut board,
                            tm,
                            -8000,
                            params_ref.clone(),
                            0,
                            next_rand(),
                            1,
                            Arc::clone(&nnue_ref),
                            EvalMode::Hybrid,
                        );
                        while !shallow_s.step(&mut board, &tt, 2048, 0) {}
                        let best_mv = shallow_s.best_move_result();
                        let shallow_cp = shallow_s.best_score_result();

                        if !board.in_check() && ply >= 4 {
                            if let Some(proc) = ext.as_mut() {
                                if ply % 2 == 0 {
                                    if let Ok(teacher_cp) =
                                        proc.evaluate_sfen(&board.to_normalized_sfen(), go_cmd)
                                    {
                                        snapshots.push((board.clone(), teacher_cp, ply as u16));
                                    }
                                }
                            } else {
                                let deep_limits = GoLimits {
                                    depth: if self_teacher_nodes.is_none() {
                                        Some(self_teacher_depth)
                                    } else {
                                        None
                                    },
                                    nodes: self_teacher_nodes,
                                    ..GoLimits::default()
                                };
                                let dtm = TimeManager::new(
                                    &deep_limits,
                                    board.side_to_move(),
                                    0,
                                    0,
                                    false,
                                    100,
                                    self_teacher_depth,
                                    self_teacher_nodes.unwrap_or(0),
                                    None,
                                    ply + 6,
                                    PlayMode::Normal,
                                    params_ref.human_time_pacing,
                                    false,
                                    next_rand(),
                                );
                                let mut deep_s = Searcher::new(
                                    &mut board,
                                    dtm,
                                    -8000,
                                    params_ref.clone(),
                                    0,
                                    next_rand(),
                                    1,
                                    Arc::clone(&nnue_ref),
                                    EvalMode::Hybrid,
                                );
                                while !deep_s.step(&mut board, &tt, 4096, 0) {}
                                let deep_cp = deep_s.best_score_result();
                                if (deep_cp - shallow_cp).abs() >= 40 || ply % 3 == 0 {
                                    snapshots.push((board.clone(), deep_cp, ply as u16));
                                }
                            }
                        }

                        let score_black = if board.side_to_move() == KijuColor::Black {
                            shallow_cp
                        } else {
                            -shallow_cp
                        };
                        if score_black >= 2800 {
                            adjudicate_streak = if adjudicate_streak > 0 { adjudicate_streak + 1 } else { 1 };
                        } else if score_black <= -2800 {
                            adjudicate_streak = if adjudicate_streak < 0 { adjudicate_streak - 1 } else { -1 };
                        } else {
                            adjudicate_streak = 0;
                        }
                        if adjudicate_streak >= 2 {
                            outcome_black = 1.0;
                            break;
                        } else if adjudicate_streak <= -2 {
                            outcome_black = 0.0;
                            break;
                        }

                        let chosen_mv = if !board.in_check() && ply < 70 && (next_rand() % 10) == 0 {
                            legal[(next_rand() as usize) % legal.len()]
                        } else if best_mv.is_none() {
                            legal[0]
                        } else {
                            best_mv
                        };
                        if !board.make_move(chosen_mv) {
                            break;
                        }
                    }

                    let mut records = Vec::with_capacity(snapshots.len());
                    for (snap_b, t_cp, p) in &snapshots {
                        records.push(DistillRecord::from_board(
                            snap_b,
                            params_ref,
                            *t_cp,
                            outcome_black,
                            *p,
                        ));
                    }

                    let total_written = {
                        let mut guard = writer_ref.lock().unwrap();
                        for rec in &records {
                            if let Err(e) = guard.write_record(rec) {
                                eprintln!("[gen-distill] write error: {}", e);
                                break;
                            }
                        }
                        let _ = guard.flush();
                        guard.records_written()
                    };

                    let done = done_ref.fetch_add(1, Ordering::Relaxed) + 1;
                    if done == games || done % 4 == 0 {
                        println!(
                            "[gen-distill] games={}/{} records={} elapsed={:.1}s",
                            done,
                            games,
                            total_written,
                            t_start.elapsed().as_secs_f32()
                        );
                    }
                }
            });
        }
    });
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--gen-distill") {
        run_gen_distill_cli(&args);
        return;
    }
    if args.get(1).map(|s| s.as_str()) == Some("--distill-mine") {
        run_distill_mine_cli(&args);
        return;
    }
    if args.get(1).map(|s| s.as_str()) == Some("--validate-profile") {
        let Some(path) = args.get(2) else {
            eprintln!("Usage: DennoKiju-Type0 --validate-profile <path.json>");
            std::process::exit(1);
        };
        let content = match std::fs::read_to_string(path) {
            Ok(c) => c,
            Err(e) => {
                eprintln!("Failed to read {}: {}", path, e);
                std::process::exit(1);
            }
        };
        let schema = match ProfileSchema::from_json_str(&content) {
            Ok(s) => s,
            Err(e) => {
                eprintln!("{}", e);
                std::process::exit(1);
            }
        };
        match schema.validate() {
            Ok(()) => {
                println!("OK: {} ({})", schema.name, schema.id);
                return;
            }
            Err(errs) => {
                for err in errs {
                    eprintln!("Validation error: {}", err);
                }
                std::process::exit(1);
            }
        }
    }
    if args.get(1).map(|s| s.as_str()) == Some("--testset") {
        run_testset_cli(&args);
        return;
    }
    if matches!(args.get(1).map(|s| s.as_str()), Some("--match-sprt" | "--sprt")) {
        run_sprt_cli(&args);
        return;
    }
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

    if args.iter().any(|a| a == "--spsa-tune") {
        let mut cfg = SpsaConfig::default();
        let mut profile_path: Option<String> = None;
        let mut nnue_path: Option<String> = None;
        let mut out_path = String::from("tuned.kiju-profile.json");
        let mut i = 1usize;
        while i < args.len() {
            match args[i].as_str() {
                "--iterations" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        cfg.iterations = v.max(1);
                        i += 1;
                    }
                }
                "--pairs" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        cfg.pairs_per_iter = v.max(1);
                        i += 1;
                    }
                }
                "--depth" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<i8>().ok()) {
                        cfg.depth = v.max(1);
                        i += 1;
                    }
                }
                "--max-plies" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        cfg.max_plies = v.max(10);
                        i += 1;
                    }
                }
                "--threads" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        cfg.threads = v.max(1);
                        i += 1;
                    }
                }
                "--seed" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u64>().ok()) {
                        cfg.seed = v;
                        i += 1;
                    }
                }
                "--profile" => {
                    if let Some(v) = args.get(i + 1) {
                        profile_path = Some(v.clone());
                        i += 1;
                    }
                }
                "--nnue" => {
                    if let Some(v) = args.get(i + 1) {
                        nnue_path = Some(v.clone());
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

        let base = if let Some(path) = profile_path {
            let text = std::fs::read_to_string(&path).unwrap_or_else(|e| {
                eprintln!("Failed to read {}: {}", path, e);
                std::process::exit(1);
            });
            ProfileSchema::from_json_str(&text).unwrap_or_else(|e| {
                eprintln!("Invalid profile {}: {}", path, e);
                std::process::exit(1);
            })
        } else {
            ProfileSchema::default()
        };

        let nnue = nnue_path.and_then(|p| {
            std::fs::read(&p)
                .ok()
                .and_then(|b| KijuNnue::from_bytes(&b).ok())
                .map(Arc::new)
        });

        let report = run_spsa_tuning(&base, nnue, cfg);
        for log in &report.history {
            println!(
                "[spsa] iter={}/{} w={} l={} d={} win_rate={:.3} c_k={:.3} a_k={:.3}",
                log.iter,
                cfg.iterations,
                log.wins,
                log.losses,
                log.draws,
                log.win_rate,
                log.c_k,
                log.a_k
            );
        }
        let json = report.best_profile.to_json_pretty().unwrap_or_else(|e| {
            eprintln!("{}", e);
            std::process::exit(1);
        });
        if let Err(err) = std::fs::write(&out_path, json) {
            eprintln!("Failed to write {}: {}", out_path, err);
            std::process::exit(1);
        }
        println!("[spsa] saved tuned profile to {}", out_path);
        return;
    }

    if args.iter().any(|a| a == "--build-book") {
        let mut cfg = ComputedBookConfig::default();
        let mut profile_path: Option<String> = None;
        let mut nnue_path: Option<String> = None;
        let mut out_path = String::from("computed_book.db");
        let mut i = 1usize;
        while i < args.len() {
            match args[i].as_str() {
                "--max-ply" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        cfg.max_ply = v.max(1);
                        i += 1;
                    }
                }
                "--branching" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        cfg.branching_factor = v.clamp(1, 5);
                        i += 1;
                    }
                }
                "--depth" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<i8>().ok()) {
                        cfg.depth = v.max(1);
                        i += 1;
                    }
                }
                "--max-nodes" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        cfg.max_nodes = v.max(1);
                        i += 1;
                    }
                }
                "--profile" => {
                    if let Some(v) = args.get(i + 1) {
                        profile_path = Some(v.clone());
                        i += 1;
                    }
                }
                "--nnue" => {
                    if let Some(v) = args.get(i + 1) {
                        nnue_path = Some(v.clone());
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

        let profile = if let Some(path) = profile_path {
            let text = std::fs::read_to_string(&path).unwrap_or_else(|e| {
                eprintln!("Failed to read {}: {}", path, e);
                std::process::exit(1);
            });
            ProfileSchema::from_json_str(&text).unwrap_or_else(|e| {
                eprintln!("Invalid profile {}: {}", path, e);
                std::process::exit(1);
            })
        } else {
            ProfileSchema::default()
        };

        let nnue = nnue_path.and_then(|p| {
            std::fs::read(&p)
                .ok()
                .and_then(|b| KijuNnue::from_bytes(&b).ok())
                .map(Arc::new)
        });

        let book = OpeningBook::build_computed_book(&Board::startpos(), nnue, &profile, cfg);
        let db_text = book.to_yaneura_db();
        if let Err(err) = std::fs::write(&out_path, db_text) {
            eprintln!("Failed to write {}: {}", out_path, err);
            std::process::exit(1);
        }
        println!(
            "[build-book] positions={} saved to {}",
            book.len(),
            out_path
        );
        return;
    }

    if args.iter().any(|a| a == "--train-book") {
        let mut book_path: Option<String> = None;
        let mut nnue_path: Option<String> = None;
        let mut out_path = String::from("book_trained.kiju-nnue");
        let mut max_samples = 100_000usize;
        let mut min_depth = 1u8;
        let mut score_clip = 3000i32;
        let mut epochs = 3usize;
        let mut lr = 0.002f32;
        let mut i = 1usize;
        while i < args.len() {
            match args[i].as_str() {
                "--train-book" => {
                    if let Some(v) = args.get(i + 1) {
                        if !v.starts_with("--") {
                            book_path = Some(v.clone());
                            i += 1;
                        }
                    }
                }
                "--nnue" => {
                    if let Some(v) = args.get(i + 1) {
                        nnue_path = Some(v.clone());
                        i += 1;
                    }
                }
                "--out" => {
                    if let Some(v) = args.get(i + 1) {
                        out_path = v.clone();
                        i += 1;
                    }
                }
                "--max-samples" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        max_samples = v;
                        i += 1;
                    }
                }
                "--min-depth" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u8>().ok()) {
                        min_depth = v;
                        i += 1;
                    }
                }
                "--score-clip" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<i32>().ok()) {
                        score_clip = v.max(100);
                        i += 1;
                    }
                }
                "--epochs" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        epochs = v.max(1);
                        i += 1;
                    }
                }
                "--lr" => {
                    if let Some(v) = args.get(i + 1).and_then(|s| s.parse::<f32>().ok()) {
                        lr = v.max(1e-5);
                        i += 1;
                    }
                }
                _ => {}
            }
            i += 1;
        }

        let Some(db_path) = book_path else {
            eprintln!("Usage: kiju-usi --train-book <path.db> [--nnue <base.kiju-nnue>] [--out <out.kiju-nnue>] [--max-samples N] [--min-depth D] [--score-clip S] [--epochs E] [--lr F]");
            std::process::exit(1);
        };
        let file = std::fs::File::open(&db_path).unwrap_or_else(|e| {
            eprintln!("Failed to open {}: {}", db_path, e);
            std::process::exit(1);
        });
        let samples = extract_book_training_samples(
            BufReader::new(file),
            max_samples,
            min_depth,
            score_clip,
        );
        if samples.is_empty() {
            eprintln!("No training samples extracted from {}", db_path);
            std::process::exit(1);
        }

        let mut nnue = nnue_path
            .and_then(|p| std::fs::read(&p).ok())
            .and_then(|b| KijuNnue::from_bytes(&b).ok())
            .unwrap_or_else(KijuNnue::builtin_default);

        for ep in 1..=epochs {
            let stats = nnue.train_on_distill_samples(&samples, lr);
            println!(
                "[train-book] epoch={}/{} samples={} mse={:.6}",
                ep,
                epochs,
                samples.len(),
                stats.final_mse
            );
        }
        if let Err(err) = std::fs::write(&out_path, nnue.to_bytes()) {
            eprintln!("Failed to write {}: {}", out_path, err);
            std::process::exit(1);
        }
        println!("[train-book] saved {}", out_path);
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
