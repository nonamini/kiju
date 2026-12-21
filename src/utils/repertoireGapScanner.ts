/**
 * Repertoire Blind-Spot (Gap) Scanner (Issue #238).
 * Scans the user's opening repertoire for:
 *  - `unresearched_branch`: evaluated bestMoves not covered in any repertoire branch.
 *  - `losing_line`: early-opening positions where evaluation drops below -250cp.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import type { KifuRecord } from '../types/kifuRecord';
import { formatUsiToJapanese } from './usiFormatter';

export type RepertoireGapKind = 'unresearched_branch' | 'losing_line';

export interface RepertoireGapItem {
  id: string;
  kind: RepertoireGapKind;
  ply: number;
  gameId: string;
  gameTitle: string;
  moveLabel: string;
  scoreCp?: number;
}

export interface RepertoireGapScanOptions {
  maxPly?: number;
  losingThresholdCp?: number;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

function buildPlayedNextMovesByPrefix(
  records: KifuRecord[],
  maxPly: number
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const rec of records) {
    if (rec.deletedAt || !rec.openingLine || rec.openingLine.length === 0) continue;
    let prefix = '';
    const limit = Math.min(rec.openingLine.length, maxPly);
    for (let i = 0; i < limit; i++) {
      const mv = rec.openingLine[i];
      if (!mv) break;
      let set = map.get(prefix);
      if (!set) {
        set = new Set<string>();
        map.set(prefix, set);
      }
      set.add(mv.usi);
      prefix = prefix ? `${prefix}>${mv.usi}` : mv.usi;
    }
  }
  return map;
}

function scanSingleRecord(
  rec: KifuRecord,
  playedMap: Map<string, Set<string>>,
  maxPly: number,
  losingThresholdCp: number
): RepertoireGapItem[] {
  const gaps: RepertoireGapItem[] = [];
  if (rec.deletedAt || !rec.evaluations) return gaps;

  let prefix = '';
  const line = rec.openingLine ?? [];
  for (let ply = 1; ply <= maxPly; ply++) {
    const ev = rec.evaluations[ply];
    if (ev) {
      const turn: 0 | 1 = ply % 2 === 0 ? 0 : 1;
      const povScore = ply % 2 === 1 ? ev.scoreCp : -ev.scoreCp;
      if (povScore <= -losingThresholdCp) {
        const mvLabel =
          line[ply - 1]?.japaneseMove ??
          (ev.bestMove ? formatUsiToJapanese(ev.bestMove, turn) : `${ply}手目`);
        gaps.push({
          id: `losing:${rec.id}:${ply}`,
          kind: 'losing_line',
          ply,
          gameId: rec.id,
          gameTitle: rec.title,
          moveLabel: mvLabel,
          scoreCp: povScore,
        });
      }

      if (ev.bestMove && ev.bestMove !== 'resign' && ev.bestMove !== 'none') {
        const nextSet = playedMap.get(prefix);
        if (nextSet && !nextSet.has(ev.bestMove)) {
          const mvLabel = formatUsiToJapanese(ev.bestMove, turn);
          gaps.push({
            id: `unresearched:${rec.id}:${ply}:${ev.bestMove}`,
            kind: 'unresearched_branch',
            ply,
            gameId: rec.id,
            gameTitle: rec.title,
            moveLabel: mvLabel || ev.bestMove,
            scoreCp: povScore,
          });
        }
      }
    }

    const mv = line[ply - 1];
    if (!mv) break;
    prefix = prefix ? `${prefix}>${mv.usi}` : mv.usi;
  }

  return gaps;
}

/**
 * Synchronous repertoire gap scan.
 */
export function scanRepertoireGaps(
  records: KifuRecord[],
  options?: Pick<RepertoireGapScanOptions, 'maxPly' | 'losingThresholdCp'>
): RepertoireGapItem[] {
  const maxPly = options?.maxPly ?? 30;
  const losingThresholdCp = options?.losingThresholdCp ?? 250;
  const playedMap = buildPlayedNextMovesByPrefix(records, maxPly);
  const all: RepertoireGapItem[] = [];

  for (const rec of records) {
    all.push(...scanSingleRecord(rec, playedMap, maxPly, losingThresholdCp));
  }
  return all;
}

/**
 * Async chunked repertoire gap scan with progress & AbortSignal support.
 */
export async function scanRepertoireGapsAsync(
  records: KifuRecord[],
  options?: RepertoireGapScanOptions
): Promise<RepertoireGapItem[]> {
  const maxPly = options?.maxPly ?? 30;
  const losingThresholdCp = options?.losingThresholdCp ?? 250;
  const playedMap = buildPlayedNextMovesByPrefix(records, maxPly);
  const total = records.length;
  const all: RepertoireGapItem[] = [];

  for (let i = 0; i < total; i++) {
    if (options?.signal?.aborted) {
      break;
    }
    const rec = records[i];
    if (rec) {
      all.push(...scanSingleRecord(rec, playedMap, maxPly, losingThresholdCp));
    }
    options?.onProgress?.(i + 1, total);
    if ((i + 1) % 10 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  return all;
}
