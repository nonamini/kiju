/**
 * Non-Win/Loss Process Evaluation Awards (Issue #112).
 * Evaluates growth highlights from a finished match (research depth,
 * zero major blunders, outlasting previous match, tenacious fight, solo finish).
 * Strictly English code, comments, and identifiers (Rule 1).
 */

export type ProcessAwardId =
  | 'research_depth'
  | 'zero_blunders'
  | 'tenacious_fight'
  | 'longer_than_previous'
  | 'no_hints';

export interface ProcessAward {
  id: ProcessAwardId;
  icon: string;
  titleKey: string;
  descKey: string;
  params?: Record<string, string | number>;
}

export interface ProcessAwardInput {
  totalPlies: number;
  hintsUsedCount?: number;
  researchDepthPlies?: number;
  researchReproductionPct?: number;
  userBlunderCount?: number | null;
  previousMatchPlies?: number | null;
}

const MAX_AWARDS = 3;

export function evaluateProcessAwards(input: ProcessAwardInput): ProcessAward[] {
  const awards: ProcessAward[] = [];
  const depth = input.researchDepthPlies ?? 0;
  const reproPct = input.researchReproductionPct ?? 0;

  if (depth >= 6 || reproPct >= 60) {
    awards.push({
      id: 'research_depth',
      icon: '📖',
      titleKey: 'process_awards.research_depth_title',
      descKey: 'process_awards.research_depth_desc',
      params: { plies: depth },
    });
  }

  if (input.userBlunderCount === 0 && input.totalPlies >= 20) {
    awards.push({
      id: 'zero_blunders',
      icon: '🛡️',
      titleKey: 'process_awards.zero_blunders_title',
      descKey: 'process_awards.zero_blunders_desc',
    });
  }

  if (
    input.previousMatchPlies &&
    input.previousMatchPlies > 0 &&
    input.totalPlies > input.previousMatchPlies &&
    input.totalPlies >= 20
  ) {
    awards.push({
      id: 'longer_than_previous',
      icon: '📈',
      titleKey: 'process_awards.longer_than_previous_title',
      descKey: 'process_awards.longer_than_previous_desc',
      params: { prev: input.previousMatchPlies, plies: input.totalPlies },
    });
  }

  if (input.totalPlies >= 60) {
    awards.push({
      id: 'tenacious_fight',
      icon: '🔥',
      titleKey: 'process_awards.tenacious_fight_title',
      descKey: 'process_awards.tenacious_fight_desc',
      params: { plies: input.totalPlies },
    });
  }

  if (input.hintsUsedCount === 0 && input.totalPlies >= 20) {
    awards.push({
      id: 'no_hints',
      icon: '🧠',
      titleKey: 'process_awards.no_hints_title',
      descKey: 'process_awards.no_hints_desc',
    });
  }

  return awards.slice(0, MAX_AWARDS);
}
