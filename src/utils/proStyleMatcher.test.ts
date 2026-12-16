import { describe, expect, it } from 'vitest';
import type { KifuOpeningMove, KifuRecord } from '../types/kifuRecord';
import type { ShogiPlayerProfile } from '../types/player';
import { buildProStyleDiagnosis } from './proStyleMatcher';

function makeMove(usi: string, sfen: string): KifuOpeningMove {
  return { usi, japaneseMove: usi, sfen };
}

function makeRecord(overrides: Partial<KifuRecord>): KifuRecord {
  return {
    id: 'rec-1',
    title: 'Sample Game',
    contentHash: 'hash-1',
    source: 'import',
    senteName: 'Sente',
    goteName: 'Gote',
    openingId: 'yagura',
    openingName: '矢倉',
    totalPlies: 4,
    jkfJson: '{}',
    tags: [],
    isIncludedInTree: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makePlayer(
  overrides: Partial<ShogiPlayerProfile>
): ShogiPlayerProfile {
  return {
    id: 'pro-1',
    name: 'Pro A',
    category: 'pro',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('buildProStyleDiagnosis', () => {
  it('returns empty matches when user has no opening lines', () => {
    const summary = buildProStyleDiagnosis([], []);
    expect(summary.userGamesCount).toBe(0);
    expect(summary.proPlayersEvaluated).toBe(0);
    expect(summary.matches).toEqual([]);
  });

  it('ranks pro players by opening/midgame move match rate and recommends model games', () => {
    const sharedLine = [
      makeMove('7g7f', 'sfen-1'),
      makeMove('8c8d', 'sfen-2'),
      makeMove('2g2f', 'sfen-3'),
      makeMove('3c3d', 'sfen-4'),
    ];
    const partialLine = [
      makeMove('7g7f', 'sfen-1'),
      makeMove('3c3d', 'sfen-alt-2'),
      makeMove('2g2f', 'sfen-alt-3'),
      makeMove('4c4d', 'sfen-alt-4'),
    ];

    const records: KifuRecord[] = [
      makeRecord({
        id: 'user-self-1',
        gameKind: 'self',
        isIncludedInTree: true,
        openingName: '矢倉',
        openingLine: sharedLine,
      }),
      makeRecord({
        id: 'pro-a-game-1',
        title: 'Pro A vs Opponent',
        gameKind: 'pro',
        sentePlayerId: 'pro-a',
        openingName: '矢倉',
        openingLine: sharedLine,
      }),
      makeRecord({
        id: 'pro-b-game-1',
        title: 'Pro B vs Opponent',
        gameKind: 'pro',
        gotePlayerId: 'pro-b',
        openingName: '角換わり',
        openingLine: partialLine,
      }),
      makeRecord({
        id: 'deleted-pro-game',
        title: 'Deleted Game',
        gameKind: 'pro',
        sentePlayerId: 'pro-b',
        deletedAt: '2026-01-02T00:00:00Z',
        openingLine: sharedLine,
      }),
    ];

    const players: ShogiPlayerProfile[] = [
      makePlayer({ id: 'pro-a', name: 'Pro A', title: '九段' }),
      makePlayer({ id: 'pro-b', name: 'Pro B', title: '八段' }),
      makePlayer({ id: 'user-1', name: 'User', category: 'user', isOwner: true }),
    ];

    const summary = buildProStyleDiagnosis(records, players);
    expect(summary.userGamesCount).toBe(1);
    expect(summary.proPlayersEvaluated).toBe(2);
    expect(summary.matches).toHaveLength(2);
    expect(summary.matches[0]?.playerId).toBe('pro-a');
    expect(summary.matches[0]?.matchRatePct).toBe(100);
    expect(summary.matches[0]?.sharedOpenings).toEqual(['矢倉']);
    expect(summary.matches[0]?.recommendedGames[0]?.recordId).toBe('pro-a-game-1');
    expect(summary.matches[0]?.recommendedGames[0]?.matchedUserGame).toEqual({
      recordId: 'user-self-1',
      title: 'Sample Game',
      matchedPlies: 4,
    });
    expect(summary.matches[1]?.playerId).toBe('pro-b');
    expect(summary.matches[1]?.matchRatePct).toBe(25);
  });

  it('excludes pro games with isIncludedInTree from user games so they do not self-match 100%', () => {
    const proLine = [
      makeMove('7g7f', 'sfen-1'),
      makeMove('8c8d', 'sfen-2'),
    ];
    const records: KifuRecord[] = [
      makeRecord({
        id: 'pro-tree-game',
        title: 'Pro Tree Game',
        gameKind: 'pro',
        isIncludedInTree: true,
        sentePlayerId: 'pro-a',
        openingLine: proLine,
      }),
    ];
    const players: ShogiPlayerProfile[] = [
      makePlayer({ id: 'pro-a', name: 'Pro A' }),
    ];

    const summary = buildProStyleDiagnosis(records, players);
    expect(summary.userGamesCount).toBe(0);
    expect(summary.matches).toEqual([]);
  });
});
