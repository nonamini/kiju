import { describe, it, expect } from 'vitest';
import {
  buildTranspositionMap,
  normalizePositionSfenKey,
} from './treeTranspositionLinks';

describe('treeTranspositionLinks', () => {
  it('normalizes SFEN by stripping move counter', () => {
    expect(
      normalizePositionSfenKey(
        'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1'
      )
    ).toBe('lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -');
  });

  it('groups transposed nodes and computes merged stats', () => {
    const map = buildTranspositionMap([
      {
        id: 'root-hirate',
        ply: 0,
        sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1',
        gameCount: 10,
        senteWins: 5,
        goteWins: 5,
        draws: 0,
      },
      {
        id: 'node-2-7g7f-3c3d',
        ply: 2,
        sfen: 'lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3',
        gameCount: 6,
        senteWins: 4,
        goteWins: 2,
        draws: 0,
      },
      {
        id: 'node-2-2g2f-3c3d',
        ply: 4,
        sfen: 'lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 5',
        gameCount: 4,
        senteWins: 2,
        goteWins: 2,
        draws: 0,
      },
      {
        id: 'node-unique',
        ply: 1,
        sfen: '9/9/9/9/9/9/9/9/9 w - 2',
        gameCount: 2,
        senteWins: 1,
        goteWins: 1,
        draws: 0,
      },
    ]);

    expect(map.has('root-hirate')).toBe(false);
    expect(map.has('node-unique')).toBe(false);
    const g1 = map.get('node-2-7g7f-3c3d');
    const g2 = map.get('node-2-2g2f-3c3d');
    expect(g1).toBeDefined();
    expect(g1).toBe(g2);
    expect(g1?.totalGameCount).toBe(10);
    expect(g1?.totalSenteWins).toBe(6);
    expect(g1?.totalGoteWins).toBe(4);
    expect(g1?.senteWinRatePct).toBe(60);
  });
});
