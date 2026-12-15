/**
 * Wanted Branches Detector (Issue #116).
 * Detects opening branches played in self-play games that have 0 pro/reference
 * games in the library, surfacing them as collection targets.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import type { KifuRecord } from '../types/kifuRecord';
import { extractUsiMovesFromJkf } from './kifuShareLink';
import { HIRATE_SFEN } from './positionEditor';
import { applyUsiMovesToShogi, formatUsiMoveOnShogi } from './shogiJsHelper';

export interface WantedBranchItem {
  id: string;
  ply: number;
  openingName: string;
  moveJapanese: string;
  selfCount: number;
  sampleRecordId: string;
  sampleRecordTitle: string;
}

function getRecordUsiMoves(rec: KifuRecord): string[] {
  if (rec.openingLine && rec.openingLine.length > 0) {
    return rec.openingLine.map((m) => m.usi).filter(Boolean);
  }
  if (rec.jkfJson && rec.jkfJson !== '{}') {
    try {
      return extractUsiMovesFromJkf(
        JSON.parse(rec.jkfJson) as Parameters<typeof extractUsiMovesFromJkf>[0]
      );
    } catch {
      return [];
    }
  }
  return [];
}

export function detectWantedBranches(
  records: KifuRecord[],
  maxItems = 3
): WantedBranchItem[] {
  const proPrefixes = new Set<string>();
  const activeRecords = records.filter((r) => !r.deletedAt);

  for (const rec of activeRecords) {
    if (
      rec.gameKind !== 'pro' &&
      rec.gameKind !== 'ladies' &&
      rec.gameKind !== 'joseki'
    ) {
      continue;
    }
    const moves = getRecordUsiMoves(rec);
    const limit = Math.min(14, moves.length);
    for (let p = 1; p <= limit; p++) {
      proPrefixes.add(moves.slice(0, p).join(','));
    }
  }

  const grouped = new Map<string, WantedBranchItem>();

  for (const rec of activeRecords) {
    if (rec.gameKind !== 'self') continue;
    const moves = getRecordUsiMoves(rec);
    if (moves.length < 4) continue;

    const limit = Math.min(14, moves.length);
    for (let p = 4; p <= limit; p++) {
      const prefixKey = moves.slice(0, p).join(',');
      if (proPrefixes.has(prefixKey)) continue;

      const existing = grouped.get(prefixKey);
      if (existing) {
        existing.selfCount += 1;
      } else {
        const prefixBefore = moves.slice(0, p - 1);
        const targetUsi = moves[p - 1] ?? '';
        const shogi = applyUsiMovesToShogi(HIRATE_SFEN, prefixBefore);
        const moveJapanese = formatUsiMoveOnShogi(shogi, targetUsi) || targetUsi;
        grouped.set(prefixKey, {
          id: `wanted_${p}_${prefixKey}`,
          ply: p,
          openingName: rec.openingName || rec.title,
          moveJapanese,
          selfCount: 1,
          sampleRecordId: rec.id,
          sampleRecordTitle: rec.title,
        });
      }
      break;
    }
  }

  return Array.from(grouped.values())
    .sort((a, b) => b.selfCount - a.selfCount || a.ply - b.ply)
    .slice(0, maxItems);
}
