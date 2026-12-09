/**
 * Research Route Divergence Detector & Aggregator (Issue #104).
 * Identifies the first ply where a played game diverges from the user's
 * studied opening tree records or tactics notes, and aggregates recurring
 * divergence points across multiple self-play games.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import type { KifuRecord } from '../types/kifuRecord';
import type { TacticsNoteItem } from '../types/tacticsNote';
import { extractUsiMovesFromJkf } from './kifuShareLink';

function extractUsiFromJkfJson(jkfJson?: string): string[] {
  if (!jkfJson) return [];
  try {
    return extractUsiMovesFromJkf(
      JSON.parse(jkfJson) as Parameters<typeof extractUsiMovesFromJkf>[0]
    );
  } catch {
    return [];
  }
}

export interface ResearchMoveSource {
  id: string;
  title: string;
  kind: 'tactic' | 'tree';
  moves: string[];
}

export interface ResearchDivergenceResult {
  outOfBookPly: number;
  playedMoveUsi: string;
  expectedMovesUsi: string[];
  matchedSourceTitles: string[];
  isUserTurnAtDivergence?: boolean;
}

export interface AggregatedDivergencePoint {
  key: string;
  ply: number;
  playedMoveUsi: string;
  expectedMovesUsi: string[];
  matchedSourceTitles: string[];
  count: number;
  sampleRecordId: string;
  sampleRecordTitle: string;
}

/**
 * Collects USI move sequences from TacticsNoteItem list and tree-included KifuRecords.
 */
export function collectResearchMoveSources(
  tactics: TacticsNoteItem[],
  records: KifuRecord[]
): ResearchMoveSource[] {
  const sources: ResearchMoveSource[] = [];

  for (const item of tactics) {
    const moves =
      item.moves && item.moves.length > 0
        ? item.moves
        : extractUsiFromJkfJson(item.jkfJson);
    if (moves.length > 0) {
      sources.push({
        id: item.id,
        title: item.title,
        kind: 'tactic',
        moves,
      });
    }
  }

  for (const rec of records) {
    if (!rec.isIncludedInTree && rec.gameKind !== 'joseki') continue;
    const moves =
      rec.openingLine && rec.openingLine.length > 0
        ? rec.openingLine.map((m) => m.usi).filter(Boolean)
        : extractUsiFromJkfJson(rec.jkfJson);
    if (moves.length > 0) {
      sources.push({
        id: rec.id,
        title: rec.title,
        kind: 'tree',
        moves,
      });
    }
  }

  return sources;
}

/**
 * Detects the first ply where `moves` diverges from all matching `sources`.
 * Returns null if the game never entered any studied route or stayed in-book.
 */
export function detectResearchDivergence(
  moves: string[],
  sources: ResearchMoveSource[],
  userIsSente?: boolean
): ResearchDivergenceResult | null {
  if (moves.length === 0 || sources.length === 0) return null;

  let activeSources = sources.filter((s) => s.moves.length > 0);
  if (activeSources.length === 0) return null;

  for (let i = 0; i < moves.length; i++) {
    const ply = i + 1;
    const played = moves[i];
    if (!played) break;

    const matching = activeSources.filter((s) => s.moves[i] === played);
    if (matching.length > 0) {
      activeSources = matching;
      continue;
    }

    if (ply === 1) {
      return null;
    }

    const expectedSet = new Set<string>();
    const titleSet = new Set<string>();
    for (const s of activeSources) {
      const expected = s.moves[i];
      if (expected) {
        expectedSet.add(expected);
        titleSet.add(s.title);
      }
    }

    if (expectedSet.size === 0) {
      return null;
    }

    const isUserTurnAtDivergence =
      userIsSente !== undefined
        ? (userIsSente && ply % 2 === 1) || (!userIsSente && ply % 2 === 0)
        : undefined;

    return {
      outOfBookPly: ply,
      playedMoveUsi: played,
      expectedMovesUsi: Array.from(expectedSet),
      matchedSourceTitles: Array.from(titleSet),
      isUserTurnAtDivergence,
    };
  }

  return null;
}

/**
 * Aggregates recurring divergence points across multiple self-play KifuRecords.
 */
export function aggregateResearchDivergences(
  records: KifuRecord[],
  sources: ResearchMoveSource[],
  maxItems = 8
): AggregatedDivergencePoint[] {
  if (sources.length === 0) return [];

  const grouped = new Map<string, AggregatedDivergencePoint>();

  for (const rec of records) {
    if (rec.gameKind !== 'self') continue;
    const moves = rec.jkfJson
      ? extractUsiFromJkfJson(rec.jkfJson)
      : rec.openingLine?.map((m) => m.usi).filter(Boolean) ?? [];
    if (moves.length < 2) continue;

    const div = detectResearchDivergence(moves, sources);
    if (!div) continue;

    const prefixKey = `${div.outOfBookPly}:${moves.slice(0, div.outOfBookPly).join(',')}`;
    const existing = grouped.get(prefixKey);
    if (existing) {
      existing.count += 1;
      for (const exp of div.expectedMovesUsi) {
        if (!existing.expectedMovesUsi.includes(exp)) {
          existing.expectedMovesUsi.push(exp);
        }
      }
      for (const title of div.matchedSourceTitles) {
        if (!existing.matchedSourceTitles.includes(title)) {
          existing.matchedSourceTitles.push(title);
        }
      }
    } else {
      grouped.set(prefixKey, {
        key: prefixKey,
        ply: div.outOfBookPly,
        playedMoveUsi: div.playedMoveUsi,
        expectedMovesUsi: [...div.expectedMovesUsi],
        matchedSourceTitles: [...div.matchedSourceTitles],
        count: 1,
        sampleRecordId: rec.id,
        sampleRecordTitle: rec.title,
      });
    }
  }

  return Array.from(grouped.values())
    .sort((a, b) => b.count - a.count || a.ply - b.ply)
    .slice(0, maxItems);
}
