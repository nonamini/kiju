/**
 * AI Sparring Personality, MultiPV Slack Selection, Coherence Cooldown,
 * Endgame Precision Boost, and Hybrid Opening Book Engine (Issue #24).
 * Works uniformly across both built-in Fairy-Stockfish Wasm and external local USI engines.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { Formats } from 'json-kifu-format';
import { Shogi } from 'shogi.js';
import type { MultiPvCandidate, PieceType } from '../types/shogi';
import type { TacticsNoteItem } from '../types/tacticsNote';
import { getSafeStorage } from './matchHistoryStorage';
import { KIND_TO_SFEN_BASE } from './positionEditor';
import { createJkfPlayerFromTactic } from './tacticsJkfConverter';
import { loadTacticsItems } from './tacticsStorage';
import { parseUsiMove } from './usiFormatter';
import { RIVAL_AI_PROFILES } from './rivalAiTargets';

import type { TFunction } from 'i18next';
import type { KifuAiMatchMeta } from '../types/kifuRecord';

export function resolveAiMatchPresetLabel(
  meta: KifuAiMatchMeta | undefined,
  t: TFunction
): string | null {
  if (!meta) return null;
  const resolveSingle = (id?: string, fallbackName?: string): string | null => {
    if (id) {
      const prof = loadAiSparringProfiles().find((p) => p.id === id);
      if (prof) {
        return prof.isBuiltin
          ? t(`ai_sparring.preset_${prof.id}`, prof.name)
          : prof.name;
      }
    }
    return fallbackName ?? null;
  };
  const primary = resolveSingle(meta.sparringProfileId, meta.sparringProfileName);
  const gote = resolveSingle(meta.goteSparringProfileId, meta.goteSparringProfileName);
  if (primary && gote) {
    return `▲${primary} / △${gote}`;
  }
  return primary ?? gote;
}

export type AiFormationStyle = 'balanced' | 'ibisha' | 'furibisha';
export type AiPaceStyle = 'balanced' | 'aggressive' | 'positional';

export interface AiSparringProfile {
  id: string;
  name: string;
  isBuiltin?: boolean;
  /** Number of MultiPV candidate lines requested from engine (1 = bestmove only) */
  multiPvCount: number;
  /** Baseline probability (0..1) of picking a human-like slack move */
  inaccuracyRate: number;
  /** Maximum tolerated centipawn drop relative to MultiPV #1 */
  maxCpLoss: number;
  /** Number of plies after a slack move during which engine plays strictly PV #1 */
  coherenceCooldownPlies: number;
  /** Ply threshold after which endgame precision boost gradually suppresses slack moves */
  endgameBoostPly: number;
  formationStyle: AiFormationStyle;
  paceStyle: AiPaceStyle;
  /** Assigned Tactics Notebook item IDs used as hybrid opening book */
  assignedTacticIds: string[];
  /** Maximum tolerated centipawn loss to still accept an assigned book move */
  bookMaxCpLoss: number;
  /** Optional opening (ply <= 24) thinking time percentage (20..150, default 100) */
  openingTimeScalePct?: number;
  /** Optional endgame (ply > 60) thinking time percentage (20..150, default 100) */
  endgameTimeScalePct?: number;
}

export const AI_SPARRING_PROFILES_STORAGE_KEY = 'joseki_tree_ai_sparring_profiles_v1';
export const AI_SPARRING_SELECTED_ID_KEY = 'joseki_tree_ai_sparring_selected_v1';
export const AI_SPARRING_GOTE_SELECTED_ID_KEY = 'joseki_tree_ai_sparring_gote_selected_v1';

export const BUILTIN_AI_SPARRING_PRESETS: ReadonlyArray<AiSparringProfile> = [
  {
    id: 'full_strength',
    name: 'Full Strength',
    isBuiltin: true,
    multiPvCount: 1,
    inaccuracyRate: 0,
    maxCpLoss: 0,
    coherenceCooldownPlies: 0,
    endgameBoostPly: 70,
    formationStyle: 'balanced',
    paceStyle: 'balanced',
    assignedTacticIds: [],
    bookMaxCpLoss: 150,
  },
  {
    id: 'beginner',
    name: 'Beginner Friendly',
    isBuiltin: true,
    multiPvCount: 8,
    inaccuracyRate: 0.85,
    maxCpLoss: 700,
    coherenceCooldownPlies: 0,
    endgameBoostPly: 130,
    formationStyle: 'balanced',
    paceStyle: 'balanced',
    assignedTacticIds: [],
    bookMaxCpLoss: 260,
  },
  {
    id: 'kyu',
    name: 'Kyu Sparring',
    isBuiltin: true,
    multiPvCount: 5,
    inaccuracyRate: 0.42,
    maxCpLoss: 260,
    coherenceCooldownPlies: 2,
    endgameBoostPly: 70,
    formationStyle: 'balanced',
    paceStyle: 'balanced',
    assignedTacticIds: [],
    bookMaxCpLoss: 180,
  },
  {
    id: 'dan',
    name: 'Dan Practical',
    isBuiltin: true,
    multiPvCount: 4,
    inaccuracyRate: 0.22,
    maxCpLoss: 140,
    coherenceCooldownPlies: 3,
    endgameBoostPly: 60,
    formationStyle: 'balanced',
    paceStyle: 'balanced',
    assignedTacticIds: [],
    bookMaxCpLoss: 120,
  },
  {
    id: 'ibisha_aggressive',
    name: 'Static Rook Attack',
    isBuiltin: true,
    multiPvCount: 5,
    inaccuracyRate: 0.25,
    maxCpLoss: 180,
    coherenceCooldownPlies: 3,
    endgameBoostPly: 65,
    formationStyle: 'ibisha',
    paceStyle: 'aggressive',
    assignedTacticIds: [],
    bookMaxCpLoss: 150,
  },
  {
    id: 'furibisha_positional',
    name: 'Ranging Rook Solid',
    isBuiltin: true,
    multiPvCount: 5,
    inaccuracyRate: 0.25,
    maxCpLoss: 180,
    coherenceCooldownPlies: 3,
    endgameBoostPly: 65,
    formationStyle: 'furibisha',
    paceStyle: 'positional',
    assignedTacticIds: [],
    bookMaxCpLoss: 150,
  },
];

export function loadAiSparringProfiles(): AiSparringProfile[] {
  try {
    const raw = getSafeStorage().getItem(AI_SPARRING_PROFILES_STORAGE_KEY);
    if (!raw) return [...BUILTIN_AI_SPARRING_PRESETS, ...RIVAL_AI_PROFILES];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...BUILTIN_AI_SPARRING_PRESETS, ...RIVAL_AI_PROFILES];
    const customs = parsed.filter(
      (p): p is AiSparringProfile =>
        Boolean(p) &&
        typeof p === 'object' &&
        typeof (p as AiSparringProfile).id === 'string' &&
        !(p as AiSparringProfile).isBuiltin
    );
    return [...BUILTIN_AI_SPARRING_PRESETS, ...RIVAL_AI_PROFILES, ...customs];
  } catch {
    return [...BUILTIN_AI_SPARRING_PRESETS, ...RIVAL_AI_PROFILES];
  }
}

export function saveCustomAiSparringProfile(
  profile: AiSparringProfile
): AiSparringProfile[] {
  const cleaned: AiSparringProfile = {
    ...profile,
    isBuiltin: false,
  };
  const all = loadAiSparringProfiles();
  const customs = all.filter((p) => !p.isBuiltin);
  const idx = customs.findIndex((p) => p.id === cleaned.id);
  if (idx >= 0) {
    customs[idx] = cleaned;
  } else {
    customs.push(cleaned);
  }
  try {
    getSafeStorage().setItem(
      AI_SPARRING_PROFILES_STORAGE_KEY,
      JSON.stringify(customs)
    );
  } catch {
    // Ignore storage quota errors
  }
  notifyAiSparringProfilesChanged();
  return [...BUILTIN_AI_SPARRING_PRESETS, ...customs];
}

export function deleteCustomAiSparringProfile(
  profileId: string
): AiSparringProfile[] {
  const all = loadAiSparringProfiles();
  const customs = all.filter((p) => !p.isBuiltin && p.id !== profileId);
  try {
    getSafeStorage().setItem(
      AI_SPARRING_PROFILES_STORAGE_KEY,
      JSON.stringify(customs)
    );
  } catch {
    // Ignore storage errors
  }
  notifyAiSparringProfilesChanged();
  return [...BUILTIN_AI_SPARRING_PRESETS, ...customs];
}

export function loadSelectedAiSparringProfileId(): string {
  try {
    const val = getSafeStorage().getItem(AI_SPARRING_SELECTED_ID_KEY);
    return val || BUILTIN_AI_SPARRING_PRESETS[0]!.id;
  } catch {
    return BUILTIN_AI_SPARRING_PRESETS[0]!.id;
  }
}

export function saveSelectedAiSparringProfileId(id: string): void {
  try {
    getSafeStorage().setItem(AI_SPARRING_SELECTED_ID_KEY, id);
  } catch {
    // Ignore storage errors
  }
  notifyAiSparringProfilesChanged();
}

export function loadSelectedGoteAiSparringProfileId(): string {
  try {
    const val = getSafeStorage().getItem(AI_SPARRING_GOTE_SELECTED_ID_KEY);
    return val || loadSelectedAiSparringProfileId();
  } catch {
    return BUILTIN_AI_SPARRING_PRESETS[0]!.id;
  }
}

export function saveSelectedGoteAiSparringProfileId(id: string): void {
  try {
    getSafeStorage().setItem(AI_SPARRING_GOTE_SELECTED_ID_KEY, id);
  } catch {
    // Ignore storage errors
  }
  notifyAiSparringProfilesChanged();
}

/**
 * Resolves per-preset game-phase thinking time scaling (opening <= 24 plies, endgame > 60 plies).
 * Defaults to 100% (no scaling) when not configured on the preset.
 */
export function resolveProfileScaledThinkTimeMs(
  baseThinkTimeMs: number,
  ply: number,
  profile: AiSparringProfile
): number {
  const openingPct = profile.openingTimeScalePct ?? 100;
  const endgamePct = profile.endgameTimeScalePct ?? 100;
  if (ply <= 24 && openingPct !== 100) {
    return Math.max(300, Math.round((baseThinkTimeMs * openingPct) / 100));
  }
  if (ply > 60 && endgamePct !== 100) {
    return Math.max(300, Math.round((baseThinkTimeMs * endgamePct) / 100));
  }
  return baseThinkTimeMs;
}

const AI_SPARRING_PROFILES_EVENT = 'joseki_tree_ai_sparring_profiles_changed';

function notifyAiSparringProfilesChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(AI_SPARRING_PROFILES_EVENT));
}

export function subscribeAiSparringProfilesChange(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(AI_SPARRING_PROFILES_EVENT, listener);
  return () => {
    window.removeEventListener(AI_SPARRING_PROFILES_EVENT, listener);
  };
}

const RANK_LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] as const;

function jkfMoveToUsi(move: Formats.MoveMove): string | null {
  if (!move.to) return null;
  const toRank = RANK_LETTERS[move.to.y - 1];
  if (!toRank) return null;
  const dest = `${move.to.x}${toRank}`;
  if (!move.from) {
    const sfenBase = KIND_TO_SFEN_BASE[move.piece];
    if (!sfenBase) return null;
    return `${sfenBase}*${dest}`;
  }
  const fromRank = RANK_LETTERS[move.from.y - 1];
  if (!fromRank) return null;
  return `${move.from.x}${fromRank}${dest}${move.promote ? '+' : ''}`;
}

function normalizeSfenCore(sfen: string): string {
  const parts = sfen.trim().split(/\s+/);
  return parts.slice(0, 3).join(' ');
}

function walkJkfForSfenMoves(
  startSfen: string,
  moves: Formats.MoveFormat[],
  targetNormSfen: string,
  outMoves: Set<string>,
  startIndex = 0
): void {
  const sim = new Shogi();
  try {
    sim.initializeFromSFENString(startSfen);
  } catch {
    return;
  }

  for (let i = startIndex; i < moves.length; i++) {
    const entry = moves[i];
    if (!entry) continue;

    if (entry.forks && entry.forks.length > 0) {
      const forkStartSfen = sim.toSFENString();
      for (const forkLine of entry.forks) {
        if (forkLine && forkLine.length > 0) {
          walkJkfForSfenMoves(forkStartSfen, forkLine, targetNormSfen, outMoves, 0);
        }
      }
    }

    if (!entry.move) continue;
    if (normalizeSfenCore(sim.toSFENString()) === targetNormSfen) {
      const usi = jkfMoveToUsi(entry.move);
      if (usi) outMoves.add(usi);
    }

    try {
      if (entry.move.from) {
        sim.move(
          entry.move.from.x,
          entry.move.from.y,
          entry.move.to.x,
          entry.move.to.y,
          Boolean(entry.move.promote)
        );
      } else {
        sim.drop(entry.move.to.x, entry.move.to.y, entry.move.piece as PieceType);
      }
    } catch {
      return;
    }
  }
}

const HIRATE_SFEN =
  'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';

/**
 * Extracts matching USI continuation moves from assigned Tactics Notebook entries for a given SFEN.
 */
export function extractBookMovesFromTactics(
  sfen: string,
  assignedTacticIds: ReadonlyArray<string>,
  itemsOverride?: ReadonlyArray<TacticsNoteItem>
): string[] {
  if (!assignedTacticIds || assignedTacticIds.length === 0) return [];
  const allItems = itemsOverride ?? loadTacticsItems();
  const idSet = new Set(assignedTacticIds);
  const targetNorm = normalizeSfenCore(sfen);
  const out = new Set<string>();

  for (const item of allItems) {
    if (!idSet.has(item.id)) continue;
    const player = createJkfPlayerFromTactic(item);
    const baseSfen = item.sfen || HIRATE_SFEN;
    walkJkfForSfenMoves(baseSfen, player.kifu.moves, targetNorm, out, 0);
  }

  return Array.from(out);
}

function normalizeCandidateScore(c: MultiPvCandidate, turnColor: 0 | 1): number {
  return turnColor === 0 ? c.scoreCp : -c.scoreCp;
}

function computeStyleBias(
  usi: string,
  shogi: Shogi,
  turnColor: 0 | 1,
  ply: number,
  profile: AiSparringProfile
): number {
  const parsed = parseUsiMove(usi, shogi);
  if (!parsed) return 0;

  let bonus = 0;
  const movingKind = parsed.from
    ? (shogi.get(parsed.from.x, parsed.from.y)?.kind ?? parsed.piece)
    : parsed.piece;

  if (ply <= 30) {
    if (profile.formationStyle === 'furibisha') {
      if (
        movingKind === 'HI' &&
        parsed.from &&
        parsed.from.x <= 4 &&
        parsed.to.x >= 5
      ) {
        bonus += 90;
      } else if (
        movingKind === 'OU' &&
        ((turnColor === 0 && parsed.to.x <= 4) ||
          (turnColor === 1 && parsed.to.x >= 6))
      ) {
        bonus += 30;
      }
    } else if (profile.formationStyle === 'ibisha') {
      if (
        movingKind === 'HI' &&
        parsed.from &&
        parsed.from.x <= 4 &&
        parsed.to.x >= 5
      ) {
        bonus -= 70;
      } else if (
        (movingKind === 'HI' || movingKind === 'FU') &&
        parsed.to.x <= 3
      ) {
        bonus += 35;
      }
    }
  }

  if (profile.paceStyle === 'aggressive') {
    const destOccupied = shogi.get(parsed.to.x, parsed.to.y) !== null;
    if (destOccupied) bonus += 45;
    if (!parsed.from) bonus += 35;
    if (parsed.promote) bonus += 40;
    const inEnemyHalf = turnColor === 0 ? parsed.to.y <= 5 : parsed.to.y >= 5;
    if (inEnemyHalf) bonus += 25;
  } else if (profile.paceStyle === 'positional') {
    const isDefensivePiece =
      movingKind === 'OU' || movingKind === 'KI' || movingKind === 'GI';
    const inOwnCamp = turnColor === 0 ? parsed.to.y >= 7 : parsed.to.y <= 3;
    if (isDefensivePiece && inOwnCamp) {
      bonus += 45;
    }
    const destOccupied = shogi.get(parsed.to.x, parsed.to.y) !== null;
    if (!destOccupied && movingKind !== 'HI') {
      bonus += 15;
    }
  }

  return bonus;
}

export interface AiMoveSelectionParams {
  shogi: Shogi;
  sfen: string;
  ply: number;
  turnColor: 0 | 1;
  profile: AiSparringProfile;
  candidates: MultiPvCandidate[];
  fallbackBestMove: string;
  cooldownRemaining: number;
  bookMoves?: string[];
  rng?: () => number;
}

export interface AiMoveSelectionResult {
  selectedUsi: string;
  source: 'book' | 'cooldown_best' | 'best' | 'personality_slack' | 'fallback';
  nextCooldown: number;
  effectiveInaccuracyRate: number;
}

/**
 * Selects the next AI sparring move given MultiPV candidates (or falls back cleanly
 * when using an engine without MultiPV), applying hybrid book priority, coherence
 * cooldown, endgame precision boost, and formation/pace weights.
 */
export function selectAiSparringMove(
  params: AiMoveSelectionParams
): AiMoveSelectionResult {
  const {
    shogi,
    ply,
    turnColor,
    profile,
    candidates,
    fallbackBestMove,
    cooldownRemaining,
    bookMoves = [],
    rng = Math.random,
  } = params;

  const validCandidates = candidates.filter(
    (c) => Boolean(c.usi) && c.usi !== 'resign' && c.usi !== '(none)'
  );

  if (validCandidates.length === 0) {
    if (bookMoves.includes(fallbackBestMove)) {
      return {
        selectedUsi: fallbackBestMove,
        source: 'book',
        nextCooldown: Math.max(0, cooldownRemaining - 1),
        effectiveInaccuracyRate: 0,
      };
    }
    return {
      selectedUsi: fallbackBestMove,
      source: 'fallback',
      nextCooldown: Math.max(0, cooldownRemaining - 1),
      effectiveInaccuracyRate: 0,
    };
  }

  const sorted = [...validCandidates].sort(
    (a, b) =>
      normalizeCandidateScore(b, turnColor) - normalizeCandidateScore(a, turnColor)
  );
  const bestCand = sorted[0]!;
  const bestScore = normalizeCandidateScore(bestCand, turnColor);

  // Endgame Precision Boost: progressively eliminates slack moves late in the game
  let effectiveInaccuracyRate = profile.inaccuracyRate;
  if (bestCand.isMate) {
    effectiveInaccuracyRate = 0;
  } else if (ply >= profile.endgameBoostPly) {
    const progress = Math.min(1, (ply - profile.endgameBoostPly) / 40);
    effectiveInaccuracyRate = profile.inaccuracyRate * (1 - 0.85 * progress);
  }

  // 1. Hybrid Opening Book check with safety guard against bad blunders
  if (bookMoves.length > 0 && !bestCand.isMate) {
    const bookSet = new Set(bookMoves);
    const matchingBook = sorted.find(
      (c) =>
        bookSet.has(c.usi) &&
        bestScore - normalizeCandidateScore(c, turnColor) <= profile.bookMaxCpLoss
    );
    if (matchingBook) {
      return {
        selectedUsi: matchingBook.usi,
        source: 'book',
        nextCooldown: 0,
        effectiveInaccuracyRate,
      };
    }
  }

  // 2. Coherence Cooldown: force MultiPV #1 to maintain strategic consistency
  if (cooldownRemaining > 0) {
    return {
      selectedUsi: bestCand.usi,
      source: 'cooldown_best',
      nextCooldown: cooldownRemaining - 1,
      effectiveInaccuracyRate,
    };
  }

  // 3. Stylistic tie-breaker when near-equal (<= 25cp) and personality style is active
  const hasStyle =
    profile.formationStyle !== 'balanced' || profile.paceStyle !== 'balanced';
  if (hasStyle) {
    let bestStyled = bestCand;
    let bestComposite =
      bestScore +
      computeStyleBias(bestCand.usi, shogi, turnColor, ply, profile);
    for (const c of sorted) {
      const score = normalizeCandidateScore(c, turnColor);
      if (bestScore - score > 25 || c.isMate) continue;
      const composite =
        score + computeStyleBias(c.usi, shogi, turnColor, ply, profile);
      if (composite > bestComposite) {
        bestComposite = composite;
        bestStyled = c;
      }
    }
    if (bestStyled.usi !== bestCand.usi) {
      return {
        selectedUsi: bestStyled.usi,
        source: 'best',
        nextCooldown: 0,
        effectiveInaccuracyRate,
      };
    }
  }

  // 4. Probabilistic slack move within maxCpLoss bounds
  const slackPool = sorted.filter((c) => {
    if (c.usi === bestCand.usi) return false;
    const score = normalizeCandidateScore(c, turnColor);
    if (c.isMate && score < 0) return false;
    return bestScore - score <= profile.maxCpLoss;
  });

  if (slackPool.length > 0 && rng() < effectiveInaccuracyRate) {
    const weighted = slackPool.map((c) => {
      const loss = Math.max(0, bestScore - normalizeCandidateScore(c, turnColor));
      const styleBonus = computeStyleBias(c.usi, shogi, turnColor, ply, profile);
      const weight = Math.max(5, 100 - loss * 0.25 + styleBonus);
      return { candidate: c, weight };
    });
    const totalWeight = weighted.reduce((acc, w) => acc + w.weight, 0);
    let pick = rng() * totalWeight;
    for (const item of weighted) {
      pick -= item.weight;
      if (pick <= 0) {
        return {
          selectedUsi: item.candidate.usi,
          source: 'personality_slack',
          nextCooldown: profile.coherenceCooldownPlies,
          effectiveInaccuracyRate,
        };
      }
    }
    const last = weighted[weighted.length - 1]!;
    return {
      selectedUsi: last.candidate.usi,
      source: 'personality_slack',
      nextCooldown: profile.coherenceCooldownPlies,
      effectiveInaccuracyRate,
    };
  }

  return {
    selectedUsi: bestCand.usi,
    source: 'best',
    nextCooldown: 0,
    effectiveInaccuracyRate,
  };
}
