import { describe, it, expect, beforeEach } from 'vitest';
import type { TacticsNoteItem } from '../types/tacticsNote';
import { getSafeStorage } from './matchHistoryStorage';
import {
  BRANCH_MASTERY_STORAGE_KEY,
  computeTreeGrowthSummary,
  loadBranchMasteryMap,
  recordBranchMatchOutcome,
} from './branchMastery';

const SAMPLE_TACTICS: TacticsNoteItem[] = [
  {
    id: 't1',
    title: 'Yagura',
    category: 'attacks',
    tag: 'yagura',
    summary: 'Yagura',
    moves: ['7g7f', '8c8d'],
    branches: [{ id: 'b1', name: 'Side', moves: ['7g7f', '3c3d'] }],
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

describe('branchMastery', () => {
  beforeEach(() => {
    getSafeStorage().removeItem(BRANCH_MASTERY_STORAGE_KEY);
  });

  it('promotes unverified -> tested -> mastered based on real match outcomes', () => {
    const first = recordBranchMatchOutcome({
      tacticId: 't1',
      tacticTitle: 'Yagura',
      reproductionRatePct: 50,
      didSurviveEvenOrWin: false,
    });
    expect(first.stage).toBe('tested');

    const second = recordBranchMatchOutcome({
      tacticId: 't1',
      tacticTitle: 'Yagura',
      reproductionRatePct: 80,
      didSurviveEvenOrWin: true,
    });
    expect(second.stage).toBe('tested');

    const third = recordBranchMatchOutcome({
      tacticId: 't1',
      tacticTitle: 'Yagura',
      reproductionRatePct: 90,
      didSurviveEvenOrWin: true,
    });
    expect(third.stage).toBe('mastered');
  });

  it('computes tree growth summary from tactics and mastery map', () => {
    recordBranchMatchOutcome({
      tacticId: 't1',
      tacticTitle: 'Yagura',
      reproductionRatePct: 80,
      didSurviveEvenOrWin: true,
    });
    const summary = computeTreeGrowthSummary(SAMPLE_TACTICS, loadBranchMasteryMap());
    expect(summary).toEqual({
      totalBranches: 2,
      unverifiedCount: 1,
      testedCount: 1,
      masteredCount: 0,
      growthStage: 'sprout',
    });
  });
});
