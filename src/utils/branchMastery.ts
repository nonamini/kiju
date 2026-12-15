/**
 * Per-Branch Mastery Status & Home Tree Growth Summary (Issue #113).
 * Tracks each tactic branch's progression (`unverified -> tested -> mastered`)
 * and aggregates overall tree growth stage for HomePage visualization.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import type { TacticsNoteItem } from '../types/tacticsNote';
import { getSafeStorage } from './matchHistoryStorage';

export type BranchMasteryStage = 'unverified' | 'tested' | 'mastered';

export interface BranchMasteryEntry {
  key: string;
  tacticId: string;
  tacticTitle: string;
  branchId: string;
  stage: BranchMasteryStage;
  testedCount: number;
  successfulCount: number;
  lastTestedAt: string;
}

export type TreeGrowthStage =
  | 'seedling'
  | 'sprout'
  | 'sapling'
  | 'blooming'
  | 'grand_tree';

export interface TreeGrowthSummary {
  totalBranches: number;
  unverifiedCount: number;
  testedCount: number;
  masteredCount: number;
  growthStage: TreeGrowthStage;
}

export const BRANCH_MASTERY_STORAGE_KEY = 'joseki_tree_branch_mastery_v1';

export function buildBranchMasteryKey(tacticId: string, branchId: string = 'main'): string {
  return `${tacticId}::${branchId}`;
}

export function loadBranchMasteryMap(): Record<string, BranchMasteryEntry> {
  try {
    const raw = getSafeStorage().getItem(BRANCH_MASTERY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, BranchMasteryEntry>;
  } catch {
    return {};
  }
}

export function recordBranchMatchOutcome(params: {
  tacticId: string;
  tacticTitle: string;
  branchId?: string;
  reproductionRatePct: number;
  didSurviveEvenOrWin: boolean;
}): BranchMasteryEntry {
  const branchId = params.branchId ?? 'main';
  const key = buildBranchMasteryKey(params.tacticId, branchId);
  const all = loadBranchMasteryMap();
  const prev = all[key];
  const now = new Date().toISOString();

  const testedCount = (prev?.testedCount ?? 0) + 1;
  const isSuccess = params.didSurviveEvenOrWin && params.reproductionRatePct >= 60;
  const successfulCount = (prev?.successfulCount ?? 0) + (isSuccess ? 1 : 0);

  let stage: BranchMasteryStage = prev?.stage ?? 'unverified';
  if (stage === 'unverified' && params.reproductionRatePct >= 40) {
    stage = 'tested';
  }
  if (stage === 'tested' && successfulCount >= 2) {
    stage = 'mastered';
  }

  const next: BranchMasteryEntry = {
    key,
    tacticId: params.tacticId,
    tacticTitle: params.tacticTitle,
    branchId,
    stage,
    testedCount,
    successfulCount,
    lastTestedAt: now,
  };

  all[key] = next;
  try {
    getSafeStorage().setItem(BRANCH_MASTERY_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function computeTreeGrowthSummary(
  tactics: TacticsNoteItem[],
  masteryMap: Record<string, BranchMasteryEntry>
): TreeGrowthSummary {
  let totalBranches = 0;
  let testedCount = 0;
  let masteredCount = 0;

  for (const tactic of tactics) {
    const branchIds = ['main', ...(tactic.branches ?? []).map((b) => b.id)];
    for (const branchId of branchIds) {
      totalBranches++;
      const entry = masteryMap[buildBranchMasteryKey(tactic.id, branchId)];
      if (entry?.stage === 'mastered') {
        masteredCount++;
      } else if (entry?.stage === 'tested') {
        testedCount++;
      }
    }
  }

  const unverifiedCount = Math.max(0, totalBranches - testedCount - masteredCount);

  let growthStage: TreeGrowthStage = 'seedling';
  if (masteredCount >= 10) {
    growthStage = 'grand_tree';
  } else if (masteredCount >= 4) {
    growthStage = 'blooming';
  } else if (masteredCount >= 1) {
    growthStage = 'sapling';
  } else if (testedCount >= 1) {
    growthStage = 'sprout';
  }

  return {
    totalBranches,
    unverifiedCount,
    testedCount,
    masteredCount,
    growthStage,
  };
}
