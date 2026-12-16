import { describe, expect, it } from 'vitest';
import type { KifuRecord } from '../types/kifuRecord';
import type { ShogiPlayerProfile } from '../types/player';
import {
  buildPlayerTraceSet,
  PLAYER_TRACE_UNLOCK_THRESHOLD,
} from './playerTraceSetBuilder';

function makePlayer(id = 'pro-1'): ShogiPlayerProfile {
  return {
    id,
    name: 'Pro Player',
    category: 'pro',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

function makeRecord(overrides: Partial<KifuRecord>): KifuRecord {
  return {
    id: 'rec-1',
    title: 'Sample Game',
    contentHash: 'hash-1',
    source: 'import',
    senteName: 'Pro Player',
    goteName: 'Opponent',
    openingId: 'yagura',
    openingName: '矢倉',
    totalPlies: 80,
    jkfJson: '{}',
    tags: [],
    isIncludedInTree: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('buildPlayerTraceSet', () => {
  it('stays locked below threshold and ignores deleted records', () => {
    const player = makePlayer('pro-1');
    const records: KifuRecord[] = [
      makeRecord({ id: 'g1', sentePlayerId: 'pro-1', winner: 'sente' }),
      makeRecord({
        id: 'g2-deleted',
        sentePlayerId: 'pro-1',
        deletedAt: '2026-01-02T00:00:00Z',
      }),
    ];

    const status = buildPlayerTraceSet(player, records);
    expect(status.totalGames).toBe(1);
    expect(status.isUnlocked).toBe(false);
    expect(status.remainingGames).toBe(PLAYER_TRACE_UNLOCK_THRESHOLD - 1);
    expect(status.progressPct).toBe(33);
  });

  it('unlocks at threshold, counts analyzed games, and prioritizes wins', () => {
    const player = makePlayer('pro-1');
    const records: KifuRecord[] = [
      makeRecord({
        id: 'loss-recent',
        title: 'Loss Recent',
        sentePlayerId: 'pro-1',
        winner: 'gote',
        matchDate: '2026-03-01',
        analysisStatus: 'completed',
      }),
      makeRecord({
        id: 'win-gote',
        title: 'Win Gote',
        gotePlayerId: 'pro-1',
        winner: 'gote',
        matchDate: '2026-02-01',
      }),
      makeRecord({
        id: 'win-sente-older',
        title: 'Win Sente Older',
        sentePlayerId: 'pro-1',
        winner: 'sente',
        matchDate: '2026-01-01',
      }),
    ];

    const status = buildPlayerTraceSet(player, records);
    expect(status.totalGames).toBe(3);
    expect(status.analyzedGamesCount).toBe(1);
    expect(status.isUnlocked).toBe(true);
    expect(status.remainingGames).toBe(0);
    expect(status.progressPct).toBe(100);
    expect(status.items.map((i) => i.recordId)).toEqual([
      'win-gote',
      'win-sente-older',
      'loss-recent',
    ]);
    expect(status.items[0]?.playerSide).toBe('gote');
    expect(status.items[0]?.isWin).toBe(true);
  });
});
