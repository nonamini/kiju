/**
 * Strategy-Specific Rival Target AIs & Conquest Tracking (Issue #114).
 * Provides named rival AI profiles with distinct formation/pace styles
 * and persists user win/loss conquest progress in local storage.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import type { AiSparringProfile } from './aiSparringPersonality';
import { getSafeStorage } from './matchHistoryStorage';

export interface RivalAiTarget {
  id: string;
  nameKey: string;
  styleKey: string;
  targetWins: number;
  profile: AiSparringProfile;
}

export interface RivalConquestRecord {
  rivalId: string;
  wins: number;
  losses: number;
  conqueredAt?: string;
  lastPlayedAt?: string;
}

export const RIVAL_CONQUEST_STORAGE_KEY = 'joseki_tree_rival_conquest_v1';

export const RIVAL_AI_TARGETS: ReadonlyArray<RivalAiTarget> = [
  {
    id: 'rival_bogin',
    nameKey: 'rival_ai.bogin_name',
    styleKey: 'rival_ai.bogin_style',
    targetWins: 3,
    profile: {
      id: 'rival_bogin',
      name: 'Climbing Silver Striker',
      isBuiltin: true,
      multiPvCount: 5,
      inaccuracyRate: 0.35,
      maxCpLoss: 220,
      coherenceCooldownPlies: 2,
      endgameBoostPly: 70,
      formationStyle: 'ibisha',
      paceStyle: 'aggressive',
      assignedTacticIds: [],
      bookMaxCpLoss: 160,
    },
  },
  {
    id: 'rival_shikenbisha',
    nameKey: 'rival_ai.shikenbisha_name',
    styleKey: 'rival_ai.shikenbisha_style',
    targetWins: 3,
    profile: {
      id: 'rival_shikenbisha',
      name: 'Fourth-File Rook Tactician',
      isBuiltin: true,
      multiPvCount: 5,
      inaccuracyRate: 0.32,
      maxCpLoss: 200,
      coherenceCooldownPlies: 3,
      endgameBoostPly: 65,
      formationStyle: 'furibisha',
      paceStyle: 'positional',
      assignedTacticIds: [],
      bookMaxCpLoss: 150,
    },
  },
  {
    id: 'rival_yagura',
    nameKey: 'rival_ai.yagura_name',
    styleKey: 'rival_ai.yagura_style',
    targetWins: 3,
    profile: {
      id: 'rival_yagura',
      name: 'Yagura Guardian',
      isBuiltin: true,
      multiPvCount: 4,
      inaccuracyRate: 0.22,
      maxCpLoss: 150,
      coherenceCooldownPlies: 3,
      endgameBoostPly: 60,
      formationStyle: 'ibisha',
      paceStyle: 'positional',
      assignedTacticIds: [],
      bookMaxCpLoss: 130,
    },
  },
  {
    id: 'rival_nakabisha',
    nameKey: 'rival_ai.nakabisha_name',
    styleKey: 'rival_ai.nakabisha_style',
    targetWins: 3,
    profile: {
      id: 'rival_nakabisha',
      name: 'Cheerful Central Rook',
      isBuiltin: true,
      multiPvCount: 4,
      inaccuracyRate: 0.25,
      maxCpLoss: 170,
      coherenceCooldownPlies: 2,
      endgameBoostPly: 60,
      formationStyle: 'furibisha',
      paceStyle: 'aggressive',
      assignedTacticIds: [],
      bookMaxCpLoss: 140,
    },
  },
];

export const RIVAL_AI_PROFILES: ReadonlyArray<AiSparringProfile> =
  RIVAL_AI_TARGETS.map((r) => r.profile);

export function isRivalAiProfileId(id: string): boolean {
  return RIVAL_AI_TARGETS.some((r) => r.id === id);
}

export function loadRivalConquests(): Record<string, RivalConquestRecord> {
  try {
    const raw = getSafeStorage().getItem(RIVAL_CONQUEST_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, RivalConquestRecord>;
  } catch {
    return {};
  }
}

export function recordRivalMatchResult(
  rivalId: string,
  didUserWin: boolean
): RivalConquestRecord {
  const all = loadRivalConquests();
  const prev = all[rivalId] ?? { rivalId, wins: 0, losses: 0 };
  const target = RIVAL_AI_TARGETS.find((r) => r.id === rivalId);
  const targetWins = target?.targetWins ?? 3;
  const now = new Date().toISOString();

  const nextWins = didUserWin ? prev.wins + 1 : prev.wins;
  const nextLosses = didUserWin ? prev.losses : prev.losses + 1;
  const conqueredAt =
    prev.conqueredAt ?? (nextWins >= targetWins ? now : undefined);

  const nextRecord: RivalConquestRecord = {
    rivalId,
    wins: nextWins,
    losses: nextLosses,
    conqueredAt,
    lastPlayedAt: now,
  };

  all[rivalId] = nextRecord;
  try {
    getSafeStorage().setItem(RIVAL_CONQUEST_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
  return nextRecord;
}

export function getRivalConquestSummary(
  conquests: Record<string, RivalConquestRecord>
): { totalRivals: number; conqueredCount: number } {
  const conqueredCount = RIVAL_AI_TARGETS.filter((r) => {
    const rec = conquests[r.id];
    return Boolean(rec?.conqueredAt) || (rec?.wins ?? 0) >= r.targetWins;
  }).length;
  return {
    totalRivals: RIVAL_AI_TARGETS.length,
    conqueredCount,
  };
}
