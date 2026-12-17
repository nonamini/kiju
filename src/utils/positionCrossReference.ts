/**
 * Position Cross-Reference helpers (Issue #204).
 * Groups SFEN reverse-search matches into My Games, Pro Games, and Study/Joseki,
 * aggregates next-move frequencies and win rates, and matches TacticsNoteItems.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import type { TacticsNoteItem } from '../types/tacticsNote';
import {
  normalizePositionSfenKey,
  type SfenReverseMatch,
} from './sfenReverseSearch';

export interface NextMoveStat {
  moveLabel: string;
  count: number;
  senteWins: number;
  goteWins: number;
}

export interface GroupedPositionMatches {
  all: SfenReverseMatch[];
  myGames: SfenReverseMatch[];
  proGames: SfenReverseMatch[];
  studyGames: SfenReverseMatch[];
  nextMoves: NextMoveStat[];
}

export interface TacticsNoteMatch {
  item: TacticsNoteItem;
  matchedReason: 'sfen' | 'kifu_link';
}

export function groupPositionMatches(
  matches: SfenReverseMatch[]
): GroupedPositionMatches {
  const myGames: SfenReverseMatch[] = [];
  const proGames: SfenReverseMatch[] = [];
  const studyGames: SfenReverseMatch[] = [];
  const moveMap = new Map<string, NextMoveStat>();

  for (const match of matches) {
    const kind = match.record.gameKind;
    if (kind === 'self') {
      myGames.push(match);
    } else if (kind === 'pro' || kind === 'ladies') {
      proGames.push(match);
    } else {
      studyGames.push(match);
    }

    if (match.nextMoveLabel) {
      const existing = moveMap.get(match.nextMoveLabel) ?? {
        moveLabel: match.nextMoveLabel,
        count: 0,
        senteWins: 0,
        goteWins: 0,
      };
      existing.count += 1;
      if (match.record.winner === 'sente') {
        existing.senteWins += 1;
      } else if (match.record.winner === 'gote') {
        existing.goteWins += 1;
      }
      moveMap.set(match.nextMoveLabel, existing);
    }
  }

  const nextMoves = Array.from(moveMap.values()).sort(
    (a, b) => b.count - a.count
  );

  return {
    all: matches,
    myGames,
    proGames,
    studyGames,
    nextMoves,
  };
}

export function findMatchingTacticsNotes(
  targetSfen: string,
  items: TacticsNoteItem[],
  matchedRecordIds: Set<string>
): TacticsNoteMatch[] {
  const targetKey = normalizePositionSfenKey(targetSfen);
  const results: TacticsNoteMatch[] = [];
  const seenIds = new Set<string>();

  for (const item of items) {
    if (seenIds.has(item.id)) continue;

    let sfenMatched = false;
    if (targetKey) {
      if (item.sfen && normalizePositionSfenKey(item.sfen) === targetKey) {
        sfenMatched = true;
      } else if (Array.isArray(item.branches)) {
        sfenMatched = item.branches.some(
          (branch) =>
            Boolean(branch.sfen) &&
            normalizePositionSfenKey(branch.sfen!) === targetKey
        );
      }
    }

    if (sfenMatched) {
      seenIds.add(item.id);
      results.push({ item, matchedReason: 'sfen' });
      continue;
    }

    const kifuLinked =
      Array.isArray(item.freeBlocks) &&
      item.freeBlocks.some(
        (block) => block.type === 'kifu' && matchedRecordIds.has(block.kifuId)
      );

    if (kifuLinked) {
      seenIds.add(item.id);
      results.push({ item, matchedReason: 'kifu_link' });
    }
  }

  return results;
}
