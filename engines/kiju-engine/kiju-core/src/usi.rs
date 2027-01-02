//! Stateful USI protocol handler for KijuEngine (DennoKiju-Type0).

use crate::board::Board;
use crate::book::OpeningBook;
use crate::eval::{evaluate_breakdown, evaluate_with_params};
use crate::nnue::{EvalMode, KijuNnue};
use crate::profile::{
    CompiledProfileParams, HumanTimePacing, PlayMode, ProfileSchema, StyleArchetype,
};
use crate::search::Searcher;
use crate::smp::SmpHelperGroup;
use crate::time::{GoLimits, TimeManager};
use crate::tt::TranspositionTable;
use crate::types::KijuColor;
#[cfg(not(target_arch = "wasm32"))]
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::Arc;

pub type FileLoaderFn = Box<dyn Fn(&str) -> Result<String, String> + Send + Sync>;
pub type BinaryFileLoaderFn = Box<dyn Fn(&str) -> Result<Vec<u8>, String> + Send + Sync>;

pub struct UsiEngine {
    board: Board,
    tt: Arc<TranspositionTable>,
    searcher: Option<Searcher>,
    smp_helpers: Option<SmpHelperGroup>,
    output: Vec<String>,
    active_schema: ProfileSchema,
    compiled_params: CompiledProfileParams,
    external_profiles: Vec<(String, ProfileSchema)>,
    file_loader: Option<FileLoaderFn>,
    binary_file_loader: Option<BinaryFileLoaderFn>,
    nnue: Arc<KijuNnue>,
    eval_mode: EvalMode,
    handicap_baseline_black_cp: i32,
    search_counter: u64,
    multi_pv: usize,
    initial_clock_ms: Option<u64>,
    game_ply: usize,
    // Opening book
    builtin_book: OpeningBook,
    custom_book: Option<OpeningBook>,
    profile_book: Option<OpeningBook>,
    use_book: bool,
    book_max_ply: usize,
    book_narrow: bool,
    // USI options
    hash_mb: usize,
    threads: usize,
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
        let active_schema = ProfileSchema::for_archetype(StyleArchetype::ModernAI);
        let compiled_params = active_schema.compile();
        Self {
            board: Board::startpos(),
            tt: Arc::new(TranspositionTable::new(16)),
            searcher: None,
            smp_helpers: None,
            output: Vec::new(),
            active_schema,
            compiled_params,
            external_profiles: Vec::new(),
            file_loader: None,
            binary_file_loader: None,
            nnue: Arc::new(KijuNnue::builtin_default()),
            eval_mode: EvalMode::Hybrid,
            handicap_baseline_black_cp: 0,
            search_counter: 0,
            multi_pv: 1,
            initial_clock_ms: None,
            game_ply: 0,
            builtin_book: OpeningBook::builtin_default(),
            custom_book: None,
            profile_book: None,
            use_book: true,
            book_max_ply: 30,
            book_narrow: false,
            hash_mb: 16,
            threads: 1,
            min_thinking_ms: 150,
            use_full_time: false,
            slow_mover_pct: 100,
            depth_limit: 0,
            node_limit: 0,
            resign_threshold: -8000,
            should_quit: false,
        }
    }

    pub fn set_file_loader<F>(&mut self, loader: F)
    where
        F: Fn(&str) -> Result<String, String> + Send + Sync + 'static,
    {
        self.file_loader = Some(Box::new(loader));
    }

    pub fn set_binary_file_loader<F>(&mut self, loader: F)
    where
        F: Fn(&str) -> Result<Vec<u8>, String> + Send + Sync + 'static,
    {
        self.binary_file_loader = Some(Box::new(loader));
    }

    pub fn load_nnue_bytes(&mut self, bytes: &[u8]) -> Result<(), String> {
        let net = KijuNnue::from_bytes(bytes)?;
        self.nnue = Arc::new(net);
        Ok(())
    }

    pub fn reset_nnue_default(&mut self) {
        self.nnue = Arc::new(KijuNnue::builtin_default());
    }

    pub fn train_on_game(
        &mut self,
        start_sfen: &str,
        moves_str: &str,
        outcome_black: f32,
        lr: f32,
    ) -> usize {
        let moves: Vec<&str> = moves_str.split_whitespace().collect();
        let net = Arc::make_mut(&mut self.nnue);
        net.train_on_game(start_sfen, &moves, outcome_black, lr)
    }

    pub fn export_nnue_bytes(&self) -> Vec<u8> {
        self.nnue.to_bytes()
    }

    pub fn train_on_kifu_batch(
        &mut self,
        batch_tsv: &str,
        base_lr: f32,
        endgame_boost: f32,
        reset_to_default: bool,
    ) -> (usize, usize) {
        let net = Arc::make_mut(&mut self.nnue);
        let stats = net.train_on_kifu_batch(batch_tsv, base_lr, endgame_boost, reset_to_default);
        (stats.games, stats.positions)
    }

    pub fn register_external_profile(&mut self, json_str: &str) -> Result<String, String> {
        let schema = ProfileSchema::from_json_str(json_str)?;
        let name = if schema.name.trim().is_empty() {
            schema.id.clone()
        } else {
            schema.name.clone()
        };
        if let Some(existing) = self.external_profiles.iter_mut().find(|(n, _)| n == &name) {
            existing.1 = schema;
        } else {
            self.external_profiles.push((name.clone(), schema));
        }
        Ok(name)
    }

    pub fn load_profile_json(&mut self, json_str: &str) -> Result<String, String> {
        let schema = ProfileSchema::from_json_str(json_str)?;
        let name = schema.name.clone();
        self.profile_book = if schema.book_db.trim().is_empty() {
            None
        } else {
            let b = OpeningBook::parse_yaneura_db(&schema.book_db);
            if b.is_empty() { None } else { Some(b) }
        };
        self.active_schema = schema;
        self.compiled_params = self.active_schema.compile();
        Ok(name)
    }

    pub fn load_book_data(&mut self, text: &str) -> usize {
        if text.trim().is_empty() {
            self.custom_book = None;
            return 0;
        }
        let book = OpeningBook::parse_yaneura_db(text);
        let count = book.len();
        self.custom_book = if count > 0 { Some(book) } else { None };
        count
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
                self.output.push("id name DennoKiju-Type1 3.0.0".to_string());
                self.output.push("id author Kiju Project".to_string());
                #[cfg(not(target_arch = "wasm32"))]
                self.output.push("option name USI_Hash type spin default 16 min 1 max 2048".to_string());
                #[cfg(target_arch = "wasm32")]
                self.output.push("option name USI_Hash type spin default 16 min 1 max 256".to_string());
                self.output.push("option name Threads type spin default 1 min 1 max 64".to_string());
                self.output.push("option name MinimumThinkingTime type spin default 150 min 0 max 2000".to_string());
                self.output.push("option name UseFullTime type check default false".to_string());
                self.output.push("option name SlowMover type spin default 100 min 10 max 300".to_string());
                self.output.push("option name DepthLimit type spin default 0 min 0 max 30".to_string());
                self.output.push("option name NodeLimit type spin default 0 min 0 max 10000000".to_string());
                self.output.push("option name ResignThreshold type spin default -8000 min -30000 max 0".to_string());
                let mut style_vars = vec![
                    "var ModernAI".to_string(),
                    "var ProOrthodox".to_string(),
                    "var LadiesAttack".to_string(),
                    "var AmateurTop".to_string(),
                    "var Custom".to_string(),
                ];
                for (name, _) in &self.external_profiles {
                    style_vars.push(format!("var {}", name));
                }
                self.output.push(format!(
                    "option name StyleArchetype type combo default ModernAI {}",
                    style_vars.join(" ")
                ));
                self.output.push("option name ProfileFile type string default ".to_string());
                self.output.push("option name SkillLevel type spin default 20 min 0 max 20".to_string());
                self.output.push("option name EvalNoise type spin default 0 min 0 max 500".to_string());
                self.output.push("option name Aggressiveness type spin default 0 min -100 max 100".to_string());
                self.output.push("option name KingSafetyWeight type spin default 100 min 0 max 200".to_string());
                self.output.push("option name EdgeAttackBias type spin default 0 min 0 max 100".to_string());
                self.output.push("option name FuribishaBias type spin default 0 min -100 max 100".to_string());
                self.output.push("option name MaterialWeight type spin default 100 min 50 max 150".to_string());
                self.output.push("option name Contempt type spin default 0 min -100 max 100".to_string());
                self.output.push("option name HandicapMode type check default false".to_string());
                self.output.push("option name MultiPV type spin default 1 min 1 max 10".to_string());
                self.output.push("option name USI_MultiPV type spin default 1 min 1 max 10".to_string());
                self.output.push("option name PlayMode type combo default Normal var Normal var HumanPractical var Entertain var WorstMove".to_string());
                self.output.push("option name FluctuationMargin type spin default 100 min 0 max 500".to_string());
                self.output.push("option name PracticalityWeight type spin default 70 min 0 max 100".to_string());
                self.output.push("option name TargetScore type spin default 0 min -3000 max 3000".to_string());
                self.output.push("option name EntertainMargin type spin default 150 min 50 max 1000".to_string());
                self.output.push("option name AvoidObviousBlunder type check default true".to_string());
                self.output.push("option name MissMateInEntertain type check default true".to_string());
                self.output.push("option name AvoidImmediateMate type check default true".to_string());
                self.output.push("option name MateThinkDelay type check default false".to_string());
                self.output.push("option name HumanTimePacing type combo default Off var Off var Natural var RapidBluff var DeepThinker".to_string());
                self.output.push("option name UseBook type check default true".to_string());
                self.output.push("option name BookFile type string default ".to_string());
                self.output.push("option name BookMaxPly type spin default 30 min 0 max 100".to_string());
                self.output.push("option name BookNarrow type check default false".to_string());
                self.output.push("option name EvalMode type combo default Hybrid var Hybrid var Classical var Nnue".to_string());
                self.output.push("option name EvalFile type string default ".to_string());
                self.output.push("option name QSearchDepth type spin default 8 min 0 max 12".to_string());
                self.output.push("option name MateSearchPly type spin default 3 min 0 max 5".to_string());
                self.output.push("option name BlunderGuardSee type spin default -200 min -1000 max 0".to_string());
                self.output.push("option name NnueWeightPct type spin default 45 min 0 max 100".to_string());
                self.output.push("option name TacticalLmrRelief type spin default 0 min -2 max 2".to_string());
                self.output.push("option name SacrificeSeeMargin type spin default 0 min -400 max 0".to_string());
                self.output.push("option name KingDangerExtension type check default false".to_string());
                self.output.push("usiok".to_string());
            }
            "isready" => {
                self.output.push("readyok".to_string());
            }
            "usinewgame" => {
                self.smp_helpers = None;
                self.searcher = None;
                self.tt.clear();
                self.initial_clock_ms = None;
            }
            "setoption" => {
                self.handle_setoption(&tokens[1..]);
            }
            "position" => {
                self.smp_helpers = None;
                self.searcher = None;
                self.handle_position(&tokens[1..]);
            }
            "go" => {
                self.handle_go(&tokens[1..], now_ms);
            }
            "stop" => {
                if let Some(h) = self.smp_helpers.as_ref() {
                    h.request_stop();
                }
                if let Some(s) = self.searcher.as_mut() {
                    s.request_stop();
                }
            }
            "perft" => {
                let depth = tokens.get(1).and_then(|s| s.parse::<u32>().ok()).unwrap_or(1);
                let nodes = self.board.perft(depth);
                self.output.push(format!("info string perft {} = {}", depth, nodes));
            }
            "posreport" => {
                let bd = evaluate_breakdown(
                    &self.board,
                    &self.compiled_params,
                    self.handicap_baseline_black_cp,
                );
                let bk = self
                    .board
                    .king_square(KijuColor::Black)
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| "none".to_string());
                let wk = self
                    .board
                    .king_square(KijuColor::White)
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| "none".to_string());
                let in_chk = if self.board.in_check() { 1 } else { 0 };
                self.output.push(format!(
                    "info string posreport black_king={} white_king={} in_check={} material={} king_safety={} attack={} mobility={}",
                    bk, wk, in_chk, bd.material, bd.king_safety, bd.attack, bd.mobility
                ));
            }
            "quit" => {
                self.smp_helpers = None;
                self.searcher = None;
                self.should_quit = true;
            }
            "gameover" => {
                self.smp_helpers = None;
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
        let done = searcher.step(&mut self.board, &self.tt, max_nodes, now_ms);
        if done {
            if let Some(mut helpers) = self.smp_helpers.take() {
                helpers.stop_and_join();
            }
            self.output.append(&mut searcher.output_lines);
            false
        } else {
            self.output.append(&mut searcher.output_lines);
            self.searcher = Some(searcher);
            true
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
                    self.smp_helpers = None;
                    self.searcher = None;
                    #[cfg(not(target_arch = "wasm32"))]
                    {
                        self.hash_mb = mb.clamp(1, 2048);
                    }
                    #[cfg(target_arch = "wasm32")]
                    {
                        self.hash_mb = mb.clamp(1, 256);
                    }
                    self.tt = Arc::new(TranspositionTable::new(self.hash_mb));
                }
            }
            "Threads" | "USI_Threads" => {
                if let Ok(t) = value.parse::<usize>() {
                    self.threads = t.clamp(1, 64);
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
                    self.resign_threshold = r.clamp(-30000, 0);
                }
            }
            "StyleArchetype" => {
                if let Some(arch) = StyleArchetype::from_str_name(&value) {
                    if arch != StyleArchetype::Custom {
                        self.active_schema = ProfileSchema::for_archetype(arch);
                        self.compiled_params = self.active_schema.compile();
                    }
                } else if let Some((_, ext)) = self.external_profiles.iter().find(|(n, _)| n == &value) {
                    self.active_schema = ext.clone();
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "ProfileFile" => {
                let path = value.trim();
                if !path.is_empty() {
                    if let Some(loader) = &self.file_loader {
                        match loader(path) {
                            Ok(content) => {
                                if let Err(err) = self.load_profile_json(&content) {
                                    self.output.push(format!("info string {}", err));
                                }
                            }
                            Err(err) => {
                                self.output.push(format!("info string failed to read ProfileFile: {}", err));
                            }
                        }
                    }
                }
            }
            "SkillLevel" => {
                if let Ok(v) = value.parse::<u8>() {
                    self.active_schema.skill_level = v.min(20);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "EvalNoise" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.eval_noise = v.clamp(0, 500);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "Aggressiveness" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.aggressiveness = v.clamp(-100, 100);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "KingSafetyWeight" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.king_safety_weight = v.clamp(0, 200);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "EdgeAttackBias" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.edge_attack_bias = v.clamp(0, 100);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "FuribishaBias" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.furibisha_bias = v.clamp(-100, 100);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "MaterialWeight" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.material_weight = v.clamp(50, 150);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "Contempt" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.contempt = v.clamp(-100, 100);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "HandicapMode" => {
                self.active_schema.handicap_mode = value.eq_ignore_ascii_case("true");
                self.compiled_params = self.active_schema.compile();
            }
            "MultiPV" | "USI_MultiPV" => {
                if let Ok(v) = value.parse::<usize>() {
                    self.multi_pv = v.clamp(1, 10);
                }
            }
            "PlayMode" => {
                if let Some(m) = PlayMode::from_str_name(&value) {
                    self.active_schema.play_mode = m.as_str().to_string();
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "FluctuationMargin" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.fluctuation_margin = v.clamp(0, 500);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "PracticalityWeight" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.practicality_weight = v.clamp(0, 100);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "TargetScore" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.target_score = v.clamp(-3000, 3000);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "EntertainMargin" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.entertain_margin = v.clamp(50, 1000);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "AvoidObviousBlunder" => {
                self.active_schema.avoid_obvious_blunder = value.eq_ignore_ascii_case("true");
                self.compiled_params = self.active_schema.compile();
            }
            "MissMateInEntertain" => {
                self.active_schema.miss_mate_in_entertain = value.eq_ignore_ascii_case("true");
                self.compiled_params = self.active_schema.compile();
            }
            "AvoidImmediateMate" => {
                self.active_schema.avoid_immediate_mate = value.eq_ignore_ascii_case("true");
                self.compiled_params = self.active_schema.compile();
            }
            "MateThinkDelay" => {
                self.active_schema.mate_think_delay = value.eq_ignore_ascii_case("true");
                self.compiled_params = self.active_schema.compile();
            }
            "HumanTimePacing" => {
                if let Some(p) = HumanTimePacing::from_str_name(&value) {
                    self.active_schema.human_time_pacing = p.as_str().to_string();
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "UseBook" => {
                self.use_book = value.eq_ignore_ascii_case("true");
            }
            "BookFile" => {
                let path = value.trim();
                if path.is_empty() {
                    self.custom_book = None;
                } else if let Some(loader) = &self.file_loader {
                    match loader(path) {
                        Ok(content) => {
                            let cnt = self.load_book_data(&content);
                            self.output.push(format!("info string loaded book positions={}", cnt));
                        }
                        Err(err) => {
                            self.output.push(format!("info string failed to read BookFile: {}", err));
                        }
                    }
                }
            }
            "BookMaxPly" => {
                if let Ok(v) = value.parse::<usize>() {
                    self.book_max_ply = v.min(100);
                }
            }
            "BookNarrow" => {
                self.book_narrow = value.eq_ignore_ascii_case("true");
            }
            "EvalMode" => {
                if let Some(m) = EvalMode::from_str_name(&value) {
                    self.eval_mode = m;
                }
            }
            "EvalFile" => {
                let path = value.trim();
                if !path.is_empty() {
                    if let Some(loader) = &self.binary_file_loader {
                        match loader(path) {
                            Ok(bytes) => match self.load_nnue_bytes(&bytes) {
                                Ok(()) => self.output.push(format!("info string loaded nnue {}", path)),
                                Err(err) => self.output.push(format!("info string {}", err)),
                            },
                            Err(err) => {
                                self.output.push(format!("info string failed to read EvalFile: {}", err));
                            }
                        }
                    }
                }
            }
            "QSearchDepth" => {
                if let Ok(v) = value.parse::<u8>() {
                    self.active_schema.search_params.qsearch_max_depth = v.min(12);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "MateSearchPly" => {
                if let Ok(v) = value.parse::<u8>() {
                    self.active_schema.search_params.mate_search_ply =
                        crate::profile::normalize_mate_search_ply(v);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "BlunderGuardSee" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.search_params.blunder_guard_see = v.clamp(-1000, 0);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "NnueWeightPct" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.search_params.nnue_weight_pct = v.clamp(0, 100);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "TacticalLmrRelief" => {
                if let Ok(v) = value.parse::<i8>() {
                    self.active_schema.search_params.tactical_lmr_relief = v.clamp(-2, 2);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "SacrificeSeeMargin" => {
                if let Ok(v) = value.parse::<i32>() {
                    self.active_schema.search_params.sacrifice_see_margin = v.clamp(-400, 0);
                    self.compiled_params = self.active_schema.compile();
                }
            }
            "KingDangerExtension" => {
                self.active_schema.search_params.king_danger_extension =
                    value.eq_ignore_ascii_case("true");
                self.compiled_params = self.active_schema.compile();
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

        // Capture initial position baseline for HandicapMode
        let base_stm = evaluate_with_params(&self.board, &self.compiled_params, 0);
        self.handicap_baseline_black_cp = if self.board.side_to_move() == KijuColor::Black {
            base_stm
        } else {
            -base_stm
        };

        self.game_ply = 0;
        if let Some(idx) = moves_idx {
            for mv_str in &tokens[idx + 1..] {
                if let Some(mv) = self.board.parse_usi_move(mv_str) {
                    self.board.make_move(mv);
                    self.game_ply += 1;
                }
            }
        } else {
            self.initial_clock_ms = None;
        }
    }

    fn handle_go(&mut self, tokens: &[&str], now_ms: u64) {
        if tokens.first().copied() == Some("mate") {
            let pv = crate::mate::find_mate_n_ply(&mut self.board, 5, 20_000).or_else(|| {
                let mut dfpn = crate::mate::DfpnSolver::new(16384);
                dfpn.solve(&mut self.board, 50_000)
            });
            if let Some(moves) = pv {
                let pv_str = moves
                    .iter()
                    .map(|m| m.to_usi())
                    .collect::<Vec<_>>()
                    .join(" ");
                self.output.push(format!("checkmate {}", pv_str));
            } else {
                self.output.push("checkmate nomate".to_string());
            }
            return;
        }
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
        self.search_counter = self.search_counter.wrapping_add(1);

        // Opening book lookup (skipped in UseFullTime, infinite, WorstMove, or past BookMaxPly)
        if self.use_book
            && !self.use_full_time
            && !limits.infinite
            && self.game_ply < self.book_max_ply
            && self.compiled_params.play_mode != PlayMode::WorstMove
        {
            let book_hit = self
                .profile_book
                .as_ref()
                .and_then(|b| {
                    b.select_move(
                        &self.board,
                        self.active_schema.furibisha_bias,
                        self.book_narrow,
                        self.search_counter,
                    )
                })
                .or_else(|| {
                    self.custom_book.as_ref().and_then(|b| {
                        b.select_move(
                            &self.board,
                            self.active_schema.furibisha_bias,
                            self.book_narrow,
                            self.search_counter,
                        )
                    })
                })
                .or_else(|| {
                    self.builtin_book.select_move(
                        &self.board,
                        self.active_schema.furibisha_bias,
                        self.book_narrow,
                        self.search_counter,
                    )
                });

            if let Some(entry) = book_hit {
                let pv_str = match &entry.ponder {
                    Some(p) => format!("{} {}", entry.best_move, p),
                    None => entry.best_move.clone(),
                };
                self.output.push(format!(
                    "info depth 1 seldepth 1 score cp {} nodes 1 nps 1000 time 0 pv {}",
                    entry.score, pv_str
                ));
                self.output.push(format!("info string book hit count={}", entry.count));
                if let Some(p) = entry.ponder {
                    self.output.push(format!("bestmove {} ponder {}", entry.best_move, p));
                } else {
                    self.output.push(format!("bestmove {}", entry.best_move));
                }
                self.searcher = None;
                return;
            }
        }

        if self.initial_clock_ms.is_none() {
            let clk = match self.board.side_to_move() {
                KijuColor::Black => limits.btime_ms,
                KijuColor::White => limits.wtime_ms,
            };
            if let Some(ms) = clk {
                if ms > 0 {
                    self.initial_clock_ms = Some(ms);
                }
            }
        }

        let (last_opp, _) = self.board.recent_moves();
        let is_recapture = !last_opp.is_none() && self.board.last_captured().is_some();

        let time_mgr = TimeManager::new(
            &limits,
            self.board.side_to_move(),
            now_ms,
            self.min_thinking_ms,
            self.use_full_time,
            self.slow_mover_pct,
            self.depth_limit,
            self.node_limit,
            self.initial_clock_ms,
            self.game_ply,
            self.compiled_params.play_mode,
            self.compiled_params.human_time_pacing,
            is_recapture,
            self.search_counter,
        );
        self.smp_helpers = None;
        #[allow(unused_mut)]
        let mut main_searcher = Searcher::new(
            &mut self.board,
            time_mgr,
            self.resign_threshold,
            self.compiled_params.clone(),
            self.handicap_baseline_black_cp,
            self.search_counter,
            self.multi_pv,
            Arc::clone(&self.nnue),
            self.eval_mode,
        );
        #[cfg(not(target_arch = "wasm32"))]
        if self.threads > 1 {
            let stop_flag = Arc::new(AtomicBool::new(false));
            let shared_nodes = Arc::new(AtomicU64::new(0));
            main_searcher.attach_smp_main(Arc::clone(&shared_nodes), Arc::clone(&stop_flag));
            self.smp_helpers = Some(SmpHelperGroup::spawn(
                self.threads - 1,
                &self.board,
                Arc::clone(&self.tt),
                Arc::clone(&self.nnue),
                self.eval_mode,
                &self.compiled_params,
                self.handicap_baseline_black_cp,
                self.search_counter,
                self.depth_limit,
                stop_flag,
                shared_nodes,
            ));
        }
        self.searcher = Some(main_searcher);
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

    #[test]
    fn opening_sanity_prefers_bishop_or_rook_pawn_push() {
        let mut engine = UsiEngine::new();
        engine.handle_command("setoption name UseBook value false", 0);
        engine.handle_command("position startpos", 0);
        engine.handle_command("go depth 3", 0);
        while engine.step(4000, 10) {}
        let out = engine.drain_output();
        let best = out
            .iter()
            .find(|l| l.starts_with("bestmove "))
            .and_then(|l| l.split_whitespace().nth(1))
            .unwrap();
        assert!(
            best == "7g7f" || best == "2g2f",
            "expected authentic opening pawn push (7g7f or 2g2f), got {}",
            best
        );
        assert!(out.iter().any(|l| l.starts_with("info string breakdown ")));
    }

    #[test]
    fn ladies_attack_scores_rook_swing_higher_than_modern_ai() {
        let mut board = Board::startpos();
        let mv1 = board.parse_usi_move("7g7f").unwrap();
        board.make_move(mv1);
        let mv2 = board.parse_usi_move("3c3d").unwrap();
        board.make_move(mv2);
        let swing = board.parse_usi_move("2h5h").unwrap();
        board.make_move(swing);

        let modern = ProfileSchema::for_archetype(StyleArchetype::ModernAI).compile();
        let ladies = ProfileSchema::for_archetype(StyleArchetype::LadiesAttack).compile();

        // Board is White to move after Black's 2h5h, so negate to get Black's perspective
        let black_score_modern = -evaluate_with_params(&board, &modern, 0);
        let black_score_ladies = -evaluate_with_params(&board, &ladies, 0);
        assert!(
            black_score_ladies > black_score_modern + 30,
            "LadiesAttack ({}) should value 2h5h higher than ModernAI ({})",
            black_score_ladies,
            black_score_modern
        );
    }

    #[test]
    fn partial_profile_json_and_setoption_override_layering() {
        let mut engine = UsiEngine::new();
        let res = engine.load_profile_json(r#"{"name":"TestEdge","edge_attack_bias":90,"skill_level":5}"#);
        assert_eq!(res.unwrap(), "TestEdge");
        assert_eq!(engine.active_schema.edge_attack_bias, 90);
        assert_eq!(engine.active_schema.skill_level, 5);

        // USI setoption overrides loaded profile
        engine.handle_command("setoption name SkillLevel value 12", 0);
        assert_eq!(engine.active_schema.skill_level, 12);

        // Invalid JSON returns error cleanly
        assert!(engine.load_profile_json("{invalid").is_err());
    }

    #[test]
    fn capture_promotion_preferred_over_non_promotion() {
        let mut engine = UsiEngine::new();
        // Black Bishop on 2b can capture Gold on 1a with promotion (2b1a+)
        engine.handle_command(
            "position sfen 7gk/6B2/9/9/9/9/9/9/8K b - 1",
            0,
        );
        engine.handle_command("go depth 2", 0);
        while engine.step(4000, 10) {}
        let out = engine.drain_output();
        let best = out
            .iter()
            .find(|l| l.starts_with("bestmove "))
            .and_then(|l| l.split_whitespace().nth(1))
            .unwrap();
        assert_ne!(best, "2b1a", "should prefer promotion over non-promotion");
    }

    #[test]
    fn multipv_emits_distinct_ranked_candidates() {
        let mut engine = UsiEngine::new();
        engine.handle_command("setoption name UseBook value false", 0);
        engine.handle_command("setoption name MultiPV value 3", 0);
        engine.handle_command("position startpos", 0);
        engine.handle_command("go depth 2", 0);
        while engine.step(4000, 10) {}
        let out = engine.drain_output();
        assert!(out.iter().any(|l| l.contains("multipv 1 ")));
        assert!(out.iter().any(|l| l.contains("multipv 2 ")));
        assert!(out.iter().any(|l| l.contains("multipv 3 ")));
    }

    #[test]
    fn entertain_mode_pulls_winning_score_toward_target_and_misses_mate() {
        let mut engine = UsiEngine::new();
        engine.handle_command("setoption name PlayMode value Entertain", 0);
        engine.handle_command("setoption name TargetScore value 0", 0);
        engine.handle_command("setoption name EntertainMargin value 100", 0);
        engine.handle_command("setoption name MissMateInEntertain value true", 0);
        // Black has huge material advantage and mate-in-1 (G*5b)
        engine.handle_command(
            "position sfen 4k4/9/4P4/9/9/9/9/9/4K4 b G2R2B 1",
            0,
        );
        engine.handle_command("go depth 2", 0);
        while engine.step(4000, 10) {}
        let out = engine.drain_output();
        let best = out
            .iter()
            .find(|l| l.starts_with("bestmove "))
            .and_then(|l| l.split_whitespace().nth(1))
            .unwrap();
        assert_ne!(best, "G*5b", "Entertain should miss immediate mate");
        assert_ne!(best, "resign");
    }

    #[test]
    fn worst_move_mode_picks_inferior_move_without_resigning() {
        let mut engine = UsiEngine::new();
        engine.handle_command("setoption name PlayMode value WorstMove", 0);
        engine.handle_command("position startpos", 0);
        engine.handle_command("go depth 2", 0);
        while engine.step(4000, 10) {}
        let out = engine.drain_output();
        let best = out
            .iter()
            .find(|l| l.starts_with("bestmove "))
            .and_then(|l| l.split_whitespace().nth(1))
            .unwrap();
        assert_ne!(best, "resign");
    }

    #[test]
    fn human_practical_emits_uncertainty_and_blitz_vs_long_time_scaling() {
        let mut engine = UsiEngine::new();
        engine.handle_command("setoption name UseBook value false", 0);
        engine.handle_command("setoption name PlayMode value HumanPractical", 0);
        engine.handle_command("position startpos", 0);
        engine.handle_command("go depth 2", 0);
        while engine.step(4000, 10) {}
        let out = engine.drain_output();
        assert!(out
            .iter()
            .any(|l| l.starts_with("info string breakdown ") && l.contains("uncertainty=") && l.contains("ease=")));

        let limits_blitz = GoLimits {
            btime_ms: Some(60_000),
            wtime_ms: Some(60_000),
            ..Default::default()
        };
        let tm_blitz = TimeManager::new(
            &limits_blitz,
            KijuColor::Black,
            0,
            150,
            false,
            100,
            0,
            0,
            Some(60_000),
            30,
            PlayMode::HumanPractical,
            HumanTimePacing::Natural,
            false,
            1,
        );
        assert_eq!(tm_blitz.time_scale, crate::time::TimeScale::Blitz);

        let limits_long = GoLimits {
            btime_ms: Some(600_000),
            wtime_ms: Some(600_000),
            ..Default::default()
        };
        let tm_long = TimeManager::new(
            &limits_long,
            KijuColor::Black,
            0,
            150,
            false,
            100,
            0,
            0,
            Some(600_000),
            30,
            PlayMode::HumanPractical,
            HumanTimePacing::Natural,
            false,
            1,
        );
        assert_eq!(tm_long.time_scale, crate::time::TimeScale::StandardLong);
    }

    #[test]
    fn go_depth_with_movetime_stops_when_movetime_expires() {
        let mut engine = UsiEngine::new();
        engine.handle_command("setoption name UseBook value false", 0);
        engine.handle_command("position startpos", 0);
        engine.handle_command("go depth 20 movetime 300", 100);
        assert!(engine.step(200, 200));
        assert!(!engine.step(200, 450));
        let out = engine.drain_output();
        assert!(out.iter().any(|l| l.starts_with("bestmove ")));
    }

    #[test]
    fn nonlinear_king_danger_overrides_material_optimism_when_king_exposed() {
        // Black is up material (extra Rook) but Black's King is exposed at 1f (rel_rank 3)
        // under attack by White's Dragon (3f), Bishop (2f), and hand Gold+Silver,
        // while White's King (7b) is safely defended by Gold & Silver.
        let board = Board::from_sfen(
            "9/2k1g4/2s6/9/9/6+R1b/8K/7R1/9 b gs 1",
        )
        .unwrap();
        let params = CompiledProfileParams::default();
        let score = evaluate_with_params(&board, &params, 0);
        assert!(
            score < -400,
            "exposed king under heavy attack should evaluate strongly negative despite extra Rook, got {}",
            score
        );
    }

    #[test]
    fn does_not_resign_in_material_deficit_mating_position() {
        // Black is down > 3500 cp in material (White has R+B+2G+2S in hand)
        // yet Black has an immediate 1-ply mate with G*5b.
        // At depth 1 and depth 2, DennoKiju-Type0 must NEVER resign.
        for depth in [1, 2] {
            let mut engine = UsiEngine::new();
            engine.handle_command("setoption name UseBook value false", 0);
            engine.handle_command(
                "position sfen 4k4/9/4P4/9/9/9/9/9/4K4 b G2r2b2g2s 1",
                0,
            );
            engine.handle_command(&format!("go depth {}", depth), 10);
            while engine.step(10_000, 20) {}
            let out = engine.drain_output();
            let best = out.iter().find(|l| l.starts_with("bestmove ")).cloned().unwrap_or_default();
            assert_ne!(
                best, "bestmove resign",
                "must not resign in mating position at depth {}",
                depth
            );
            assert_eq!(best, "bestmove G*5b");
        }
    }

    #[test]
    fn mate_search_ply_zero_vs_three_toggles_3ply_mate_detection() {
        let sfen = "8l/8k/9/8P/9/9/9/9/4K4 b 2G 1";

        let mut eng_off = UsiEngine::new();
        eng_off.handle_command("setoption name UseBook value false", 0);
        eng_off.handle_command("setoption name MateSearchPly value 0", 0);
        eng_off.handle_command(&format!("position sfen {}", sfen), 0);
        eng_off.handle_command("go depth 1", 10);
        while eng_off.step(10_000, 20) {}
        let out_off = eng_off.drain_output();
        assert!(
            !out_off.iter().any(|l| l.contains("score mate")),
            "MateSearchPly=0 should not report mate at depth 1: {:?}",
            out_off
        );

        let mut eng_3 = UsiEngine::new();
        eng_3.handle_command("setoption name UseBook value false", 0);
        eng_3.handle_command("setoption name MateSearchPly value 3", 0);
        eng_3.handle_command(&format!("position sfen {}", sfen), 0);
        eng_3.handle_command("go depth 1", 10);
        while eng_3.step(10_000, 20) {}
        let out_3 = eng_3.drain_output();
        assert!(
            out_3.iter().any(|l| l.contains("score mate 3")),
            "MateSearchPly=3 should report score mate 3: {:?}",
            out_3
        );
        assert!(out_3.iter().any(|l| l == "bestmove G*1c"));
    }

    #[test]
    fn qsearch_depth_zero_vs_eight_toggles_recapture_horizon() {
        let sfen = "4k4/9/9/4g4/4p4/4R4/9/9/4K4 b - 1";

        let mut eng_q0 = UsiEngine::new();
        eng_q0.handle_command("setoption name UseBook value false", 0);
        eng_q0.handle_command("setoption name EvalMode value Classical", 0);
        eng_q0.handle_command("setoption name QSearchDepth value 0", 0);
        eng_q0.handle_command(&format!("position sfen {}", sfen), 0);
        eng_q0.handle_command("go depth 1", 10);
        while eng_q0.step(10_000, 20) {}
        let best_q0 = eng_q0
            .drain_output()
            .into_iter()
            .find(|l| l.starts_with("bestmove "))
            .unwrap_or_default();
        assert_eq!(best_q0, "bestmove 5f5e");

        let mut eng_q8 = UsiEngine::new();
        eng_q8.handle_command("setoption name UseBook value false", 0);
        eng_q8.handle_command("setoption name EvalMode value Classical", 0);
        eng_q8.handle_command("setoption name QSearchDepth value 8", 0);
        eng_q8.handle_command(&format!("position sfen {}", sfen), 0);
        eng_q8.handle_command("go depth 1", 10);
        while eng_q8.step(10_000, 20) {}
        let best_q8 = eng_q8
            .drain_output()
            .into_iter()
            .find(|l| l.starts_with("bestmove "))
            .unwrap_or_default();
        assert_ne!(best_q8, "bestmove 5f5e");
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn usi_threads_4_stop_responds_quickly_and_reports_bestmove() {
        let mut eng = UsiEngine::new();
        eng.handle_command("setoption name UseBook value false", 0);
        eng.handle_command("setoption name Threads value 4", 0);
        eng.handle_command("position startpos", 0);
        eng.handle_command("go infinite", 0);

        let start = std::time::Instant::now();
        for _ in 0..8 {
            let ms = start.elapsed().as_millis() as u64;
            eng.step(2000, ms);
            std::thread::sleep(std::time::Duration::from_millis(5));
        }

        let stop_t0 = std::time::Instant::now();
        eng.handle_command("stop", start.elapsed().as_millis() as u64);
        while eng.step(2000, start.elapsed().as_millis() as u64) {}
        let stop_ms = stop_t0.elapsed().as_millis();
        assert!(stop_ms < 50, "expected stop < 50ms, took {}ms", stop_ms);

        let out = eng.drain_output();
        assert!(
            out.iter().any(|l| l.starts_with("bestmove ")),
            "expected bestmove in {:?}",
            out
        );
    }
}
