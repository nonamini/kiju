//! Data-driven profile system (.kiju-profile.json) for zero-recompile customization.
//! Parses declarative JSON once into flat numeric arrays (`CompiledProfileParams`)
//! so search-time evaluation has zero JSON/allocation overhead.

use crate::nnue::StyleHeadWeights;
use crate::types::KijuPieceKind;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Copy, Clone, Eq, PartialEq, Debug, Serialize, Deserialize)]
pub enum PlayMode {
    Normal,
    HumanPractical,
    Entertain,
    WorstMove,
}

impl PlayMode {
    pub fn from_str_name(s: &str) -> Option<Self> {
        match s.trim() {
            "Normal" => Some(Self::Normal),
            "HumanPractical" => Some(Self::HumanPractical),
            "Entertain" => Some(Self::Entertain),
            "WorstMove" => Some(Self::WorstMove),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Normal => "Normal",
            Self::HumanPractical => "HumanPractical",
            Self::Entertain => "Entertain",
            Self::WorstMove => "WorstMove",
        }
    }
}

#[derive(Copy, Clone, Eq, PartialEq, Debug, Serialize, Deserialize)]
pub enum HumanTimePacing {
    Off,
    Natural,
    RapidBluff,
    DeepThinker,
}

impl HumanTimePacing {
    pub fn from_str_name(s: &str) -> Option<Self> {
        match s.trim() {
            "Off" => Some(Self::Off),
            "Natural" => Some(Self::Natural),
            "RapidBluff" => Some(Self::RapidBluff),
            "DeepThinker" => Some(Self::DeepThinker),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Off => "Off",
            Self::Natural => "Natural",
            Self::RapidBluff => "RapidBluff",
            Self::DeepThinker => "DeepThinker",
        }
    }
}

#[derive(Copy, Clone, Eq, PartialEq, Debug, Serialize, Deserialize)]
pub enum StyleArchetype {
    ModernAI,
    ProOrthodox,
    LadiesAttack,
    AmateurTop,
    Custom,
}

impl StyleArchetype {
    pub fn from_str_name(s: &str) -> Option<Self> {
        match s.trim() {
            "ModernAI" => Some(Self::ModernAI),
            "ProOrthodox" => Some(Self::ProOrthodox),
            "LadiesAttack" => Some(Self::LadiesAttack),
            "AmateurTop" => Some(Self::AmateurTop),
            "Custom" => Some(Self::Custom),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::ModernAI => "ModernAI",
            Self::ProOrthodox => "ProOrthodox",
            Self::LadiesAttack => "LadiesAttack",
            Self::AmateurTop => "AmateurTop",
            Self::Custom => "Custom",
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct PieceValuesConfig {
    pub pawn: i32,
    pub lance: i32,
    pub knight: i32,
    pub silver: i32,
    pub gold: i32,
    pub bishop: i32,
    pub rook: i32,
    pub pro_pawn: i32,
    pub pro_lance: i32,
    pub pro_knight: i32,
    pub pro_silver: i32,
    pub horse: i32,
    pub dragon: i32,
    pub hand_bonus_pct: i32,
}

impl Default for PieceValuesConfig {
    fn default() -> Self {
        Self {
            pawn: 100,
            lance: 320,
            knight: 350,
            silver: 500,
            gold: 580,
            bishop: 850,
            rook: 950,
            pro_pawn: 540,
            pro_lance: 540,
            pro_knight: 550,
            pro_silver: 560,
            horse: 1050,
            dragon: 1200,
            hand_bonus_pct: 108,
        }
    }
}

#[inline]
pub fn normalize_mate_search_ply(v: u8) -> u8 {
    match v {
        0 => 0,
        1..=2 => 1,
        3..=4 => 3,
        _ => 5,
    }
}

#[derive(Copy, Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct SearchParamsConfig {
    pub rfp_margin_per_depth: i32,
    pub rfp_max_depth: i8,
    pub futility_margin_per_depth: i32,
    pub futility_max_depth: i8,
    pub null_move_min_depth: i8,
    pub null_move_base_r: i8,
    pub null_move_deep_threshold: i8,
    pub lmr_min_depth: i8,
    pub lmr_min_move_idx: usize,
    pub lmr_deep_depth: i8,
    pub lmr_deep_move_idx: usize,
    pub qsearch_see_margin: i32,
    pub aspiration_init_delta: i32,
    pub soft_time_extend_pct: u64,
    pub tactical_lmr_relief: i8,
    pub sacrifice_see_margin: i32,
    pub king_danger_extension: bool,
    pub qsearch_max_depth: u8,
    pub mate_search_ply: u8,
    pub blunder_guard_see: i32,
    pub nnue_weight_pct: i32,
}

impl Default for SearchParamsConfig {
    fn default() -> Self {
        Self {
            rfp_margin_per_depth: 120,
            rfp_max_depth: 3,
            futility_margin_per_depth: 150,
            futility_max_depth: 2,
            null_move_min_depth: 3,
            null_move_base_r: 2,
            null_move_deep_threshold: 6,
            lmr_min_depth: 3,
            lmr_min_move_idx: 3,
            lmr_deep_depth: 6,
            lmr_deep_move_idx: 8,
            qsearch_see_margin: -30,
            aspiration_init_delta: 35,
            soft_time_extend_pct: 175,
            tactical_lmr_relief: 0,
            sacrifice_see_margin: 0,
            king_danger_extension: false,
            qsearch_max_depth: 8,
            mate_search_ply: 3,
            blunder_guard_see: -200,
            nnue_weight_pct: 45,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct ProfileSchema {
    pub id: String,
    pub name: String,
    pub author: String,
    pub description: String,
    pub piece_values: PieceValuesConfig,
    /// Bonus for own Rook on files 1..=9 (index 0 = file 1 .. index 8 = file 9) from own perspective.
    pub rook_file_bonus: [i32; 9],
    /// Optional 81-square PST overrides in visual board order [9a..1a, ..., 9i..1i] from Black's view.
    pub pst_overrides: BTreeMap<String, Vec<i32>>,
    // Feature & style weights
    pub material_weight: i32,
    pub king_safety_weight: i32,
    pub aggressiveness: i32,
    pub mobility_weight: i32,
    pub connectivity_weight: i32,
    pub idle_piece_penalty: i32,
    pub edge_attack_bias: i32,
    pub furibisha_bias: i32,
    pub contempt: i32,
    pub handicap_mode: bool,
    // Strength & mode fields
    pub skill_level: u8,
    pub eval_noise: i32,
    pub play_mode: String,
    pub fluctuation_margin: i32,
    pub practicality_weight: i32,
    pub target_score: i32,
    pub entertain_margin: i32,
    pub avoid_obvious_blunder: bool,
    pub miss_mate_in_entertain: bool,
    pub avoid_immediate_mate: bool,
    pub mate_think_delay: bool,
    pub human_time_pacing: String,
    pub book_db: String,
    pub search_params: SearchParamsConfig,
}

impl Default for ProfileSchema {
    fn default() -> Self {
        Self {
            id: "default".to_string(),
            name: "DennoKiju-Type1".to_string(),
            author: "Kiju Project".to_string(),
            description: "Balanced default profile".to_string(),
            piece_values: PieceValuesConfig::default(),
            rook_file_bonus: [0; 9],
            pst_overrides: BTreeMap::new(),
            material_weight: 100,
            king_safety_weight: 100,
            aggressiveness: 0,
            mobility_weight: 100,
            connectivity_weight: 100,
            idle_piece_penalty: 100,
            edge_attack_bias: 0,
            furibisha_bias: 0,
            contempt: 0,
            handicap_mode: false,
            skill_level: 20,
            eval_noise: 0,
            play_mode: "Normal".to_string(),
            fluctuation_margin: 100,
            practicality_weight: 70,
            target_score: 0,
            entertain_margin: 150,
            avoid_obvious_blunder: true,
            miss_mate_in_entertain: true,
            avoid_immediate_mate: true,
            mate_think_delay: false,
            human_time_pacing: "Off".to_string(),
            book_db: String::new(),
            search_params: SearchParamsConfig::default(),
        }
    }
}

impl ProfileSchema {
    pub fn for_archetype(archetype: StyleArchetype) -> Self {
        let mut p = Self::default();
        match archetype {
            StyleArchetype::ModernAI => {
                p.id = "modern_ai".to_string();
                p.name = "ModernAI".to_string();
                p.mobility_weight = 135;
                p.king_safety_weight = 90;
                p.connectivity_weight = 105;
                p.idle_piece_penalty = 120;
                p.furibisha_bias = -25;
                p.aggressiveness = 15;
                p.play_mode = "Normal".to_string();
                p.human_time_pacing = "Off".to_string();
            }
            StyleArchetype::ProOrthodox => {
                p.id = "pro_orthodox".to_string();
                p.name = "ProOrthodox".to_string();
                p.connectivity_weight = 150;
                p.idle_piece_penalty = 150;
                p.king_safety_weight = 130;
                p.mobility_weight = 115;
                p.material_weight = 110;
                p.aggressiveness = 0;
                p.play_mode = "HumanPractical".to_string();
                p.fluctuation_margin = 70;
                p.practicality_weight = 85;
                p.human_time_pacing = "DeepThinker".to_string();
            }
            StyleArchetype::LadiesAttack => {
                p.id = "ladies_attack".to_string();
                p.name = "LadiesAttack".to_string();
                p.furibisha_bias = 80;
                p.aggressiveness = 65;
                p.king_safety_weight = 115;
                p.mobility_weight = 125;
                p.material_weight = 90;
                p.rook_file_bonus = [-15, -10, 0, 10, 45, 45, 40, 30, -10];
                p.play_mode = "HumanPractical".to_string();
                p.fluctuation_margin = 90;
                p.practicality_weight = 70;
                p.human_time_pacing = "Natural".to_string();
            }
            StyleArchetype::AmateurTop => {
                p.id = "amateur_top".to_string();
                p.name = "AmateurTop".to_string();
                p.aggressiveness = 55;
                p.edge_attack_bias = 65;
                p.mobility_weight = 120;
                p.material_weight = 85;
                p.contempt = 40;
                p.play_mode = "HumanPractical".to_string();
                p.fluctuation_margin = 110;
                p.practicality_weight = 90;
                p.human_time_pacing = "RapidBluff".to_string();
            }
            StyleArchetype::Custom => {}
        }
        p
    }

    pub fn from_json_str(json_str: &str) -> Result<Self, String> {
        serde_json::from_str::<ProfileSchema>(json_str)
            .map_err(|e| format!("Invalid profile JSON: {}", e))
    }

    pub fn to_json_pretty(&self) -> Result<String, String> {
        serde_json::to_string_pretty(self)
            .map_err(|e| format!("Failed to serialize profile JSON: {}", e))
    }

    /// Validates profile fields and search parameter ranges.
    pub fn validate(&self) -> Result<(), Vec<String>> {
        let mut errs = Vec::new();
        if PlayMode::from_str_name(&self.play_mode).is_none() {
            errs.push(format!("Invalid play_mode: '{}'", self.play_mode));
        }
        if HumanTimePacing::from_str_name(&self.human_time_pacing).is_none() {
            errs.push(format!(
                "Invalid human_time_pacing: '{}'",
                self.human_time_pacing
            ));
        }
        if !(50..=150).contains(&self.material_weight) {
            errs.push(format!(
                "material_weight {} out of range 50..=150",
                self.material_weight
            ));
        }
        if self.skill_level > 20 {
            errs.push(format!("skill_level {} out of range 0..=20", self.skill_level));
        }
        for (k, v) in &self.pst_overrides {
            if v.len() != 81 {
                errs.push(format!(
                    "pst_overrides['{}'] length {} != 81",
                    k,
                    v.len()
                ));
            }
        }
        if self.search_params.rfp_margin_per_depth < 0 {
            errs.push("search_params.rfp_margin_per_depth must be >= 0".to_string());
        }
        if self.search_params.futility_margin_per_depth < 0 {
            errs.push("search_params.futility_margin_per_depth must be >= 0".to_string());
        }
        if self.search_params.null_move_base_r < 1 {
            errs.push("search_params.null_move_base_r must be >= 1".to_string());
        }
        if !(-2..=2).contains(&self.search_params.tactical_lmr_relief) {
            errs.push(format!(
                "search_params.tactical_lmr_relief {} out of range -2..=2",
                self.search_params.tactical_lmr_relief
            ));
        }
        if !(-400..=0).contains(&self.search_params.sacrifice_see_margin) {
            errs.push(format!(
                "search_params.sacrifice_see_margin {} out of range -400..=0",
                self.search_params.sacrifice_see_margin
            ));
        }
        if self.search_params.qsearch_max_depth > 12 {
            errs.push(format!(
                "search_params.qsearch_max_depth {} out of range 0..=12",
                self.search_params.qsearch_max_depth
            ));
        }
        if !matches!(self.search_params.mate_search_ply, 0 | 1 | 3 | 5) {
            errs.push(format!(
                "search_params.mate_search_ply {} must be 0, 1, 3, or 5",
                self.search_params.mate_search_ply
            ));
        }
        if !(-1000..=0).contains(&self.search_params.blunder_guard_see) {
            errs.push(format!(
                "search_params.blunder_guard_see {} out of range -1000..=0",
                self.search_params.blunder_guard_see
            ));
        }
        if !(0..=100).contains(&self.search_params.nnue_weight_pct) {
            errs.push(format!(
                "search_params.nnue_weight_pct {} out of range 0..=100",
                self.search_params.nnue_weight_pct
            ));
        }
        if errs.is_empty() {
            Ok(())
        } else {
            Err(errs)
        }
    }

    /// Compiles declarative profile settings into flat arrays for zero-overhead search.
    pub fn compile(&self) -> CompiledProfileParams {
        let mat_pct = self.material_weight.clamp(50, 150);
        let pv = &self.piece_values;
        let hand_pct = pv.hand_bonus_pct.clamp(80, 140);

        let mut piece_val = [0i32; 14];
        piece_val[KijuPieceKind::Pawn.index()] = pv.pawn * mat_pct / 100;
        piece_val[KijuPieceKind::Lance.index()] = pv.lance * mat_pct / 100;
        piece_val[KijuPieceKind::Knight.index()] = pv.knight * mat_pct / 100;
        piece_val[KijuPieceKind::Silver.index()] = pv.silver * mat_pct / 100;
        piece_val[KijuPieceKind::Gold.index()] = pv.gold * mat_pct / 100;
        piece_val[KijuPieceKind::Bishop.index()] = pv.bishop * mat_pct / 100;
        piece_val[KijuPieceKind::Rook.index()] = pv.rook * mat_pct / 100;
        piece_val[KijuPieceKind::King.index()] = 0;
        piece_val[KijuPieceKind::ProPawn.index()] = pv.pro_pawn * mat_pct / 100;
        piece_val[KijuPieceKind::ProLance.index()] = pv.pro_lance * mat_pct / 100;
        piece_val[KijuPieceKind::ProKnight.index()] = pv.pro_knight * mat_pct / 100;
        piece_val[KijuPieceKind::ProSilver.index()] = pv.pro_silver * mat_pct / 100;
        piece_val[KijuPieceKind::Horse.index()] = pv.horse * mat_pct / 100;
        piece_val[KijuPieceKind::Dragon.index()] = pv.dragon * mat_pct / 100;

        let mut hand_val = [0i32; 7];
        for (i, kind) in KijuPieceKind::HAND_KINDS.iter().enumerate() {
            hand_val[i] = piece_val[kind.index()] * hand_pct / 100;
        }

        let mut pst = [[[0i32; 81]; 14]; 2];
        let furi = self.furibisha_bias.clamp(-100, 100);
        let edge = self.edge_attack_bias.clamp(0, 100);

        for sq in 0..81u8 {
            let file_idx = (sq / 9) as usize; // 0 = file 1 .. 8 = file 9
            let rank_idx = (sq % 9) as i32; // 0 = 'a' .. 8 = 'i'

            for color_idx in 0..2usize {
                let is_black = color_idx == 0;
                // Relative rank: 0 = own back rank, 8 = enemy back rank
                let rel_rank = if is_black { 8 - rank_idx } else { rank_idx };
                // Own file index from player's perspective: 0 = right edge (1 for Black, 9 for White)
                let own_file_idx = if is_black { file_idx } else { 8 - file_idx };
                let center_file_bonus = 4 - (file_idx as i32 - 4).abs();

                for kind_idx in 0..14usize {
                    let kind = match kind_idx {
                        0 => KijuPieceKind::Pawn,
                        1 => KijuPieceKind::Lance,
                        2 => KijuPieceKind::Knight,
                        3 => KijuPieceKind::Silver,
                        4 => KijuPieceKind::Gold,
                        5 => KijuPieceKind::Bishop,
                        6 => KijuPieceKind::Rook,
                        7 => KijuPieceKind::King,
                        8 => KijuPieceKind::ProPawn,
                        9 => KijuPieceKind::ProLance,
                        10 => KijuPieceKind::ProKnight,
                        11 => KijuPieceKind::ProSilver,
                        12 => KijuPieceKind::Horse,
                        _ => KijuPieceKind::Dragon,
                    };

                    let mut val = match kind {
                        KijuPieceKind::Pawn => {
                            let mut v = rel_rank * 7;
                            if own_file_idx == 0 || own_file_idx == 8 {
                                // Edge pawn push bonus scaled by edge_attack_bias
                                if rel_rank >= 3 {
                                    v += edge * 35 / 100;
                                }
                            }
                            v
                        }
                        KijuPieceKind::Lance => {
                            let mut v = rel_rank * 5;
                            if rel_rank >= 2 {
                                v += edge * 20 / 100;
                            }
                            v
                        }
                        KijuPieceKind::Knight => {
                            if rel_rank <= 1 {
                                0
                            } else {
                                rel_rank * 8 + center_file_bonus * 4
                            }
                        }
                        KijuPieceKind::Silver => rel_rank * 9 + center_file_bonus * 6,
                        KijuPieceKind::Gold => {
                            if rel_rank <= 2 {
                                18 + center_file_bonus * 4
                            } else {
                                rel_rank * 7 + center_file_bonus * 4
                            }
                        }
                        KijuPieceKind::Bishop => center_file_bonus * 8 + rel_rank * 4,
                        KijuPieceKind::Rook => {
                            let mut v = rel_rank * 6 + center_file_bonus * 3;
                            v += self.rook_file_bonus[own_file_idx];
                            if furi > 0 && (4..=7).contains(&own_file_idx) {
                                v += furi * 60 / 100;
                            } else if furi < 0 && own_file_idx <= 3 {
                                v += (-furi) * 45 / 100;
                            }
                            v
                        }
                        KijuPieceKind::King => {
                            let back_bonus = if rel_rank <= 1 {
                                36
                            } else if rel_rank == 2 {
                                14
                            } else {
                                -22 * (rel_rank - 2)
                            };
                            let mut edge_safety = (own_file_idx as i32 - 4).abs() * 10;
                            if furi > 0 && rel_rank <= 1 && own_file_idx <= 2 {
                                // Mino / Anaguma king zone for Furibisha
                                edge_safety += furi * 35 / 100;
                            } else if furi < 0 && rel_rank <= 1 && own_file_idx >= 5 {
                                // Left-side castle zone for Ibisha
                                edge_safety += (-furi) * 25 / 100;
                            }
                            back_bonus + edge_safety
                        }
                        KijuPieceKind::ProPawn
                        | KijuPieceKind::ProLance
                        | KijuPieceKind::ProKnight
                        | KijuPieceKind::ProSilver => rel_rank * 12 + center_file_bonus * 8,
                        KijuPieceKind::Horse | KijuPieceKind::Dragon => {
                            center_file_bonus * 10 + rel_rank * 8 + 30
                        }
                    };

                    if let Some(ov) = self.pst_overrides.get(kind_key(kind)) {
                        if ov.len() == 81 {
                            // Visual board order: row = rank_idx (0='a'..8='i'), col = 8 - file_idx (0='9'..8='1')
                            let vis_idx = if is_black {
                                (rank_idx as usize) * 9 + (8 - file_idx)
                            } else {
                                ((8 - rank_idx) as usize) * 9 + file_idx
                            };
                            val = ov[vis_idx];
                        }
                    }

                    pst[color_idx][kind_idx][sq as usize] = val;
                }
            }
        }

        let is_default_modern_ai = self.id == "modern_ai"
            && self.aggressiveness == 15
            && self.king_safety_weight == 90
            && self.mobility_weight == 135;
        let head_weights = if is_default_modern_ai {
            StyleHeadWeights::default()
        } else {
            StyleHeadWeights {
                attack_bias_pct: self.aggressiveness.clamp(-100, 100),
                safety_bias_pct: (self.king_safety_weight - 100).clamp(-100, 100),
                activity_bias_pct: (self.mobility_weight - 100).clamp(-100, 100),
            }
        };

        CompiledProfileParams {
            piece_val,
            hand_val,
            pst,
            head_weights,
            king_safety_weight: self.king_safety_weight.clamp(0, 200),
            attack_weight: (100 + self.aggressiveness.clamp(-100, 100)).max(20),
            mobility_weight: self.mobility_weight.clamp(0, 200),
            connectivity_weight: self.connectivity_weight.clamp(0, 200),
            idle_piece_penalty: self.idle_piece_penalty.clamp(0, 200),
            contempt_cp: self.contempt.clamp(-100, 100),
            handicap_mode: self.handicap_mode,
            skill_level: self.skill_level.min(20),
            eval_noise: self.eval_noise.clamp(0, 500),
            play_mode: PlayMode::from_str_name(&self.play_mode).unwrap_or(PlayMode::Normal),
            fluctuation_margin: self.fluctuation_margin.clamp(0, 500),
            practicality_weight: self.practicality_weight.clamp(0, 100),
            target_score: self.target_score.clamp(-3000, 3000),
            entertain_margin: self.entertain_margin.clamp(50, 1000),
            avoid_obvious_blunder: self.avoid_obvious_blunder,
            miss_mate_in_entertain: self.miss_mate_in_entertain,
            avoid_immediate_mate: self.avoid_immediate_mate,
            mate_think_delay: self.mate_think_delay,
            human_time_pacing: HumanTimePacing::from_str_name(&self.human_time_pacing)
                .unwrap_or(HumanTimePacing::Off),
            search_params: SearchParamsConfig {
                rfp_margin_per_depth: self.search_params.rfp_margin_per_depth.clamp(20, 400),
                rfp_max_depth: self.search_params.rfp_max_depth.clamp(0, 8),
                futility_margin_per_depth: self
                    .search_params
                    .futility_margin_per_depth
                    .clamp(20, 400),
                futility_max_depth: self.search_params.futility_max_depth.clamp(0, 6),
                null_move_min_depth: self.search_params.null_move_min_depth.clamp(1, 8),
                null_move_base_r: self.search_params.null_move_base_r.clamp(1, 4),
                null_move_deep_threshold: self.search_params.null_move_deep_threshold.clamp(2, 12),
                lmr_min_depth: self.search_params.lmr_min_depth.clamp(1, 8),
                lmr_min_move_idx: self.search_params.lmr_min_move_idx.clamp(1, 20),
                lmr_deep_depth: self.search_params.lmr_deep_depth.clamp(2, 12),
                lmr_deep_move_idx: self.search_params.lmr_deep_move_idx.clamp(2, 32),
                qsearch_see_margin: self.search_params.qsearch_see_margin.clamp(-300, 100),
                aspiration_init_delta: self.search_params.aspiration_init_delta.clamp(10, 200),
                soft_time_extend_pct: self.search_params.soft_time_extend_pct.clamp(100, 300),
                tactical_lmr_relief: self.search_params.tactical_lmr_relief.clamp(-2, 2),
                sacrifice_see_margin: self.search_params.sacrifice_see_margin.clamp(-400, 0),
                king_danger_extension: self.search_params.king_danger_extension,
                qsearch_max_depth: self.search_params.qsearch_max_depth.min(12),
                mate_search_ply: normalize_mate_search_ply(self.search_params.mate_search_ply),
                blunder_guard_see: self.search_params.blunder_guard_see.clamp(-1000, 0),
                nnue_weight_pct: self.search_params.nnue_weight_pct.clamp(0, 100),
            },
        }
    }
}

fn kind_key(kind: KijuPieceKind) -> &'static str {
    match kind {
        KijuPieceKind::Pawn => "pawn",
        KijuPieceKind::Lance => "lance",
        KijuPieceKind::Knight => "knight",
        KijuPieceKind::Silver => "silver",
        KijuPieceKind::Gold => "gold",
        KijuPieceKind::Bishop => "bishop",
        KijuPieceKind::Rook => "rook",
        KijuPieceKind::King => "king",
        KijuPieceKind::ProPawn => "pro_pawn",
        KijuPieceKind::ProLance => "pro_lance",
        KijuPieceKind::ProKnight => "pro_knight",
        KijuPieceKind::ProSilver => "pro_silver",
        KijuPieceKind::Horse => "horse",
        KijuPieceKind::Dragon => "dragon",
    }
}

#[derive(Clone)]
pub struct CompiledProfileParams {
    pub piece_val: [i32; 14],
    pub hand_val: [i32; 7],
    pub pst: [[[i32; 81]; 14]; 2],
    pub head_weights: StyleHeadWeights,
    pub king_safety_weight: i32,
    pub attack_weight: i32,
    pub mobility_weight: i32,
    pub connectivity_weight: i32,
    pub idle_piece_penalty: i32,
    pub contempt_cp: i32,
    pub handicap_mode: bool,
    pub skill_level: u8,
    pub eval_noise: i32,
    pub play_mode: PlayMode,
    pub fluctuation_margin: i32,
    pub practicality_weight: i32,
    pub target_score: i32,
    pub entertain_margin: i32,
    pub avoid_obvious_blunder: bool,
    pub miss_mate_in_entertain: bool,
    pub avoid_immediate_mate: bool,
    pub mate_think_delay: bool,
    pub human_time_pacing: HumanTimePacing,
    pub search_params: SearchParamsConfig,
}

impl Default for CompiledProfileParams {
    fn default() -> Self {
        ProfileSchema::default().compile()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_profile_json_loads_with_default_search_params() {
        let legacy = r#"{"id":"legacy","name":"Legacy","material_weight":110}"#;
        let schema = ProfileSchema::from_json_str(legacy).expect("legacy json must parse");
        assert_eq!(schema.material_weight, 110);
        assert_eq!(schema.search_params.rfp_margin_per_depth, 120);
        assert_eq!(schema.search_params.qsearch_max_depth, 8);
        assert_eq!(schema.search_params.mate_search_ply, 3);
        assert_eq!(schema.search_params.blunder_guard_see, -200);
        assert_eq!(schema.search_params.nnue_weight_pct, 45);
        assert!(schema.validate().is_ok());
    }

    #[test]
    fn validate_rejects_invalid_new_search_params() {
        let mut schema = ProfileSchema::default();
        schema.search_params.mate_search_ply = 2;
        schema.search_params.nnue_weight_pct = 150;
        schema.search_params.tactical_lmr_relief = 5;
        schema.search_params.sacrifice_see_margin = 10;
        let errs = schema.validate().expect_err("invalid search_params must fail");
        assert!(errs.len() >= 4);
    }

    #[test]
    fn validate_detects_invalid_profile_fields() {
        let mut schema = ProfileSchema::default();
        schema.play_mode = "UnknownMode".to_string();
        schema.material_weight = 999;
        schema.skill_level = 99;
        let err = schema.validate().expect_err("invalid profile must fail");
        assert!(err.len() >= 3);
    }
}
