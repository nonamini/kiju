import { describe, it, expect } from 'vitest';
import { evaluateProcessAwards } from './processAwards';

describe('processAwards', () => {
  it('returns empty array for very short games without research depth', () => {
    expect(evaluateProcessAwards({ totalPlies: 8, hintsUsedCount: 1 })).toEqual([]);
  });

  it('awards research_depth, zero_blunders, and longer_than_previous up to 3 awards', () => {
    const awards = evaluateProcessAwards({
      totalPlies: 75,
      hintsUsedCount: 0,
      researchDepthPlies: 12,
      researchReproductionPct: 80,
      userBlunderCount: 0,
      previousMatchPlies: 50,
    });
    expect(awards.map((a) => a.id)).toEqual([
      'research_depth',
      'zero_blunders',
      'longer_than_previous',
    ]);
  });

  it('awards tenacious_fight and no_hints when applicable', () => {
    const awards = evaluateProcessAwards({
      totalPlies: 64,
      hintsUsedCount: 0,
      userBlunderCount: 2,
    });
    expect(awards.map((a) => a.id)).toEqual(['tenacious_fight', 'no_hints']);
  });
});
