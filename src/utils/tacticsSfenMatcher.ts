/**
 * Tactics Note SFEN Matcher (Issue #110).
 * Builds an in-memory SFEN-keyed index of TacticsNoteItems so Studio can
 * surface matching notes/tips automatically when reaching a studied position.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import type { TacticsNoteItem } from '../types/tacticsNote';
import {
  INITIAL_HIRATE_SFEN_KEY,
  normalizePositionSfenKey,
} from './sfenReverseSearch';
import { extractTacticTargetSfen } from './tacticsHierarchyAndLinks';

export interface MatchedTacticNote {
  id: string;
  title: string;
  summary: string;
  tip?: string;
  pros?: string;
  cons?: string;
}

/**
 * Builds a normalized SFEN -> MatchedTacticNote[] lookup map.
 */
export function buildTacticsSfenIndex(
  tactics: TacticsNoteItem[]
): Map<string, MatchedTacticNote[]> {
  const index = new Map<string, MatchedTacticNote[]>();

  for (const item of tactics) {
    const candidates = [item.sfen, extractTacticTargetSfen(item)].filter(
      (s): s is string => Boolean(s && s.trim())
    );
    const entry: MatchedTacticNote = {
      id: item.id,
      title: item.title,
      summary: item.summary,
      tip: item.tip,
      pros: item.pros,
      cons: item.cons,
    };

    for (const rawSfen of candidates) {
      const key = normalizePositionSfenKey(rawSfen);
      if (!key || key === INITIAL_HIRATE_SFEN_KEY) continue;
      const list = index.get(key);
      if (list) {
        if (!list.some((existing) => existing.id === item.id)) {
          list.push(entry);
        }
      } else {
        index.set(key, [entry]);
      }
    }
  }

  return index;
}

/**
 * Finds all TacticsNoteItems matching the given board SFEN.
 */
export function findMatchingTacticsBySfen(
  index: Map<string, MatchedTacticNote[]>,
  currentSfen: string
): MatchedTacticNote[] {
  if (!currentSfen) return [];
  const key = normalizePositionSfenKey(currentSfen);
  if (!key || key === INITIAL_HIRATE_SFEN_KEY) return [];
  return index.get(key) ?? [];
}
