import { describe, it, expect } from 'vitest';
import type { KifuRecord } from '../types/kifuRecord';
import {
  scanRepertoireGaps,
  scanRepertoireGapsAsync,
} from './repertoireGapScanner';

const makeRecord = (overrides: Partial<KifuRecord>): KifuRecord => ({
  id: 'g1',
  contentHash: 'hash-g1',
  openingId: 'unclassified',
  openingName: 'Unclassified',
  isIncludedInTree: true,
  title: 'Repertoire 1',
  source: 'studio',
  gameKind: 'self',
  senteName: 'Me',
  goteName: 'Opponent',
  winner: 'unknown',
  totalPlies: 10,
  jkfJson: '{}',
  tags: [],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...overrides,
});

describe('repertoireGapScanner', () => {
  it('detects losing_line and unresearched_branch', () => {
    const rec = makeRecord({
      openingLine: [
        { usi: '7g7f', japaneseMove: '▲７六歩', sfen: 's1' },
        { usi: '3c3d', japaneseMove: '△３四歩', sfen: 's2' },
      ],
      evaluations: {
        1: { scoreCp: 50, bestMove: '2g2f', depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
        2: { scoreCp: 320, bestMove: '8c8d', depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
      },
    });
    const gaps = scanRepertoireGaps([rec]);
    expect(gaps.some((g) => g.kind === 'losing_line' && g.ply === 2)).toBe(true);
    expect(gaps.some((g) => g.kind === 'unresearched_branch' && g.ply === 1)).toBe(true);
  });

  it('supports AbortSignal in async scan', async () => {
    const controller = new AbortController();
    controller.abort();
    const rec = makeRecord({
      evaluations: {
        2: { scoreCp: 400, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
      },
    });
    const gaps = await scanRepertoireGapsAsync([rec], {
      signal: controller.signal,
    });
    expect(gaps).toHaveLength(0);
  });
});
