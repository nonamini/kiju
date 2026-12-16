import { describe, expect, it } from 'vitest';
import { createInitialPlayer } from './useBoardSession';

const SAMPLE_KIF = `手合割：平手
手数----指手---------消費時間--
   1 ７六歩(77)   ( 0:01/00:00:01)
   2 ３四歩(33)   ( 0:01/00:00:01)
   3 ２六歩(27)   ( 0:01/00:00:02)
`;

describe('useBoardSession helpers', () => {
  it('creates independent JKFPlayer instances with separate ply states', () => {
    const p1 = createInitialPlayer(SAMPLE_KIF);
    const p2 = createInitialPlayer(SAMPLE_KIF);

    p1.goto(2);
    p2.goto(1);

    expect(p1.tesuu).toBe(2);
    expect(p2.tesuu).toBe(1);
    expect(p1.getMaxTesuu()).toBe(3);
  });
});
