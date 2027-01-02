//! Compact `KIJUDIST` v1 binary distillation dataset format & USI score parser.
//! Pure byte serialization (100% wasm32-compatible).

use crate::board::Board;
use crate::eval::evaluate_breakdown;
use crate::nnue::{extract_active_features, NNUE_INPUT_DIM};
use crate::profile::CompiledProfileParams;
use crate::types::KijuColor;
use std::io::{Read, Write};

pub const DISTILL_MAGIC: &[u8; 8] = b"KIJUDIST";
pub const DISTILL_VERSION: u32 = 1;
pub const DISTILL_SCORE_CAP: i32 = 10_000;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DistillRecord {
    pub stm: KijuColor,
    pub outcome_stm: u8, // 0 = Loss, 1 = Draw, 2 = Win
    pub ply: u16,
    pub base_cp: i16,
    pub attack_cp: i16,
    pub safety_cp: i16,
    pub activity_cp: i16,
    pub own_feats: Vec<u16>,
    pub opp_feats: Vec<u16>,
}

impl DistillRecord {
    /// Builds a `DistillRecord` from `board` with all scores unified to `board.side_to_move()`'s perspective.
    pub fn from_board(
        board: &Board,
        params: &CompiledProfileParams,
        teacher_score_stm: i32,
        outcome_black: f32,
        ply: u16,
    ) -> Self {
        let stm = board.side_to_move();
        let outcome_for_stm = if stm == KijuColor::Black {
            outcome_black
        } else {
            1.0 - outcome_black
        };
        let outcome_stm = if outcome_for_stm > 0.75 {
            2
        } else if outcome_for_stm < 0.25 {
            0
        } else {
            1
        };

        let bd = evaluate_breakdown(board, params, 0);
        let base_cp = teacher_score_stm.clamp(-DISTILL_SCORE_CAP, DISTILL_SCORE_CAP) as i16;
        let attack_cp = bd.attack.clamp(-1500, 1500) as i16;
        let safety_cp = bd.king_safety.clamp(-1500, 1500) as i16;
        let activity_cp = (bd.mobility + bd.connectivity).clamp(-1500, 1500) as i16;

        let mut own_feats = Vec::with_capacity(128);
        let mut opp_feats = Vec::with_capacity(128);
        extract_active_features(board, stm, &mut own_feats);
        extract_active_features(board, stm.flip(), &mut opp_feats);

        Self {
            stm,
            outcome_stm,
            ply,
            base_cp,
            attack_cp,
            safety_cp,
            activity_cp,
            own_feats,
            opp_feats,
        }
    }
}

/// Parses `score cp <N>` or `score mate <N|+N|-N|+|-|>` from a USI `info` line.
pub fn parse_usi_info_score_cp(line: &str) -> Option<i32> {
    let trimmed = line.trim();
    if !trimmed.starts_with("info ") || trimmed.starts_with("info string") {
        return None;
    }
    let tokens: Vec<&str> = trimmed.split_whitespace().collect();
    let mut i = 1usize;
    while i + 2 < tokens.len() {
        if tokens[i] == "score" {
            let kind = tokens[i + 1];
            let val = tokens[i + 2];
            match kind {
                "cp" => {
                    return val
                        .parse::<i32>()
                        .ok()
                        .map(|v| v.clamp(-DISTILL_SCORE_CAP, DISTILL_SCORE_CAP));
                }
                "mate" => {
                    if val == "+" {
                        return Some(DISTILL_SCORE_CAP);
                    }
                    if val == "-" {
                        return Some(-DISTILL_SCORE_CAP);
                    }
                    if let Ok(m) = val.parse::<i32>() {
                        if m > 0 || (m == 0 && !val.starts_with('-')) {
                            return Some((DISTILL_SCORE_CAP - m.min(500)).clamp(9_000, DISTILL_SCORE_CAP));
                        } else {
                            return Some((-DISTILL_SCORE_CAP - m.max(-500)).clamp(-DISTILL_SCORE_CAP, -9_000));
                        }
                    }
                    return None;
                }
                _ => {}
            }
        }
        i += 1;
    }
    None
}

pub struct DistillWriter<W: Write> {
    inner: W,
    records: u64,
}

impl<W: Write> DistillWriter<W> {
    pub fn new(mut inner: W) -> std::io::Result<Self> {
        inner.write_all(DISTILL_MAGIC)?;
        inner.write_all(&DISTILL_VERSION.to_le_bytes())?;
        inner.write_all(&(NNUE_INPUT_DIM as u32).to_le_bytes())?;
        Ok(Self { inner, records: 0 })
    }

    pub fn write_record(&mut self, rec: &DistillRecord) -> std::io::Result<()> {
        let n_own = rec.own_feats.len().min(u8::MAX as usize) as u8;
        let n_opp = rec.opp_feats.len().min(u8::MAX as usize) as u8;
        self.inner.write_all(&[rec.stm as u8, rec.outcome_stm])?;
        self.inner.write_all(&rec.ply.to_le_bytes())?;
        self.inner.write_all(&rec.base_cp.to_le_bytes())?;
        self.inner.write_all(&rec.attack_cp.to_le_bytes())?;
        self.inner.write_all(&rec.safety_cp.to_le_bytes())?;
        self.inner.write_all(&rec.activity_cp.to_le_bytes())?;
        self.inner.write_all(&[n_own])?;
        for &f in rec.own_feats.iter().take(n_own as usize) {
            self.inner.write_all(&f.to_le_bytes())?;
        }
        self.inner.write_all(&[n_opp])?;
        for &f in rec.opp_feats.iter().take(n_opp as usize) {
            self.inner.write_all(&f.to_le_bytes())?;
        }
        self.records += 1;
        Ok(())
    }

    pub fn flush(&mut self) -> std::io::Result<()> {
        self.inner.flush()
    }

    pub fn records_written(&self) -> u64 {
        self.records
    }
}

pub struct DistillReader<R: Read> {
    inner: R,
}

impl<R: Read> DistillReader<R> {
    pub fn new(mut inner: R) -> Result<Self, String> {
        let mut hdr = [0u8; 16];
        inner
            .read_exact(&mut hdr)
            .map_err(|e| format!("Failed to read KIJUDIST header: {}", e))?;
        if &hdr[0..8] != DISTILL_MAGIC {
            return Err("Invalid KIJUDIST magic header".to_string());
        }
        let version = u32::from_le_bytes(hdr[8..12].try_into().unwrap());
        if version != DISTILL_VERSION {
            return Err(format!("Unsupported KIJUDIST version {}", version));
        }
        let input_dim = u32::from_le_bytes(hdr[12..16].try_into().unwrap()) as usize;
        if input_dim != NNUE_INPUT_DIM {
            return Err(format!(
                "KIJUDIST input_dim mismatch: expected {}, got {}",
                NNUE_INPUT_DIM, input_dim
            ));
        }
        Ok(Self { inner })
    }

    pub fn next_record(&mut self) -> Result<Option<DistillRecord>, String> {
        let mut first = [0u8; 1];
        match self.inner.read(&mut first) {
            Ok(0) => return Ok(None),
            Ok(_) => {}
            Err(e) => return Err(format!("Read error: {}", e)),
        }
        let mut rest = [0u8; 12];
        self.inner
            .read_exact(&mut rest)
            .map_err(|e| format!("Truncated KIJUDIST record header: {}", e))?;

        let stm = match first[0] {
            0 => KijuColor::Black,
            1 => KijuColor::White,
            other => return Err(format!("Invalid stm byte {}", other)),
        };
        let outcome_stm = rest[0];
        let ply = u16::from_le_bytes(rest[1..3].try_into().unwrap());
        let base_cp = i16::from_le_bytes(rest[3..5].try_into().unwrap());
        let attack_cp = i16::from_le_bytes(rest[5..7].try_into().unwrap());
        let safety_cp = i16::from_le_bytes(rest[7..9].try_into().unwrap());
        let activity_cp = i16::from_le_bytes(rest[9..11].try_into().unwrap());
        let n_own = rest[11] as usize;

        let mut own_feats = Vec::with_capacity(n_own);
        for _ in 0..n_own {
            let mut b = [0u8; 2];
            self.inner
                .read_exact(&mut b)
                .map_err(|e| format!("Truncated own_feats: {}", e))?;
            let f = u16::from_le_bytes(b);
            if (f as usize) >= NNUE_INPUT_DIM {
                return Err(format!("Feature index out of range: {}", f));
            }
            own_feats.push(f);
        }

        let mut n_opp_buf = [0u8; 1];
        self.inner
            .read_exact(&mut n_opp_buf)
            .map_err(|e| format!("Truncated n_opp: {}", e))?;
        let n_opp = n_opp_buf[0] as usize;

        let mut opp_feats = Vec::with_capacity(n_opp);
        for _ in 0..n_opp {
            let mut b = [0u8; 2];
            self.inner
                .read_exact(&mut b)
                .map_err(|e| format!("Truncated opp_feats: {}", e))?;
            let f = u16::from_le_bytes(b);
            if (f as usize) >= NNUE_INPUT_DIM {
                return Err(format!("Feature index out of range: {}", f));
            }
            opp_feats.push(f);
        }

        Ok(Some(DistillRecord {
            stm,
            outcome_stm,
            ply,
            base_cp,
            attack_cp,
            safety_cp,
            activity_cp,
            own_feats,
            opp_feats,
        }))
    }

    pub fn read_all(inner: R) -> Result<Vec<DistillRecord>, String> {
        let mut reader = Self::new(inner)?;
        let mut out = Vec::new();
        while let Some(rec) = reader.next_record()? {
            out.push(rec);
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn distill_binary_roundtrip_preserves_records() {
        let params = CompiledProfileParams::default();
        let b1 = Board::startpos();
        let b2 = Board::from_sfen("lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w - 1")
            .unwrap();

        let r1 = DistillRecord::from_board(&b1, &params, 120, 1.0, 1);
        let r2 = DistillRecord::from_board(&b2, &params, -340, 0.5, 2);
        let r3 = DistillRecord::from_board(&b2, &params, -9500, 0.0, 44);

        let mut buf = Vec::new();
        {
            let mut writer = DistillWriter::new(&mut buf).unwrap();
            writer.write_record(&r1).unwrap();
            writer.write_record(&r2).unwrap();
            writer.write_record(&r3).unwrap();
            writer.flush().unwrap();
            assert_eq!(writer.records_written(), 3);
        }

        let read_back = DistillReader::read_all(Cursor::new(buf)).unwrap();
        assert_eq!(read_back, vec![r1, r2, r3]);
    }

    #[test]
    fn distill_record_perspective_signs_are_stm_consistent() {
        let params = CompiledProfileParams::default();
        let b_black = Board::from_sfen("4k4/9/9/9/9/9/5PPPP/4R1G1K/6GSN b R 1").unwrap();
        let b_white = Board::from_sfen("4k4/9/9/9/9/9/5PPPP/4R1G1K/6GSN w R 1").unwrap();

        let rec_b = DistillRecord::from_board(&b_black, &params, 1500, 1.0, 10);
        let rec_w = DistillRecord::from_board(&b_white, &params, -1500, 1.0, 10);

        assert!(rec_b.base_cp > 0 && rec_b.safety_cp > 0 && rec_b.outcome_stm == 2);
        assert!(rec_w.base_cp < 0 && rec_w.safety_cp < 0 && rec_w.outcome_stm == 0);
    }

    #[test]
    fn parse_usi_info_score_handles_cp_and_mate_variants() {
        assert_eq!(
            parse_usi_info_score_cp("info depth 12 seldepth 16 score cp 345 nodes 1000 pv 7g7f"),
            Some(345)
        );
        assert_eq!(
            parse_usi_info_score_cp("info depth 10 score cp -1280 nodes 500"),
            Some(-1280)
        );
        assert_eq!(parse_usi_info_score_cp("info depth 8 score mate 5 pv 2g2f"), Some(9995));
        assert_eq!(parse_usi_info_score_cp("info depth 8 score mate +3 pv 2g2f"), Some(9997));
        assert_eq!(parse_usi_info_score_cp("info depth 8 score mate -7 pv 2g2f"), Some(-9993));
        assert_eq!(parse_usi_info_score_cp("info depth 8 score mate +"), Some(10_000));
        assert_eq!(parse_usi_info_score_cp("info depth 8 score mate -"), Some(-10_000));
        assert_eq!(parse_usi_info_score_cp("info string score mate 1"), None);
    }
}
