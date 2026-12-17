/**
 * Heatmap styling helpers for JosekiTreeVisualizer (Issue #205).
 * Computes node fill/stroke colors for Win Rate, Mastery, and Blunder Rate modes,
 * plus Wanted Branch detection (self games present with 0 pro games).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import type { KifuRecord } from '../types/kifuRecord';

export type TreeHeatmapMode =
  | 'default'
  | 'win_rate'
  | 'mastery'
  | 'blunder_rate';

export interface HeatmapNodeInput {
  gameCount: number;
  gameIds: string[];
  senteWins: number;
  goteWins: number;
  proCount: number;
  selfCount: number;
}

export interface NodeHeatmapStyle {
  fill: string;
  stroke: string;
  badgeText?: string;
  isWanted: boolean;
}

export function buildBlunderCountMap(
  records: KifuRecord[]
): Map<string, number> {
  const map = new Map<string, number>();
  for (const record of records) {
    if (record.evaluationSummary) {
      const total =
        record.evaluationSummary.black.blunderCount +
        record.evaluationSummary.white.blunderCount;
      map.set(record.id, total);
    }
  }
  return map;
}

export function computeNodeHeatmapStyle(
  node: HeatmapNodeInput,
  mode: TreeHeatmapMode,
  blunderCountByGameId: Map<string, number>
): NodeHeatmapStyle {
  const isWanted = node.selfCount >= 1 && node.proCount === 0;

  if (mode === 'win_rate') {
    const decided = node.senteWins + node.goteWins;
    if (decided === 0) {
      return { fill: '#1e293b', stroke: '#64748b', isWanted };
    }
    const pct = Math.round((node.senteWins / decided) * 100);
    if (pct >= 60) {
      return {
        fill: '#065f46',
        stroke: '#34d399',
        badgeText: `${pct}%`,
        isWanted,
      };
    }
    if (pct <= 40) {
      return {
        fill: '#881337',
        stroke: '#fb7185',
        badgeText: `${pct}%`,
        isWanted,
      };
    }
    return {
      fill: '#78350f',
      stroke: '#fbbf24',
      badgeText: `${pct}%`,
      isWanted,
    };
  }

  if (mode === 'mastery') {
    const badgeText = `${node.gameCount}`;
    if (node.gameCount >= 10) {
      return { fill: '#065f46', stroke: '#34d399', badgeText, isWanted };
    }
    if (node.gameCount >= 4) {
      return { fill: '#075985', stroke: '#38bdf8', badgeText, isWanted };
    }
    if (node.gameCount >= 2) {
      return { fill: '#78350f', stroke: '#fbbf24', badgeText, isWanted };
    }
    return { fill: '#1e293b', stroke: '#64748b', badgeText, isWanted };
  }

  if (mode === 'blunder_rate') {
    let analyzedCount = 0;
    let totalBlunders = 0;
    for (const id of node.gameIds) {
      const count = blunderCountByGameId.get(id);
      if (typeof count === 'number') {
        analyzedCount += 1;
        totalBlunders += count;
      }
    }
    if (analyzedCount === 0) {
      return { fill: '#1e293b', stroke: '#64748b', isWanted };
    }
    const avg = totalBlunders / analyzedCount;
    const badgeText = avg.toFixed(1);
    if (avg >= 3) {
      return { fill: '#881337', stroke: '#fb7185', badgeText, isWanted };
    }
    if (avg >= 1.5) {
      return { fill: '#78350f', stroke: '#fbbf24', badgeText, isWanted };
    }
    return { fill: '#065f46', stroke: '#34d399', badgeText, isWanted };
  }

  return { fill: '#1e293b', stroke: '#64748b', isWanted };
}
