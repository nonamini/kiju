/**
 * Player Directory Auto-Enrichment & Dedicated Trace Set Builder (Issue #115).
 * Computes unlock progress toward a player's dedicated trace practice set
 * and curates top games (prioritizing wins, recent dates, and longer games).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import type { KifuRecord } from '../types/kifuRecord';
import type { ShogiPlayerProfile } from '../types/player';

export const PLAYER_TRACE_UNLOCK_THRESHOLD = 3;

export interface PlayerTraceSetItem {
  recordId: string;
  title: string;
  openingName: string;
  matchDate?: string;
  totalPlies: number;
  playerSide: 'sente' | 'gote';
  isWin: boolean;
}

export interface PlayerTraceSetStatus {
  totalGames: number;
  analyzedGamesCount: number;
  isUnlocked: boolean;
  remainingGames: number;
  progressPct: number;
  items: PlayerTraceSetItem[];
}

export function buildPlayerTraceSet(
  player: ShogiPlayerProfile,
  records: KifuRecord[],
  maxItems = 5
): PlayerTraceSetStatus {
  const playerGames = records.filter(
    (r) =>
      !r.deletedAt &&
      (r.sentePlayerId === player.id || r.gotePlayerId === player.id)
  );

  const totalGames = playerGames.length;
  const isUnlocked = totalGames >= PLAYER_TRACE_UNLOCK_THRESHOLD;
  const remainingGames = Math.max(0, PLAYER_TRACE_UNLOCK_THRESHOLD - totalGames);
  const progressPct = Math.min(
    100,
    Math.round((totalGames / PLAYER_TRACE_UNLOCK_THRESHOLD) * 100)
  );

  const analyzedGamesCount = playerGames.filter(
    (r) => Boolean(r.evaluationSummary) || r.analysisStatus === 'completed'
  ).length;

  const items: PlayerTraceSetItem[] = playerGames
    .map((r) => {
      const playerSide: 'sente' | 'gote' =
        r.sentePlayerId === player.id ? 'sente' : 'gote';
      const isWin =
        (playerSide === 'sente' && r.winner === 'sente') ||
        (playerSide === 'gote' && r.winner === 'gote');
      return {
        recordId: r.id,
        title: r.title,
        openingName: r.openingName,
        matchDate: r.matchDate,
        totalPlies: r.totalPlies,
        playerSide,
        isWin,
      };
    })
    .sort((a, b) => {
      if (a.isWin !== b.isWin) return a.isWin ? -1 : 1;
      const dateCmp = (b.matchDate ?? '').localeCompare(a.matchDate ?? '');
      if (dateCmp !== 0) return dateCmp;
      return b.totalPlies - a.totalPlies;
    })
    .slice(0, maxItems);

  return {
    totalGames,
    analyzedGamesCount,
    isUnlocked,
    remainingGames,
    progressPct,
    items,
  };
}
