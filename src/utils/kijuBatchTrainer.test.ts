import { describe, expect, it } from 'vitest';
import type { KifuRecord } from '../types/kifuRecord';
import { extractKijuTrainingLines } from './kijuBatchTrainer';

function makeRecord(overrides: Partial<KifuRecord> = {}): KifuRecord {
  const jkf = {
    header: {},
    moves: [
      {},
      { move: { from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, piece: 'FU', color: 0 } },
      { move: { from: { x: 3, y: 3 }, to: { x: 3, y: 4 }, piece: 'FU', color: 1 } },
      { move: { from: { x: 2, y: 7 }, to: { x: 2, y: 6 }, piece: 'FU', color: 0 } },
      { move: { from: { x: 8, y: 3 }, to: { x: 8, y: 4 }, piece: 'FU', color: 1 } },
      { move: { from: { x: 2, y: 6 }, to: { x: 2, y: 5 }, piece: 'FU', color: 0 } },
      { move: { from: { x: 8, y: 4 }, to: { x: 8, y: 5 }, piece: 'FU', color: 1 } },
    ],
  };

  return {
    id: 'kifu-1',
    title: 'Test Game',
    contentHash: 'hash-1',
    source: 'import',
    senteName: 'Player A',
    goteName: 'Player B',
    sentePlayerId: 'p-a',
    gotePlayerId: 'p-b',
    openingId: 'yagura',
    openingName: '矢倉',
    winner: 'sente',
    totalPlies: 6,
    jkfJson: JSON.stringify(jkf),
    tags: [],
    isIncludedInTree: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('extractKijuTrainingLines', () => {
  it('extracts Hirate kifu with winner and @scoreCp annotations', () => {
    const rec = makeRecord({
      evaluations: {
        1: { scoreCp: 25, depth: 10, evaluatedAt: '2026-01-01T00:00:00Z' },
        6: { scoreCp: 120, isMate: true, matePly: 3, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
      },
    });
    const res = extractKijuTrainingLines([rec]);
    expect(res.gameCount).toBe(1);
    expect(res.analyzedGameCount).toBe(1);
    expect(res.totalMoves).toBe(6);
    expect(res.lines[0]).toBe(
      'startpos\t1.00\t7g7f@25 3c3d 2g2f 8c8d 2f2e 8d8e@10000',
    );
  });

  it('filters by playerId or playerName for player-specific training', () => {
    const r1 = makeRecord({ id: '1', sentePlayerId: 'p-target', gotePlayerId: 'p-other' });
    const r2 = makeRecord({ id: '2', sentePlayerId: 'p-x', gotePlayerId: 'p-y', senteName: 'Other', goteName: 'Nobody' });
    const res = extractKijuTrainingLines([r1, r2], { playerId: 'p-target' });
    expect(res.gameCount).toBe(1);
  });

  it('skips deleted or short (< 6 moves) records', () => {
    const deleted = makeRecord({ id: 'del', deletedAt: '2026-01-02T00:00:00Z' });
    const shortJkf = JSON.stringify({
      header: {},
      moves: [{}, { move: { from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, piece: 'FU', color: 0 } }],
    });
    const shortRec = makeRecord({ id: 'short', jkfJson: shortJkf });
    const res = extractKijuTrainingLines([deleted, shortRec]);
    expect(res.gameCount).toBe(0);
    expect(res.lines).toEqual([]);
  });
});
