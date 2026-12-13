import { describe, it, expect } from 'vitest';
import { computeTreeSyncDiff, type OpeningTreeGameInput } from './openingTreeIndex';

function makeGame(id: string, moves: Array<[string, string]>): OpeningTreeGameInput {
  return {
    id,
    jkfJson: '',
    openingLine: moves.map(([usi, japaneseMove], idx) => ({
      ply: idx + 1,
      usi,
      japaneseMove,
      sfen: '',
    })),
  };
}

describe('computeTreeSyncDiff', () => {
  const existing: OpeningTreeGameInput[] = [
    makeGame('g1', [
      ['7g7f', '▲７六歩'],
      ['8c8d', '△８四歩'],
      ['2g2f', '▲２六歩'],
    ]),
    makeGame('g2', [
      ['7g7f', '▲７六歩'],
      ['8c8d', '△８四歩'],
      ['7i6h', '▲６八銀'],
    ]),
  ];

  it('detects matched ply, game count, and new branch Japanese move', () => {
    const imported = makeGame('g-new', [
      ['7g7f', '▲７六歩'],
      ['8c8d', '△８四歩'],
      ['5g5f', '▲５六歩'],
    ]);

    const diff = computeTreeSyncDiff(existing, imported);
    expect(diff).toEqual({
      matchedUpToPly: 2,
      newBranchPly: 3,
      newBranchJapaneseMove: '▲５六歩',
      matchedGamesCount: 2,
    });
  });

  it('returns null newBranchPly when fully matched', () => {
    const imported = makeGame('g-full', [
      ['7g7f', '▲７六歩'],
      ['8c8d', '△８四歩'],
    ]);

    const diff = computeTreeSyncDiff(existing, imported);
    expect(diff).toEqual({
      matchedUpToPly: 2,
      newBranchPly: null,
      newBranchJapaneseMove: null,
      matchedGamesCount: 2,
    });
  });

  it('handles empty existing tree', () => {
    const imported = makeGame('g-first', [['7g7f', '▲７六歩']]);
    const diff = computeTreeSyncDiff([], imported);
    expect(diff).toEqual({
      matchedUpToPly: 0,
      newBranchPly: 1,
      newBranchJapaneseMove: '▲７六歩',
      matchedGamesCount: 0,
    });
  });
});
