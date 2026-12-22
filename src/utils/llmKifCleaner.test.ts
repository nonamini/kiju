import { describe, it, expect } from 'vitest';
import {
  normalizeKi2Text,
  preSortNumberedLinesIfReverse,
  resolvePlayerNameFromProfiles,
  tryDeterministicCleanseToKi2,
  validateKifMoves,
} from './llmKifCleaner';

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

  it('validates a legal KI2 sequence without source coordinates', () => {
    const ki2 = [
      '手合割：平手',
      '先手：深浦九段',
      '後手：羽生九段',
      '▲２六歩 △８四歩 ▲７六歩 △３二金',
    ].join('\n');
    const res = validateKifMoves(ki2);
    expect(res.isValid).toBe(true);
    expect(res.validMoveCount).toBe(4);
  });

  it('locates errorPly and provides partialValidKif on illegal KIF move', () => {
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
    expect(res.partialValidKif).not.toContain('９九玉');
  });

  it('locates errorPly and provides partialValidKif on illegal KI2 move', () => {
    const ki2 = '手合割：平手\n▲２六歩 △８四歩 ▲９九玉';
    const res = validateKifMoves(ki2);
    expect(res.isValid).toBe(false);
    expect(res.validMoveCount).toBe(2);
    expect(res.errorPly).toBe(3);
    expect(res.partialValidKif).toContain('▲２六歩 △８四歩');
    expect(res.partialValidKif).not.toContain('▲９九玉');
  });

  it('normalizes full-width/half-width digit ranks in KI2 moves', () => {
    expect(normalizeKi2Text('▲７７角 △84歩')).toBe('▲７七角 △８四歩');
  });

  it('pre-sorts reverse-ordered numbered move lines into ascending order', () => {
    const rev = ['先手▲深浦', '4手 △32金', '3手 ▲76歩', '2手 △84歩', '1手 ▲26歩'].join('\n');
    const sorted = preSortNumberedLinesIfReverse(rev);
    expect(sorted.indexOf('1手 ▲26歩')).toBeLessThan(sorted.indexOf('4手 △32金'));
  });

  it('deterministically parses reverse-ordered broadcast logs without LLM', () => {
    const broadcast = [
      '△投了　23時25分',
      '後手△羽生九段　先手▲深浦九段',
      '4手　51%　△32金 0:01',
      '　相雁木',
      '3手　51%　▲76歩',
      '2手　51%　△84歩',
      '1手　51%　▲26歩',
    ].join('\n');
    const res = tryDeterministicCleanseToKi2(broadcast);
    expect(res).not.toBeNull();
    expect(res?.validation.isValid).toBe(true);
    expect(res?.validation.validMoveCount).toBeGreaterThanOrEqual(4);
    expect(res?.kifText).toContain('先手：深浦九段');
    expect(res?.kifText).toContain('後手：羽生九段');
    expect(res?.kifText).toContain('*相雁木');
    expect(res?.kifText).toContain('まで4手で先手の勝ち');
  });

  it('expands abbreviated player names from registered profiles', () => {
    const expanded = resolvePlayerNameFromProfiles('羽生九段', [
      {
        id: 'p1',
        name: '羽生善治',
        category: 'pro',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]);
    expect(expanded).toBe('羽生善治 九段');
  });
});
