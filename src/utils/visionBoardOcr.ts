/**
 * BYOK Vision Board OCR + Deterministic Piece-Count Validator (Issue #247).
 * Sends a Shogi board screenshot/photo to the user's configured BYOK Vision LLM
 * to obtain a provisional SFEN and uncertain square coordinates, then validates
 * total piece counts against standard Shogi limits.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { callByokLlm } from '../services/byokLlmClient';
import {
  PIECE_ORDER,
  PieceBase,
  TOTAL_PIECE_COUNTS,
  parsePositionSfen,
} from './positionEditor';

export interface SfenPieceCountViolation {
  piece: PieceBase;
  count: number;
  max: number;
}

export interface SfenPieceCountValidation {
  sfenValid: boolean;
  valid: boolean;
  counts: Record<PieceBase, number>;
  violations: SfenPieceCountViolation[];
}

export interface UncertainBoardSquare {
  file: number;
  rank: number;
  col: number;
  row: number;
  reason?: string;
}

export interface VisionBoardOcrResult {
  sfen: string;
  uncertainSquares: UncertainBoardSquare[];
  validation: SfenPieceCountValidation;
  notes?: string;
}

function createEmptyCounts(): Record<PieceBase, number> {
  return {
    K: 0,
    R: 0,
    B: 0,
    G: 0,
    S: 0,
    N: 0,
    L: 0,
    P: 0,
  };
}

export function validateSfenPieceCounts(sfen: string): SfenPieceCountValidation {
  const counts = createEmptyCounts();
  if (!sfen.trim()) {
    return {
      sfenValid: false,
      valid: false,
      counts,
      violations: [],
    };
  }
  const parsed = parsePositionSfen(sfen);

  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      const cell = parsed.board[row]?.[col];
      if (!cell) continue;
      const base = cell.replace('+', '').toUpperCase() as PieceBase;
      if (base in counts) {
        counts[base] += 1;
      }
    }
  }

  for (const base of PIECE_ORDER) {
    if (base === 'K') continue;
    counts[base] +=
      (parsed.hand[base] ?? 0) + (parsed.hand[base.toLowerCase()] ?? 0);
  }

  const violations: SfenPieceCountViolation[] = [];
  for (const base of PIECE_ORDER) {
    const count = counts[base];
    const max = TOTAL_PIECE_COUNTS[base];
    if (count > max) {
      violations.push({ piece: base, count, max });
    }
  }

  return {
    sfenValid: true,
    valid: violations.length === 0,
    counts,
    violations,
  };
}

export function parseVisionOcrResponse(rawText: string): VisionBoardOcrResult {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned) as {
    sfen?: unknown;
    uncertainSquares?: unknown;
    notes?: unknown;
  };

  const sfen = typeof parsed.sfen === 'string' ? parsed.sfen.trim() : '';
  const uncertainSquares: UncertainBoardSquare[] = [];

  if (Array.isArray(parsed.uncertainSquares)) {
    for (const item of parsed.uncertainSquares) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as { file?: unknown; rank?: unknown; reason?: unknown };
      const file = Number(obj.file);
      const rank = Number(obj.rank);
      if (
        Number.isInteger(file) &&
        Number.isInteger(rank) &&
        file >= 1 &&
        file <= 9 &&
        rank >= 1 &&
        rank <= 9
      ) {
        uncertainSquares.push({
          file,
          rank,
          col: 9 - file,
          row: rank - 1,
          reason:
            typeof obj.reason === 'string' && obj.reason.trim()
              ? obj.reason.trim()
              : undefined,
        });
      }
    }
  }

  const notes =
    typeof parsed.notes === 'string' && parsed.notes.trim()
      ? parsed.notes.trim()
      : undefined;

  return {
    sfen,
    uncertainSquares,
    validation: validateSfenPieceCounts(sfen),
    notes,
  };
}

export async function recognizeBoardImageWithByokVision(
  imageBase64: string,
  imageMimeType: string
): Promise<VisionBoardOcrResult> {
  const systemPrompt = [
    'You are a Shogi board OCR assistant.',
    'Read the 9x9 Shogi board, pieces in hand (komadai), and turn from the image.',
    'Return ONLY a JSON object with:',
    '- "sfen": string (valid 9x9 Shogi SFEN: "<9 ranks> <b|w> <hands|-> 1")',
    '- "uncertainSquares": array of { "file": 1..9, "rank": 1..9, "reason": string } for any square where piece type, promotion, or ownership is ambiguous or occluded',
    '- "notes": optional short string',
  ].join('\n');

  const userPrompt =
    'Extract the Shogi position from this image as SFEN and list any uncertain squares.';

  const raw = await callByokLlm({
    systemPrompt,
    userPrompt,
    imageBase64,
    imageMimeType,
    jsonMode: true,
  });

  return parseVisionOcrResponse(raw);
}
