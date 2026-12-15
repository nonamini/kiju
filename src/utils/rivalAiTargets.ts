/**
 * Strategy-Specific Rival Target AIs & Conquest Tracking (Issue #114).
 * Provides named rival AI profiles with distinct formation/pace styles
 * and persists user win/loss conquest progress in local storage.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import type { Shogi } from 'shogi.js';
import type { AiSparringProfile } from './aiSparringPersonality';
import { getSafeStorage } from './matchHistoryStorage';

export interface RivalAiTarget {
  id: string;
  nameKey: string;
  styleKey: string;
  targetWins: number;
  signatureMoves: {
    sente: string[];
    gote: string[];
  };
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
    signatureMoves: {
      sente: ['2g2f', '2f2e', '3i3h', '3h2g', '2g2f', '2f2e', '2f1e'],
      gote: ['8c8d', '8d8e', '7a7b', '7b8c', '8c8d', '8d8e', '8d9e'],
    },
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
    signatureMoves: {
      sente: ['7g7f', '6g6f', '2h6h', '5i4h', '4h3h', '3h2h', '3i3h', '4i5h'],
      gote: ['3c3d', '4c4d', '8b4b', '5a6b', '6b7b', '7b8b', '7a7b', '6a5b'],
    },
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
    signatureMoves: {
      sente: ['7g7f', '6g6f', '7i6h', '5g5f', '6h7g', '6i7h', '4i5h', '5i6i', '6i7i', '7i8h'],
      gote: ['3c3d', '4c4d', '3a4b', '5c5d', '4b3c', '4a3b', '6a5b', '5a4a', '4a3a', '3a2b'],
    },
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
    signatureMoves: {
      sente: ['7g7f', '5g5f', '2h5h', '5f5e', '5i4h', '4h3h', '3h2h'],
      gote: ['3c3d', '5c5d', '8b5b', '5d5e', '5a6b', '6b7b', '7b8b'],
    },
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

/**
 * Returns signature opening book USI moves for a Rival AI at the current position
 * during the opening phase (ply <= 20) so it reliably plays its signature strategy.
 */
export function getRivalSignatureBookMoves(
  rivalId: string,
  shogi: Shogi,
  ply: number
): string[] {
  if (ply > 20) return [];
  const target = RIVAL_AI_TARGETS.find((r) => r.id === rivalId);
  if (!target) return [];

  const candidates =
    shogi.turn === 0 ? target.signatureMoves.sente : target.signatureMoves.gote;

  return candidates.filter((usi) => {
    if (usi.length < 4 || usi[1] === '*') return false;
    const fromX = Number(usi[0]);
    const fromY = usi.charCodeAt(1) - 96;
    const toX = Number(usi[2]);
    const toY = usi.charCodeAt(3) - 96;
    if (!fromX || !toX || fromY < 1 || fromY > 9 || toY < 1 || toY > 9) {
      return false;
    }
    const piece = shogi.get(fromX, fromY);
    if (!piece || piece.color !== shogi.turn) return false;
    const dest = shogi.get(toX, toY);
    if (dest && dest.color === shogi.turn) return false;
    return true;
  });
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
