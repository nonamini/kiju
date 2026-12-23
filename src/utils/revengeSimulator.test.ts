import { describe, it, expect } from 'vitest';
import type { KifuRecord } from '../types/kifuRecord';
import {
  computeRevengeWinRate,
  extractOpeningCollapsePositions,
  extractRevengePositions,
  isRepeatedBlunder,
  loadOvercomeRevengeMap,
  recordRevengeAttempt,
} from './revengeSimulator';

const makeRecord = (overrides: Partial<KifuRecord>): KifuRecord => ({
  id: 'g1',
  contentHash: 'hash-g1',
  openingId: 'unclassified',
  openingName: 'Unclassified',
  isIncludedInTree: true,
  title: 'Self Game 1',
  source: 'studio',
  gameKind: 'self',
  senteName: 'Me',
  goteName: 'AI',
  winner: 'gote',
  totalPlies: 20,
  jkfJson: '{}',
  tags: [],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...overrides,
});

describe('revengeSimulator', () => {
  it('extracts Sente and Gote blunders >= 300cp from self games', () => {
    const rec = makeRecord({
      evaluations: {
        2: { scoreCp: 100, bestMove: '7g7f', depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
        3: { scoreCp: -250, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' }, // Sente dropped 350cp
        4: { scoreCp: 150, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' }, // Gote dropped 400cp (from -250 to +150)
      },
    });
    const res = extractRevengePositions([rec]);
    expect(res).toHaveLength(2);
    expect(res[0]?.blunderPly).toBe(4);
    expect(res[0]?.evalDropCp).toBe(400);
    expect(res[1]?.blunderPly).toBe(3);
    expect(res[1]?.evalDropCp).toBe(350);
  });

  it('ignores non-self games and sorts unovercome items first', () => {
    const proRec = makeRecord({
      id: 'pro1',
      gameKind: 'pro',
      evaluations: {
        2: { scoreCp: 0, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
        3: { scoreCp: -500, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
      },
    });
    const selfRec = makeRecord({
      id: 'self1',
      evaluations: {
        2: { scoreCp: 0, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
        3: { scoreCp: -600, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
        4: { scoreCp: 0, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
      },
    });
    const res = extractRevengePositions([proRec, selfRec], {
      'self1:3': '2026-01-02T00:00:00Z',
    });
    expect(res).toHaveLength(2);
    expect(res[0]?.id).toBe('self1:4');
    expect(res[0]?.overcome).toBe(false);
    expect(res[1]?.id).toBe('self1:3');
    expect(res[1]?.overcome).toBe(true);
  });

  it('detects repeated blunder USI moves', () => {
    expect(isRepeatedBlunder('7g7f', '7g7f')).toBe(true);
    expect(isRepeatedBlunder('2g2f', '7g7f')).toBe(false);
  });

  it('extracts first opening/middlegame collapse from even position', () => {
    const rec = makeRecord({
      id: 'open1',
      evaluations: {
        19: { scoreCp: 50, bestMove: '2g2f', depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
        20: { scoreCp: 450, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' }, // Gote dropped 400cp from even (+50)
        80: { scoreCp: -30000, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' }, // Endgame mate should be ignored
      },
    });
    const res = extractOpeningCollapsePositions([rec]);
    expect(res).toHaveLength(1);
    expect(res[0]?.blunderPly).toBe(20);
    expect(res[0]?.startPly).toBe(19);
    expect(res[0]?.evalDropCp).toBe(400);
  });

  it('tracks revenge attempts, wins, win rate, and marks overcome on win', () => {
    const afterLoss = recordRevengeAttempt('g1:20', false);
    expect(afterLoss['g1:20']?.attempts).toBe(1);
    expect(afterLoss['g1:20']?.wins).toBe(0);
    expect(computeRevengeWinRate(afterLoss['g1:20'])).toBe(0);

    const afterWin = recordRevengeAttempt('g1:20', true);
    expect(afterWin['g1:20']?.attempts).toBe(2);
    expect(afterWin['g1:20']?.wins).toBe(1);
    expect(computeRevengeWinRate(afterWin['g1:20'])).toBe(50);
    expect(loadOvercomeRevengeMap()['g1:20']).toBeTruthy();
  });

  it('excludes blunders where mover remains clearly winning (>= +500cp)', () => {
    const rec = makeRecord({
      id: 'win-miss-mate',
      evaluations: {
        31: { scoreCp: -29996, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' },
        32: { scoreCp: -3322, depth: 12, evaluatedAt: '2026-01-01T00:00:00Z' }, // Gote missed mate but still +3322cp
      },
    });
    expect(extractRevengePositions([rec])).toEqual([]);
  });
});
