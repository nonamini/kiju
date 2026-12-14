import { describe, it, expect } from 'vitest';
import type { TacticsNoteItem } from '../types/tacticsNote';
import {
  buildGuidedSparringConfig,
  resolveGuidedAiMove,
} from './guidedSparring';

const BASE_TACTIC: TacticsNoteItem = {
  id: 'tactic-1',
  title: 'Yagura Opening',
  category: 'attacks',
  tag: 'yagura',
  summary: 'Yagura opening',
  moves: ['7g7f', '8c8d', '7i6h', '3c3d', '6g6f'],
  updatedAt: '2026-01-01T00:00:00Z',
};

describe('guidedSparring', () => {
  it('returns null for tactics with no moves', () => {
    const empty: TacticsNoteItem = { ...BASE_TACTIC, moves: [] };
    expect(buildGuidedSparringConfig(empty, 0)).toBeNull();
  });

  it('computes freePlayFromPly based on stopOffset (0, 1, 2)', () => {
    expect(buildGuidedSparringConfig(BASE_TACTIC, 0)?.freePlayFromPly).toBe(5);
    expect(buildGuidedSparringConfig(BASE_TACTIC, 1)?.freePlayFromPly).toBe(4);
    expect(buildGuidedSparringConfig(BASE_TACTIC, 2)?.freePlayFromPly).toBe(3);
  });

  it('returns the next guided move while on-line', () => {
    const config = buildGuidedSparringConfig(BASE_TACTIC, 0);
    const res = resolveGuidedAiMove(config, ['7g7f'], 1);
    expect(res).toEqual({
      moveUsi: '8c8d',
      isGuidedActive: true,
      remainingGuidedPlies: 4,
      reason: 'guiding',
    });
  });

  it('returns completed when currentPly reaches freePlayFromPly', () => {
    const config = buildGuidedSparringConfig(BASE_TACTIC, 1);
    const res = resolveGuidedAiMove(
      config,
      ['7g7f', '8c8d', '7i6h', '3c3d'],
      4
    );
    expect(res).toEqual({
      moveUsi: null,
      isGuidedActive: false,
      remainingGuidedPlies: 0,
      reason: 'completed',
    });
  });

  it('returns deviated when user plays an off-book move', () => {
    const config = buildGuidedSparringConfig(BASE_TACTIC, 0);
    const res = resolveGuidedAiMove(config, ['2g2f'], 1);
    expect(res).toEqual({
      moveUsi: null,
      isGuidedActive: false,
      remainingGuidedPlies: 0,
      reason: 'deviated',
    });
  });

  it('continues guiding along a tactic branch when user plays a branch move', () => {
    const withBranch: TacticsNoteItem = {
      ...BASE_TACTIC,
      branches: [
        {
          id: 'b1',
          name: 'Branch 1',
          moves: ['7g7f', '3c3d', '2g2f', '4a3b'],
        },
      ],
    };
    const config = buildGuidedSparringConfig(withBranch, 0);
    const res = resolveGuidedAiMove(config, ['7g7f', '3c3d', '2g2f'], 3);
    expect(res).toEqual({
      moveUsi: '4a3b',
      isGuidedActive: true,
      remainingGuidedPlies: 1,
      reason: 'guiding',
    });
  });
});
