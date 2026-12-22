import { describe, expect, it } from 'vitest';
import { HIRATE_SFEN } from './positionEditor';
import {
  parseVisionOcrResponse,
  validateSfenPieceCounts,
} from './visionBoardOcr';

describe('visionBoardOcr', () => {
  it('validates HIRATE_SFEN with zero violations', () => {
    const res = validateSfenPieceCounts(HIRATE_SFEN);
    expect(res.sfenValid).toBe(true);
    expect(res.valid).toBe(true);
    expect(res.violations).toEqual([]);
    expect(res.counts.K).toBe(2);
    expect(res.counts.R).toBe(2);
    expect(res.counts.P).toBe(18);
  });

  it('detects piece count violations when extra Rooks or Pawns exist', () => {
    // HIRATE_SFEN already has 2 Rooks and 18 Pawns; adding R and 2P in hand exceeds limits.
    const invalidSfen =
      'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b R2P 1';
    const res = validateSfenPieceCounts(invalidSfen);
    expect(res.sfenValid).toBe(true);
    expect(res.valid).toBe(false);
    expect(res.violations).toEqual([
      { piece: 'R', count: 3, max: 2 },
      { piece: 'P', count: 20, max: 18 },
    ]);
  });

  it('parses fenced JSON OCR response and converts file/rank to col/row', () => {
    const raw = [
      '```json',
      JSON.stringify({
        sfen: HIRATE_SFEN,
        uncertainSquares: [
          { file: 7, rank: 6, reason: 'blurry pawn' },
          { file: 99, rank: 1, reason: 'invalid coord should be ignored' },
        ],
        notes: 'Clear diagram',
      }),
      '```',
    ].join('\n');

    const parsed = parseVisionOcrResponse(raw);
    expect(parsed.sfen).toBe(HIRATE_SFEN);
    expect(parsed.validation.valid).toBe(true);
    expect(parsed.uncertainSquares).toEqual([
      { file: 7, rank: 6, col: 2, row: 5, reason: 'blurry pawn' },
    ]);
    expect(parsed.notes).toBe('Clear diagram');
  });

  it('assembles deterministic SFEN from coordinate-list pieces and hands', () => {
    const raw = JSON.stringify({
      turn: 'w',
      pieces: [
        { file: 5, rank: 1, piece: '玉', owner: 'w' },
        { file: 5, rank: 9, piece: 'K', owner: 'b' },
        { file: 2, rank: 3, piece: 'と', owner: 'b' },
        { file: 8, rank: 2, piece: '龍', owner: 'w' },
      ],
      hands: {
        b: { G: 1, P: 2 },
        w: { 角: 1 },
      },
      uncertainSquares: [],
    });

    const parsed = parseVisionOcrResponse(raw);
    expect(parsed.sfen).toBe('4k4/1+r7/7+P1/9/9/9/9/9/4K4 w G2Pb 1');
    expect(parsed.validation.valid).toBe(true);
  });
});
