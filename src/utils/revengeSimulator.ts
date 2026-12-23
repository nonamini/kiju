/**
 * Blunder Revenge Simulator ("敗着前夜" リベンジ・シミュレーター, Issue #236).
 * Extracts positions 1 ply before major evaluation drops in analyzed self-games
 * and tracks overcome status in localStorage.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import type { KifuRecord } from '../types/kifuRecord';
import { getSafeStorage } from './matchHistoryStorage';
import { DEFAULT_APP_USER_ID } from './playerStorage';

function resolveSelfUserSide(rec: KifuRecord): 'b' | 'w' | null {
  if (rec.sentePlayerId === DEFAULT_APP_USER_ID) return 'b';
  if (rec.gotePlayerId === DEFAULT_APP_USER_ID) return 'w';
  const s = (rec.senteName || '').trim();
  const g = (rec.goteName || '').trim();
  if (s === 'あなた' || s === 'You') return 'b';
  if (g === 'あなた' || g === 'You') return 'w';
  return null;
}

export const REVENGE_OVERCOME_STORAGE_KEY = 'joseki_tree_revenge_overcome_v1';
export const REVENGE_STATS_STORAGE_KEY = 'joseki_tree_revenge_stats_v1';

export interface RevengeAttemptStats {
  attempts: number;
  wins: number;
  lastAttemptAt?: string;
}

export function loadRevengeStatsMap(): Record<string, RevengeAttemptStats> {
  try {
    const raw = getSafeStorage().getItem(REVENGE_STATS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, RevengeAttemptStats>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function recordRevengeAttempt(
  id: string,
  isWin: boolean
): Record<string, RevengeAttemptStats> {
  const map = loadRevengeStatsMap();
  const prev = map[id] ?? { attempts: 0, wins: 0 };
  map[id] = {
    attempts: prev.attempts + 1,
    wins: prev.wins + (isWin ? 1 : 0),
    lastAttemptAt: new Date().toISOString(),
  };
  try {
    getSafeStorage().setItem(REVENGE_STATS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
  if (isWin) {
    markRevengeOvercome(id);
  }
  return map;
}

export function computeRevengeWinRate(
  stats?: RevengeAttemptStats
): number | null {
  if (!stats || stats.attempts <= 0) return null;
  return Math.round((stats.wins / stats.attempts) * 100);
}

export interface RevengePositionItem {
  id: string; // `${gameId}:${blunderPly}`
  gameId: string;
  gameTitle: string;
  blunderPly: number;
  startPly: number; // blunderPly - 1
  sideToMove: 'b' | 'w';
  bestMoveUsi?: string;
  evalDropCp: number;
  overcome: boolean;
  overcomeAt?: string;
}

export function loadOvercomeRevengeMap(): Record<string, string> {
  try {
    const raw = getSafeStorage().getItem(REVENGE_OVERCOME_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function markRevengeOvercome(id: string): Record<string, string> {
  const map = loadOvercomeRevengeMap();
  map[id] = new Date().toISOString();
  try {
    getSafeStorage().setItem(REVENGE_OVERCOME_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
  return map;
}

export function unmarkRevengeOvercome(id: string): Record<string, string> {
  const map = loadOvercomeRevengeMap();
  delete map[id];
  try {
    getSafeStorage().setItem(REVENGE_OVERCOME_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
  return map;
}

export function isRepeatedBlunder(
  playedUsi: string,
  actualBlunderUsi?: string
): boolean {
  if (!playedUsi || !actualBlunderUsi) return false;
  return playedUsi.trim() === actualBlunderUsi.trim();
}

/**
 * Extracts blunder-eve positions (`ply - 1`) from analyzed self-games where
 * the moving side's evaluation dropped by at least `minDropCp`.
 */
export function extractRevengePositions(
  records: KifuRecord[],
  overcomeMap: Record<string, string> = {},
  minDropCp: number = 300
): RevengePositionItem[] {
  const items: RevengePositionItem[] = [];

  for (const rec of records) {
    if (rec.deletedAt) continue;
    if (rec.gameKind !== 'self') continue;
    if (!rec.evaluations) continue;
    const userSide = resolveSelfUserSide(rec);

    const plies = Object.keys(rec.evaluations)
      .map((k) => Number(k))
      .filter((n) => Number.isFinite(n) && n >= 2)
      .sort((a, b) => a - b);

    for (const ply of plies) {
      const prevEval = rec.evaluations[ply - 1];
      const curEval = rec.evaluations[ply];
      if (!prevEval || !curEval) continue;

      const isSenteMove = ply % 2 === 1;
      if (userSide && (isSenteMove ? 'b' : 'w') !== userSide) continue;
      const afterScoreForMover = isSenteMove ? curEval.scoreCp : -curEval.scoreCp;
      if (afterScoreForMover >= 1500) continue;
      const drop = isSenteMove
        ? prevEval.scoreCp - curEval.scoreCp
        : curEval.scoreCp - prevEval.scoreCp;

      if (drop >= minDropCp) {
        const id = `${rec.id}:${ply}`;
        const overcomeAt = overcomeMap[id];
        items.push({
          id,
          gameId: rec.id,
          gameTitle: rec.title,
          blunderPly: ply,
          startPly: ply - 1,
          sideToMove: isSenteMove ? 'b' : 'w',
          bestMoveUsi: prevEval.bestMove,
          evalDropCp: Math.round(drop),
          overcome: Boolean(overcomeAt),
          overcomeAt,
        });
      }
    }
  }

  return items.sort((a, b) => {
    if (a.overcome !== b.overcome) return a.overcome ? 1 : -1;
    return b.evalDropCp - a.evalDropCp;
  });
}

export type RevengeExtractMode = 'blunder_eve' | 'opening_collapse';

export interface OpeningCollapseOptions {
  maxEvenCp?: number;
  minDropCp?: number;
  maxPly?: number;
}

export function extractOpeningCollapsePositions(
  records: KifuRecord[],
  overcomeMap: Record<string, string> = {},
  options: OpeningCollapseOptions = {}
): RevengePositionItem[] {
  const maxEvenCp = options.maxEvenCp ?? 300;
  const minDropCp = options.minDropCp ?? 350;
  const maxPly = options.maxPly ?? 65;
  const items: RevengePositionItem[] = [];

  for (const rec of records) {
    if (rec.deletedAt) continue;
    if (rec.gameKind !== 'self') continue;
    if (!rec.evaluations) continue;
    const userSide = resolveSelfUserSide(rec);

    const plies = Object.keys(rec.evaluations)
      .map((k) => Number(k))
      .filter((n) => Number.isFinite(n) && n >= 2 && n <= maxPly)
      .sort((a, b) => a - b);

    for (const ply of plies) {
      const prevEval = rec.evaluations[ply - 1];
      const curEval = rec.evaluations[ply];
      if (!prevEval || !curEval) continue;
      if (Math.abs(prevEval.scoreCp) > maxEvenCp) continue;

      const isSenteMove = ply % 2 === 1;
      if (userSide && (isSenteMove ? 'b' : 'w') !== userSide) continue;
      const afterScoreForMover = isSenteMove ? curEval.scoreCp : -curEval.scoreCp;
      if (afterScoreForMover >= 1500) continue;
      const drop = isSenteMove
        ? prevEval.scoreCp - curEval.scoreCp
        : curEval.scoreCp - prevEval.scoreCp;

      if (drop >= minDropCp) {
        const id = `${rec.id}:open:${ply}`;
        const overcomeAt = overcomeMap[id];
        items.push({
          id,
          gameId: rec.id,
          gameTitle: rec.title,
          blunderPly: ply,
          startPly: ply - 1,
          sideToMove: isSenteMove ? 'b' : 'w',
          bestMoveUsi: prevEval.bestMove,
          evalDropCp: Math.round(drop),
          overcome: Boolean(overcomeAt),
          overcomeAt,
        });
        break;
      }
    }
  }

  return items.sort((a, b) => {
    if (a.overcome !== b.overcome) return a.overcome ? 1 : -1;
    return b.evalDropCp - a.evalDropCp;
  });
}
