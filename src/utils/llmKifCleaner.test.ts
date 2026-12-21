import { describe, it, expect } from 'vitest';
import { validateKifMoves } from './llmKifCleaner';

describe('llmKifCleaner', () => {
  it('validates a legal KIF sequence', () => {
    const kif = [
      '手合割：平手',
      '先手：先手A',
      '後手：後手B',
      '手数----指手---------消費時間--',
      '   1 ７六歩(77)',
      '   2 ３四歩(33)',
      '   3 ２六歩(27)',
    ].join('\n');
    const res = validateKifMoves(kif);
    expect(res.isValid).toBe(true);
    expect(res.validMoveCount).toBe(3);
  });

  it('locates errorPly and provides partialValidKif on illegal move', () => {
    const kif = [
      '手合割：平手',
      '手数----指手---------消費時間--',
      '   1 ７六歩(77)',
      '   2 ３四歩(33)',
      '   3 ９九玉(59)', // illegal jump
    ].join('\n');
    const res = validateKifMoves(kif);
    expect(res.isValid).toBe(false);
    expect(res.validMoveCount).toBe(2);
    expect(res.errorPly).toBe(3);
    expect(res.partialValidKif).toContain('2 ３四歩(33)');
    expect(res.partialValidKif).not.toContain('9九玉');
  });
});
