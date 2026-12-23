import { describe, expect, it } from 'vitest';
import { HIRATE_SFEN } from './positionEditor';
import { computeBoardDiffSquares } from './dualBoardDiff';

describe('dualBoardDiff', () => {
  it('returns empty array for identical SFENs', () => {
    expect(computeBoardDiffSquares(HIRATE_SFEN, HIRATE_SFEN)).toEqual([]);
  });

  it('returns differing squares for 1-move difference (7g7f)', () => {
    const after76Fu =
      'lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2';
    const diffs = computeBoardDiffSquares(HIRATE_SFEN, after76Fu);
    expect(diffs).toEqual([
      { x: 7, y: 6 },
      { x: 7, y: 7 },
    ]);
  });
});
