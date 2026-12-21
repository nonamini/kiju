import { describe, it, expect } from 'vitest';
import {
  detectNoveltiesForImportedGames,
  detectNoveltyAgainstTree,
} from './noveltyDetector';
import type { OpeningTreeIndexNode } from './openingTreeIndex';

const makeLine = (moves: Array<[string, string]>) =>
  moves.map(([usi, japaneseMove]) => ({
    usi,
    japaneseMove,
    sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1',
  }));

describe('noveltyDetector', () => {
  it('detects novelty at ply 3 against an existing tree', () => {
    const existing = [
      {
        id: 'g1',
        jkfJson: '{}',
        openingLine: makeLine([
          ['7g7f', '▲７六歩'],
          ['3c3d', '△３四歩'],
          ['2g2f', '▲２六歩'],
        ]),
      },
    ];
    const imported = [
      {
        id: 'g2',
        title: 'New Study',
        jkfJson: '{}',
        openingLine: makeLine([
          ['7g7f', '▲７六歩'],
          ['3c3d', '△３四歩'],
          ['6g6f', '▲６六歩'],
        ]),
      },
    ];

    const res = detectNoveltiesForImportedGames(existing, imported);
    expect(res).toHaveLength(1);
    expect(res[0]?.noveltyPly).toBe(3);
    expect(res[0]?.noveltyMove).toBe('▲６六歩');
    expect(res[0]?.matchedPlies).toBe(2);
  });

  it('returns null noveltyPly when imported game fully matches existing tree', () => {
    const existing = [
      {
        id: 'g1',
        jkfJson: '{}',
        openingLine: makeLine([
          ['7g7f', '▲７六歩'],
          ['3c3d', '△３四歩'],
        ]),
      },
    ];
    const imported = [
      {
        id: 'g2',
        title: 'Exact Match',
        jkfJson: '{}',
        openingLine: makeLine([
          ['7g7f', '▲７六歩'],
          ['3c3d', '△３四歩'],
        ]),
      },
    ];

    const res = detectNoveltiesForImportedGames(existing, imported);
    expect(res).toHaveLength(0);
  });

  it('detects novelty at ply 1 against an empty tree', () => {
    const emptyRoot: OpeningTreeIndexNode = {
      ply: 0,
      usi: 'root',
      japaneseMove: '平手初期局面',
      sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1',
      gameIds: [],
      children: [],
    };
    const res = detectNoveltyAgainstTree(emptyRoot, {
      id: 'g1',
      title: 'First Game',
      jkfJson: '{}',
      openingLine: makeLine([['2g2f', '▲２六歩']]),
    });
    expect(res.noveltyPly).toBe(1);
    expect(res.noveltyMove).toBe('▲２六歩');
  });
});
