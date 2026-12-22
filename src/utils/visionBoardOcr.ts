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
  serializePositionSfen,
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

const KANJI_PIECE_MAP: Record<string, { base: PieceBase; promoted: boolean }> = {
  玉: { base: 'K', promoted: false },
  王: { base: 'K', promoted: false },
  飛: { base: 'R', promoted: false },
  龍: { base: 'R', promoted: true },
  竜: { base: 'R', promoted: true },
  角: { base: 'B', promoted: false },
  馬: { base: 'B', promoted: true },
  金: { base: 'G', promoted: false },
  銀: { base: 'S', promoted: false },
  成銀: { base: 'S', promoted: true },
  全: { base: 'S', promoted: true },
  桂: { base: 'N', promoted: false },
  成桂: { base: 'N', promoted: true },
  圭: { base: 'N', promoted: true },
  香: { base: 'L', promoted: false },
  成香: { base: 'L', promoted: true },
  杏: { base: 'L', promoted: true },
  歩: { base: 'P', promoted: false },
  と: { base: 'P', promoted: true },
};

export function normalizeOcrPiece(
  rawPiece: string,
  promotedFlag?: boolean
): { base: PieceBase; promoted: boolean } | null {
  const trimmed = rawPiece.trim();
  if (!trimmed) return null;
  const kanji = KANJI_PIECE_MAP[trimmed];
  if (kanji) {
    return {
      base: kanji.base,
      promoted: Boolean(promotedFlag || kanji.promoted),
    };
  }
  const hasPlus = trimmed.startsWith('+');
  const upper = (hasPlus ? trimmed.slice(1) : trimmed).toUpperCase();
  if (PIECE_ORDER.includes(upper as PieceBase)) {
    const base = upper as PieceBase;
    const canPromote = base !== 'K' && base !== 'G';
    return {
      base,
      promoted: canPromote && Boolean(promotedFlag || hasPlus),
    };
  }
  return null;
}

export interface OcrBoardPieceInput {
  file?: unknown;
  rank?: unknown;
  piece?: unknown;
  promoted?: unknown;
  owner?: unknown;
}

export function buildSfenFromOcrPieces(
  pieces: OcrBoardPieceInput[],
  handsRaw?: unknown,
  turnRaw?: unknown
): string {
  const board: string[][] = Array.from({ length: 9 }, () => Array(9).fill(''));
  for (const item of pieces) {
    if (!item || typeof item !== 'object') continue;
    const file = Number(item.file);
    const rank = Number(item.rank);
    if (
      !Number.isInteger(file) ||
      !Number.isInteger(rank) ||
      file < 1 ||
      file > 9 ||
      rank < 1 ||
      rank > 9
    ) {
      continue;
    }
    const norm =
      typeof item.piece === 'string'
        ? normalizeOcrPiece(item.piece, Boolean(item.promoted))
        : null;
    if (!norm) continue;
    const owner = item.owner === 'w' ? 'w' : 'b';
    const letter = owner === 'w' ? norm.base.toLowerCase() : norm.base;
    const cell = norm.promoted ? `+${letter}` : letter;
    const col = 9 - file;
    const row = rank - 1;
    board[row]![col] = cell;
  }

  const hand: Record<string, number> = {};
  if (handsRaw && typeof handsRaw === 'object') {
    const hObj = handsRaw as { b?: unknown; w?: unknown };
    for (const [side, isGote] of [
      [hObj.b, false],
      [hObj.w, true],
    ] as const) {
      if (!side || typeof side !== 'object') continue;
      for (const [k, v] of Object.entries(side as Record<string, unknown>)) {
        const norm = normalizeOcrPiece(k, false);
        const count = Number(v);
        if (!norm || norm.base === 'K' || !Number.isFinite(count) || count <= 0) {
          continue;
        }
        const key = isGote ? norm.base.toLowerCase() : norm.base;
        hand[key] = (hand[key] ?? 0) + Math.floor(count);
      }
    }
  }

  const turn: 'b' | 'w' = turnRaw === 'w' ? 'w' : 'b';
  return serializePositionSfen({ board, turn, hand });
}

export function parseVisionOcrResponse(rawText: string): VisionBoardOcrResult {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned) as {
    sfen?: unknown;
    pieces?: unknown;
    hands?: unknown;
    turn?: unknown;
    uncertainSquares?: unknown;
    notes?: unknown;
  };

  const sfen = Array.isArray(parsed.pieces)
    ? buildSfenFromOcrPieces(
        parsed.pieces as OcrBoardPieceInput[],
        parsed.hands,
        parsed.turn
      )
    : typeof parsed.sfen === 'string'
      ? parsed.sfen.trim()
      : '';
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
    'Read the 9x9 Shogi board square-by-square (file 9 is leftmost column, file 1 is rightmost column; rank 1 is top row, rank 9 is bottom row).',
    'Pieces pointing UP belong to Sente ("b"). Pieces pointing DOWN belong to Gote ("w").',
    'Return ONLY a JSON object with:',
    '- "turn": "b" | "w"',
    '- "pieces": array of { "file": 1..9, "rank": 1..9, "piece": "K"|"R"|"B"|"G"|"S"|"N"|"L"|"P", "promoted": boolean, "owner": "b"|"w" } for every occupied square on the board',
    '- "hands": { "b": { "R": 0, "B": 0, "G": 0, "S": 0, "N": 0, "L": 0, "P": 0 }, "w": { "R": 0, "B": 0, "G": 0, "S": 0, "N": 0, "L": 0, "P": 0 } }',
    '- "uncertainSquares": array of { "file": 1..9, "rank": 1..9, "reason": string } for any square where piece type, promotion, or ownership is ambiguous or occluded',
    '- "notes": optional short string',
  ].join('\n');

  const userPrompt =
    'Extract all occupied squares, pieces in hand, turn, and uncertain squares from this Shogi board image.';

  const raw = await callByokLlm({
    systemPrompt,
    userPrompt,
    imageBase64,
    imageMimeType,
    jsonMode: true,
  });

  return parseVisionOcrResponse(raw);
}
