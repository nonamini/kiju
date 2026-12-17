import { describe, expect, it } from 'vitest';
import type { KifuRecord } from '../types/kifuRecord';
import type { TacticsNoteItem } from '../types/tacticsNote';
import {
  findMatchingTacticsNotes,
  groupPositionMatches,
} from './positionCrossReference';
import type { SfenReverseMatch } from './sfenReverseSearch';

function makeRecord(overrides: Partial<KifuRecord>): KifuRecord {
  return {
    id: 'rec-1',
    title: 'Test Game',
    contentHash: 'hash-1',
    senteName: 'Sente',
    goteName: 'Gote',
    openingId: 'op-1',
    openingName: 'Opening',
    isIncludedInTree: false,
    source: 'import',
    gameKind: 'self',
    winner: 'unknown',
    tags: [],
    totalPlies: 10,
    jkfJson: '{}',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('groupPositionMatches', () => {
  it('groups matches by gameKind and aggregates next-move stats', () => {
    const matches: SfenReverseMatch[] = [
      {
        record: makeRecord({ id: '1', gameKind: 'self', winner: 'sente' }),
        matchedPly: 2,
        nextMoveLabel: '▲７六歩',
      },
      {
        record: makeRecord({ id: '2', gameKind: 'pro', winner: 'gote' }),
        matchedPly: 2,
        nextMoveLabel: '▲７六歩',
      },
      {
        record: makeRecord({ id: '3', gameKind: 'ladies', winner: 'sente' }),
        matchedPly: 4,
        nextMoveLabel: '▲２六歩',
      },
      {
        record: makeRecord({ id: '4', gameKind: 'joseki', winner: 'unknown' }),
        matchedPly: 2,
      },
    ];

    const grouped = groupPositionMatches(matches);
    expect(grouped.all).toHaveLength(4);
    expect(grouped.myGames).toHaveLength(1);
    expect(grouped.proGames).toHaveLength(2);
    expect(grouped.studyGames).toHaveLength(1);

    expect(grouped.nextMoves).toEqual([
      { moveLabel: '▲７六歩', count: 2, senteWins: 1, goteWins: 1 },
      { moveLabel: '▲２六歩', count: 1, senteWins: 1, goteWins: 0 },
    ]);
  });
});

describe('findMatchingTacticsNotes', () => {
  it('matches tactics notes by SFEN and by linked kifuId', () => {
    const targetSfen =
      'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';
    const items: TacticsNoteItem[] = [
      {
        id: 'tactic-sfen',
        category: 'attacks',
        title: 'SFEN Match',
        tag: '居飛車',
        summary: '',
        sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 5',
      },
      {
        id: 'tactic-kifu',
        category: 'castles',
        title: 'Kifu Link Match',
        tag: '矢倉',
        summary: '',
        freeBlocks: [{ id: 'b1', type: 'kifu', kifuId: 'rec-99' }],
      },
      {
        id: 'tactic-none',
        category: 'custom',
        title: 'No Match',
        tag: '',
        summary: '',
      },
    ];

    const matched = findMatchingTacticsNotes(
      targetSfen,
      items,
      new Set(['rec-99'])
    );
    expect(matched).toHaveLength(2);
    expect(matched[0]).toMatchObject({
      item: { id: 'tactic-sfen' },
      matchedReason: 'sfen',
    });
    expect(matched[1]).toMatchObject({
      item: { id: 'tactic-kifu' },
      matchedReason: 'kifu_link',
    });
  });
});
