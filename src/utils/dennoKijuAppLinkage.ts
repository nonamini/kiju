/**
 * Outer-layer app linkages for DennoKiju-Type0 (Phase 3-2):
 * 1) Virtual Player AI (.kiju-profile.json + opening book) from Player Encyclopedia
 * 2) Adaptive Difficulty adjustment from recent self-game results
 * 3) .kiju-profile.json import validation & export
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import type { KifuRecord } from '../types/kifuRecord';
import type { ShogiPlayerProfile } from '../types/player';
import {
  DEFAULT_DENNO_KIJU_SIDE_CONFIG,
  type DennoKijuSideConfig,
  type DennoKijuStyleArchetype,
} from './dennoKijuMatchConfig';
import { buildKijuBookFromKifuRecords } from './kijuBookInjector';
import { aggregatePlayerEvaluation } from './playerEvaluationAggregator';
import { aggregatePlayerOpeningTendency } from './playerOpeningTendency';

export const VIRTUAL_PLAYER_UNLOCK_GAMES = 3;
export const VIRTUAL_PLAYER_HANDOFF_KEY = 'joseki_virtual_player_kiju_handoff_v1';

export interface KijuProfileJsonSchema {
  id: string;
  name: string;
  author: string;
  description: string;
  material_weight: number;
  king_safety_weight: number;
  aggressiveness: number;
  mobility_weight: number;
  connectivity_weight: number;
  idle_piece_penalty: number;
  edge_attack_bias: number;
  furibisha_bias: number;
  contempt: number;
  handicap_mode: boolean;
  skill_level: number;
  eval_noise: number;
  play_mode: string;
  fluctuation_margin: number;
  practicality_weight: number;
  target_score: number;
  entertain_margin: number;
  avoid_obvious_blunder: boolean;
  miss_mate_in_entertain: boolean;
  avoid_immediate_mate: boolean;
  mate_think_delay: boolean;
  human_time_pacing: string;
  book_db: string;
}

export interface VirtualPlayerAiResult {
  isUnlocked: boolean;
  gameCount: number;
  remainingGames: number;
  displayName: string;
  archetype: DennoKijuStyleArchetype;
  profileObj: KijuProfileJsonSchema;
  profileJson: string;
  bookPositionCount: number;
}

export interface PendingVirtualPlayerHandoff {
  playerId: string;
  displayName: string;
  profileJson: string;
  archetype: DennoKijuStyleArchetype;
}

function clampInt(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * Builds a `.kiju-profile.json` Virtual Player AI from a player's profile,
 * opening tendencies, style tags, and imported KifuRecords.
 */
export function buildVirtualPlayerKijuProfile(
  player: ShogiPlayerProfile,
  records: ReadonlyArray<KifuRecord>
): VirtualPlayerAiResult {
  const playerGames = records.filter(
    (rec) =>
      !rec.deletedAt &&
      (rec.sentePlayerId === player.id ||
        rec.gotePlayerId === player.id ||
        rec.senteName === player.name ||
        rec.goteName === player.name)
  );
  const gameCount = playerGames.length;
  const isUnlocked = gameCount >= VIRTUAL_PLAYER_UNLOCK_GAMES;
  const remainingGames = Math.max(0, VIRTUAL_PLAYER_UNLOCK_GAMES - gameCount);

  const tendency =
    player.manualOpeningTendency ??
    aggregatePlayerOpeningTendency(player, records as KifuRecord[]);
  const evalSummary = aggregatePlayerEvaluation(player.id, records as KifuRecord[]);

  let archetype: DennoKijuStyleArchetype = 'ProOrthodox';
  if (player.category === 'ladies') archetype = 'LadiesAttack';
  else if (player.category === 'amateur' || player.category === 'other') {
    archetype = 'AmateurTop';
  } else if (player.category === 'ai') {
    archetype = 'ModernAI';
  }

  let aggressiveness = archetype === 'LadiesAttack' ? 40 : archetype === 'AmateurTop' ? 35 : 5;
  let kingSafetyWeight = archetype === 'ProOrthodox' ? 125 : 110;
  let connectivityWeight = archetype === 'ProOrthodox' ? 135 : 105;
  let edgeAttackBias = archetype === 'AmateurTop' ? 45 : 15;
  let practicalityWeight = 75;
  let fluctuationMargin = 80;
  let contempt = 10;

  const furibishaBias = clampInt(
    (tendency.furibishaRatio - tendency.ibishaRatio) * 0.9,
    -90,
    90
  );

  const tags = player.tags ?? [];
  if (tags.includes('攻め将棋')) aggressiveness += 30;
  if (tags.includes('受け将棋')) {
    kingSafetyWeight += 25;
    aggressiveness -= 25;
  }
  if (tags.includes('終盤型')) practicalityWeight += 15;
  if (tags.includes('力戦派')) fluctuationMargin += 25;

  if (evalSummary) {
    if (evalSummary.dominantPattern === 'CRUSH') aggressiveness += 20;
    else if (evalSummary.dominantPattern === 'COMEBACK') {
      contempt += 25;
      practicalityWeight += 15;
    } else if (evalSummary.dominantPattern === 'WIRE_TO_WIRE') {
      connectivityWeight += 20;
    }
  }

  const bookRes = isUnlocked
    ? buildKijuBookFromKifuRecords(playerGames, {
        playerFilterId: player.id,
        playerFilterName: player.name,
        maxPly: 30,
      })
    : { bookText: '', positionCount: 0, gameCount: 0 };

  const displayName = `仮想${player.name}AI`;
  const profileObj: KijuProfileJsonSchema = {
    id: `virtual_${player.id}`,
    name: displayName,
    author: 'Kiju Virtual Player Generator',
    description: `Generated from ${gameCount} games of ${player.name}`,
    material_weight: 100,
    king_safety_weight: clampInt(kingSafetyWeight, 50, 200),
    aggressiveness: clampInt(aggressiveness, -100, 100),
    mobility_weight: 120,
    connectivity_weight: clampInt(connectivityWeight, 50, 200),
    idle_piece_penalty: 125,
    edge_attack_bias: clampInt(edgeAttackBias, 0, 100),
    furibisha_bias: furibishaBias,
    contempt: clampInt(contempt, -100, 100),
    handicap_mode: false,
    skill_level: 20,
    eval_noise: 0,
    play_mode: 'HumanPractical',
    fluctuation_margin: clampInt(fluctuationMargin, 0, 500),
    practicality_weight: clampInt(practicalityWeight, 0, 100),
    target_score: 0,
    entertain_margin: 150,
    avoid_obvious_blunder: true,
    miss_mate_in_entertain: true,
    avoid_immediate_mate: true,
    mate_think_delay: false,
    human_time_pacing: 'Natural',
    book_db: bookRes.bookText,
  };

  return {
    isUnlocked,
    gameCount,
    remainingGames,
    displayName,
    archetype,
    profileObj,
    profileJson: JSON.stringify(profileObj, null, 2),
    bookPositionCount: bookRes.positionCount,
  };
}

export interface AdaptiveAdjustmentResult {
  sampleCount: number;
  winRatePct: number;
  effectiveSkillLevel: number;
  evalNoise: number;
}

/**
 * Computes an adaptive SkillLevel & EvalNoise adjustment from up to 10 most
 * recent finished `self` games so sparring stays engaging and balanced.
 */
export function computeAdaptiveDennoKijuAdjustment(
  records: ReadonlyArray<KifuRecord>,
  baseSkillLevel: number
): AdaptiveAdjustmentResult {
  const recentSelf = records
    .filter(
      (r) =>
        !r.deletedAt &&
        r.gameKind === 'self' &&
        (r.winner === 'sente' || r.winner === 'gote' || r.winner === 'draw')
    )
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .slice(0, 10);

  if (recentSelf.length === 0) {
    return {
      sampleCount: 0,
      winRatePct: 50,
      effectiveSkillLevel: clampInt(baseSkillLevel, 0, 20),
      evalNoise: 0,
    };
  }

  let wins = 0;
  for (const rec of recentSelf) {
    const isUserSente =
      rec.sentePlayerId === 'user_me' ||
      rec.senteName === 'あなた' ||
      rec.senteName === 'You';
    const isUserGote =
      rec.gotePlayerId === 'user_me' ||
      rec.goteName === 'あなた' ||
      rec.goteName === 'You';
    if ((isUserSente && rec.winner === 'sente') || (isUserGote && rec.winner === 'gote')) {
      wins += 1;
    } else if (rec.winner === 'draw') {
      wins += 0.5;
    }
  }

  const winRate = wins / recentSelf.length;
  const winRatePct = Math.round(winRate * 100);
  let delta = 0;
  let evalNoise = 0;
  if (winRate >= 0.7) delta = 2;
  else if (winRate >= 0.58) delta = 1;
  else if (winRate <= 0.3) {
    delta = -2;
    evalNoise = 45;
  } else if (winRate <= 0.42) {
    delta = -1;
    evalNoise = 20;
  }

  return {
    sampleCount: recentSelf.length,
    winRatePct,
    effectiveSkillLevel: clampInt(baseSkillLevel + delta, 2, 20),
    evalNoise,
  };
}

/**
 * Validates an imported `.kiju-profile.json` string and extracts its display name.
 */
export function validateAndParseKijuProfileJson(
  rawText: string
): { ok: true; name: string; normalizedJson: string } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Profile JSON must be an object' };
    }
    const obj = parsed as Record<string, unknown>;
    const rawName =
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : 'CustomProfile';
    return {
      ok: true,
      name: rawName,
      normalizedJson: JSON.stringify(obj),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid JSON',
    };
  }
}

/**
 * Exports a side's current `DennoKijuSideConfig` into a `.kiju-profile.json` object.
 */
export function exportSideConfigToKijuProfileJson(
  config: DennoKijuSideConfig = DEFAULT_DENNO_KIJU_SIDE_CONFIG,
  bookDb = ''
): KijuProfileJsonSchema {
  return {
    id: `custom_${config.styleArchetype.toLowerCase()}`,
    name: config.customProfileName || config.styleArchetype,
    author: 'Kiju User',
    description: `Exported from DennoKiju-Type0 (${config.playMode})`,
    material_weight: 100,
    king_safety_weight: 100,
    aggressiveness: 0,
    mobility_weight: 115,
    connectivity_weight: 105,
    idle_piece_penalty: 120,
    edge_attack_bias: 0,
    furibisha_bias: 0,
    contempt: 0,
    handicap_mode: false,
    skill_level: config.skillLevel,
    eval_noise: 0,
    play_mode: config.playMode,
    fluctuation_margin: 100,
    practicality_weight: 70,
    target_score: 0,
    entertain_margin: 150,
    avoid_obvious_blunder: true,
    miss_mate_in_entertain: true,
    avoid_immediate_mate: true,
    mate_think_delay: config.mateThinkDelay,
    human_time_pacing: config.humanTimePacing,
    book_db: bookDb,
  };
}

export function savePendingVirtualPlayerHandoff(
  payload: PendingVirtualPlayerHandoff
): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(VIRTUAL_PLAYER_HANDOFF_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function consumePendingVirtualPlayerHandoff(): PendingVirtualPlayerHandoff | null {
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(VIRTUAL_PLAYER_HANDOFF_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(VIRTUAL_PLAYER_HANDOFF_KEY);
    const parsed = JSON.parse(raw) as Partial<PendingVirtualPlayerHandoff>;
    if (parsed && parsed.displayName && parsed.profileJson) {
      return parsed as PendingVirtualPlayerHandoff;
    }
    return null;
  } catch {
    return null;
  }
}
