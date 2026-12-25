//! Stateful USI protocol handler for KijuEngine (DennoKiju-Type0).

use crate::board::Board;
use crate::search::Searcher;
use crate::time::{GoLimits, TimeManager};
use crate::tt::TranspositionTable;

pub struct UsiEngine {
    board: Board,
    tt: TranspositionTable,
    searcher: Option<Searcher>,
    output: Vec<String>,
    // USI options
    hash_mb: usize,
    min_thinking_ms: u64,
    use_full_time: bool,
    slow_mover_pct: u32,
    depth_limit: u8,
    node_limit: u64,
    resign_threshold: i32,
    pub should_quit: bool,
}

impl Default for UsiEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl UsiEngine {
    pub fn new() -> Self {
        Self {
            board: Board::startpos(),
            tt: TranspositionTable::new(16),
            searcher: None,
            output: Vec::new(),
            hash_mb: 16,
            min_thinking_ms: 150,
            use_full_time: false,
            slow_mover_pct: 100,
            depth_limit: 0,
            node_limit: 0,
            resign_threshold: -3000,
            should_quit: false,
        }
    }

    pub fn drain_output(&mut self) -> Vec<String> {
        std::mem::take(&mut self.output)
    }

    pub fn is_searching(&self) -> bool {
        self.searcher.is_some()
    }

    /// Processes a single USI command line.
    pub fn handle_command(&mut self, line: &str, now_ms: u64) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            return;
        }
        let tokens: Vec<&str> = trimmed.split_whitespace().collect();
        match tokens[0] {
            "usi" => {
                self.output.push("id name DennoKiju-Type0 0.1.0".to_string());
                self.output.push("id author Kiju Project".to_string());
                self.output.push("option name USI_Hash type spin default 16 min 1 max 256".to_string());
                self.output.push("option name MinimumThinkingTime type spin default 150 min 0 max 2000".to_string());
                self.output.push("option name UseFullTime type check default false".to_string());
                self.output.push("option name SlowMover type spin default 100 min 10 max 300".to_string());
                self.output.push("option name DepthLimit type spin default 0 min 0 max 30".to_string());
                self.output.push("option name NodeLimit type spin default 0 min 0 max 10000000".to_string());
                self.output.push("option name ResignThreshold type spin default -3000 min -10000 max 0".to_string());
                self.output.push("usiok".to_string());
            }
            "isready" => {
                self.output.push("readyok".to_string());
            }
            "usinewgame" => {
                self.tt.clear();
            }
            "setoption" => {
                self.handle_setoption(&tokens[1..]);
            }
            "position" => {
                self.searcher = None;
                self.handle_position(&tokens[1..]);
            }
            "go" => {
                self.handle_go(&tokens[1..], now_ms);
            }
            "stop" => {
                if let Some(s) = self.searcher.as_mut() {
                    s.request_stop();
                }
            }
            "perft" => {
                let depth = tokens.get(1).and_then(|s| s.parse::<u32>().ok()).unwrap_or(1);
                let nodes = self.board.perft(depth);
                self.output.push(format!("info string perft {} = {}", depth, nodes));
            }
            "quit" => {
                self.searcher = None;
                self.should_quit = true;
            }
            "gameover" => {
                self.searcher = None;
            }
            _ => {}
        }
    }

    /// Advances active search by up to `max_nodes`. Returns `true` if still searching.
    pub fn step(&mut self, max_nodes: u64, now_ms: u64) -> bool {
        let Some(mut searcher) = self.searcher.take() else {
            return false;
        };
        let done = searcher.step(&mut self.board, &mut self.tt, max_nodes, now_ms);
        self.output.append(&mut searcher.output_lines);
        if !done {
            self.searcher = Some(searcher);
            true
        } else {
            false
        }
    }

    fn handle_setoption(&mut self, tokens: &[&str]) {
        let mut name = String::new();
        let mut value = String::new();
        let mut i = 0;
        while i < tokens.len() {
            if tokens[i] == "name" && i + 1 < tokens.len() {
                i += 1;
                while i < tokens.len() && tokens[i] != "value" {
                    if !name.is_empty() {
                        name.push(' ');
                    }
                    name.push_str(tokens[i]);
                    i += 1;
                }
            } else if tokens[i] == "value" && i + 1 < tokens.len() {
                i += 1;
                value = tokens[i..].join(" ");
                break;
            } else {
                i += 1;
            }
        }

        match name.as_str() {
            "USI_Hash" | "Hash" => {
                if let Ok(mb) = value.parse::<usize>() {
                    self.hash_mb = mb.clamp(1, 256);
                    self.tt.resize_mb(self.hash_mb);
                }
            }
            "MinimumThinkingTime" => {
                if let Ok(ms) = value.parse::<u64>() {
                    self.min_thinking_ms = ms.clamp(0, 2000);
                }
            }
            "UseFullTime" => {
                self.use_full_time = value.eq_ignore_ascii_case("true");
            }
            "SlowMover" => {
                if let Ok(v) = value.parse::<u32>() {
                    self.slow_mover_pct = v.clamp(10, 300);
                }
            }
            "DepthLimit" => {
                if let Ok(d) = value.parse::<u8>() {
                    self.depth_limit = d.min(30);
                }
            }
            "NodeLimit" => {
                if let Ok(n) = value.parse::<u64>() {
                    self.node_limit = n;
                }
            }
            "ResignThreshold" => {
                if let Ok(r) = value.parse::<i32>() {
                    self.resign_threshold = r.clamp(-10000, 0);
                }
            }
            _ => {}
        }
    }

    fn handle_position(&mut self, tokens: &[&str]) {
        if tokens.is_empty() {
            return;
        }
        let moves_idx = tokens.iter().position(|&t| t == "moves");
        let pos_tokens = match moves_idx {
            Some(idx) => &tokens[..idx],
            None => tokens,
        };

        if pos_tokens[0] == "startpos" {
            self.board = Board::startpos();
        } else if pos_tokens[0] == "sfen" && pos_tokens.len() > 1 {
            let sfen_str = pos_tokens[1..].join(" ");
            if let Ok(b) = Board::from_sfen(&sfen_str) {
                self.board = b;
            } else {
                self.output
                    .push(format!("info string invalid sfen: {}", sfen_str));
                return;
            }
        }

        if let Some(idx) = moves_idx {
            for mv_str in &tokens[idx + 1..] {
                if let Some(mv) = self.board.parse_usi_move(mv_str) {
                    self.board.make_move(mv);
                }
            }
        }
    }

    fn handle_go(&mut self, tokens: &[&str], now_ms: u64) {
        let mut limits = GoLimits::default();
        let mut i = 0;
        while i < tokens.len() {
            match tokens[i] {
                "depth" if i + 1 < tokens.len() => {
                    limits.depth = tokens[i + 1].parse::<u8>().ok();
                    i += 2;
                }
                "nodes" if i + 1 < tokens.len() => {
                    limits.nodes = tokens[i + 1].parse::<u64>().ok();
                    i += 2;
                }
                "movetime" if i + 1 < tokens.len() => {
                    limits.movetime_ms = tokens[i + 1].parse::<u64>().ok();
                    i += 2;
                }
                "byoyomi" if i + 1 < tokens.len() => {
                    limits.byoyomi_ms = tokens[i + 1].parse::<u64>().ok();
                    i += 2;
                }
                "btime" if i + 1 < tokens.len() => {
                    limits.btime_ms = tokens[i + 1].parse::<u64>().ok();
                    i += 2;
                }
                "wtime" if i + 1 < tokens.len() => {
                    limits.wtime_ms = tokens[i + 1].parse::<u64>().ok();
                    i += 2;
                }
                "binc" if i + 1 < tokens.len() => {
                    limits.binc_ms = tokens[i + 1].parse::<u64>().ok();
                    i += 2;
                }
                "winc" if i + 1 < tokens.len() => {
                    limits.winc_ms = tokens[i + 1].parse::<u64>().ok();
                    i += 2;
                }
                "infinite" => {
                    limits.infinite = true;
                    i += 1;
                }
                _ => {
                    i += 1;
                }
            }
        }

        if limits.depth.is_none()
            && limits.nodes.is_none()
            && limits.movetime_ms.is_none()
            && limits.byoyomi_ms.is_none()
            && limits.btime_ms.is_none()
            && limits.wtime_ms.is_none()
            && !limits.infinite
        {
            limits.depth = Some(6);
        }

        self.tt.new_search();
        let time_mgr = TimeManager::new(
            &limits,
            self.board.side_to_move(),
            now_ms,
            self.min_thinking_ms,
            self.use_full_time,
            self.slow_mover_pct,
            self.depth_limit,
            self.node_limit,
        );
        self.searcher = Some(Searcher::new(
            &mut self.board,
            time_mgr,
            self.resign_threshold,
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn perft_startpos_matches_known_counts() {
        let mut board = Board::startpos();
        assert_eq!(board.perft(1), 30);
        assert_eq!(board.perft(2), 900);
        assert_eq!(board.perft(3), 25470);
    }

    #[test]
    fn handicap_sfen_white_to_move_searches_valid_move() {
        let mut engine = UsiEngine::new();
        engine.handle_command(
            "position sfen lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1",
            0,
        );
        engine.handle_command("go depth 2", 0);
        while engine.step(10_000, 10) {}
        let out = engine.drain_output();
        let best = out.iter().find(|l| l.starts_with("bestmove ")).unwrap();
        assert_ne!(best, "bestmove resign");
    }

    #[test]
    fn cooperative_step_and_stop_returns_bestmove() {
        let mut engine = UsiEngine::new();
        engine.handle_command("position startpos", 0);
        engine.handle_command("go infinite", 0);
        assert!(engine.step(200, 1));
        engine.handle_command("stop", 2);
        assert!(!engine.step(200, 3));
        let out = engine.drain_output();
        assert!(out.iter().any(|l| l.starts_with("bestmove ")));
    }

    #[test]
    fn use_full_time_extends_soft_limit_to_hard_limit() {
        let mut engine = UsiEngine::new();
        engine.handle_command("setoption name UseFullTime value true", 0);
        engine.handle_command("position startpos", 0);
        engine.handle_command("go movetime 1000", 100);
        // At now_ms = 500 (elapsed 400ms < 850ms), should still be searching
        let still_running = engine.step(500, 500);
        assert!(still_running);
        // At now_ms = 1000 (elapsed 900ms >= 850ms), should stop and emit bestmove
        let still_running_after = engine.step(500, 1000);
        assert!(!still_running_after);
        let out = engine.drain_output();
        assert!(out.iter().any(|l| l.starts_with("bestmove ")));
    }

    #[test]
    fn self_play_16_plies_depth_4_never_corrupts_or_resigns() {
        let mut engine = UsiEngine::new();
        let mut moves: Vec<String> = Vec::new();
        for ply in 0..16 {
            let pos_cmd = if moves.is_empty() {
                "position startpos".to_string()
            } else {
                format!("position startpos moves {}", moves.join(" "))
            };
            engine.handle_command(&pos_cmd, (ply as u64) * 100);
            engine.handle_command("go depth 4", (ply as u64) * 100);
            while engine.step(4000, (ply as u64) * 100 + 10) {}
            let out = engine.drain_output();
            let best_line = out
                .iter()
                .find(|l| l.starts_with("bestmove "))
                .expect("must emit bestmove");
            let mv = best_line.split_whitespace().nth(1).unwrap();
            assert_ne!(mv, "resign", "unexpected resign at ply {}", ply);
            assert_ne!(mv, "win", "unexpected win at ply {}", ply);
            moves.push(mv.to_string());
        }
        assert_eq!(moves.len(), 16);
    }
}
