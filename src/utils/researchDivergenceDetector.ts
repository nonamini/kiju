/**
 * Research Route Divergence Detector & Aggregator (Issue #104).
 * Identifies the first ply where a played game diverges from the user's
 * studied opening tree records or tactics notes, and aggregates recurring
 * divergence points across multiple self-play games.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import { Shogi } from 'shogi.js';
import type { KifuRecord } from '../types/kifuRecord';
import type { TacticsNoteItem } from '../types/tacticsNote';
import type { TacticalQuizCard } from '../types/quiz';
import { extractUsiMovesFromJkf } from './kifuShareLink';
import { INITIAL_HIRATE_SFEN, ShogiBoard } from './shogiBoard';
import { saveQuizCard } from './quizPoolStorage';
import { formatUsiToJapanese } from './usiFormatter';
import { parseUsiMove } from './shogiRules';

function formatDivergenceMoveJapanese(
  usi: string,
  prefixMoves: string[],
  turn: 0 | 1
): string {
  try {
    const board = ShogiBoard.fromSfen(INITIAL_HIRATE_SFEN);
    for (let i = 0; i < prefixMoves.length; i++) {
      const m = prefixMoves[i];
      if (!m) continue;
      const parsed = parseUsiMove(m, board, i + 1, board.getTurn());
      if (!parsed) break;
      board.applyMove(parsed);
    }
    const shogi = new Shogi();
    shogi.initializeFromSFENString(board.toSfen());
    return formatUsiToJapanese(usi, turn, shogi);
  } catch {
    return usi;
  }
}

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
  playedMoveJapanese: string;
  expectedMovesUsi: string[];
  expectedMovesJapanese: string[];
  matchedSourceTitles: string[];
  studiedDepth: number;
  reproductionRatePct: number;
  isUserTurnAtDivergence?: boolean;
}

export interface AggregatedDivergencePoint {
  key: string;
  ply: number;
  playedMoveUsi: string;
  playedMoveJapanese: string;
  expectedMovesUsi: string[];
  expectedMovesJapanese: string[];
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
    let maxStudiedDepth = 0;
    for (const s of activeSources) {
      const expected = s.moves[i];
      if (expected) {
        expectedSet.add(expected);
        titleSet.add(s.title);
        if (s.moves.length > maxStudiedDepth) {
          maxStudiedDepth = s.moves.length;
        }
      }
    }

    if (expectedSet.size === 0) {
      return null;
    }

    const reproductionRatePct =
      maxStudiedDepth > 0
        ? Math.min(100, Math.max(0, Math.round(((ply - 1) / maxStudiedDepth) * 100)))
        : 0;

    const isUserTurnAtDivergence =
      userIsSente !== undefined
        ? (userIsSente && ply % 2 === 1) || (!userIsSente && ply % 2 === 0)
        : undefined;

    const prefixMoves = moves.slice(0, i);
    const turnAtPly: 0 | 1 = ply % 2 === 1 ? 0 : 1;
    const expectedMovesUsi = Array.from(expectedSet);

    return {
      outOfBookPly: ply,
      playedMoveUsi: played,
      playedMoveJapanese: formatDivergenceMoveJapanese(played, prefixMoves, turnAtPly),
      expectedMovesUsi,
      expectedMovesJapanese: expectedMovesUsi.map((u) =>
        formatDivergenceMoveJapanese(u, prefixMoves, turnAtPly)
      ),
      matchedSourceTitles: Array.from(titleSet),
      studiedDepth: maxStudiedDepth,
      reproductionRatePct,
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
        playedMoveJapanese: div.playedMoveJapanese,
        expectedMovesUsi: [...div.expectedMovesUsi],
        expectedMovesJapanese: [...div.expectedMovesJapanese],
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

/**
 * Builds a TacticalQuizCard from a research divergence point so it can be
 * practiced in Quiz / Daily 1-Question Drill.
 */
export function buildDivergenceQuizCard(
  divergence: ResearchDivergenceResult,
  movesBeforeDivergence: string[],
  gameId: string
): TacticalQuizCard | null {
  const bestMove = divergence.expectedMovesUsi[0];
  if (!bestMove) return null;

  return {
    id: `div_${gameId}_${divergence.outOfBookPly}`,
    source: 'manual',
    sourceGameId: gameId,
    openingId: 'research',
    title: divergence.matchedSourceTitles[0],
    type: 'attack',
    ply: divergence.outOfBookPly,
    startSfen: INITIAL_HIRATE_SFEN,
    usiMovesToPosition: movesBeforeDivergence,
    sideToMove: divergence.outOfBookPly % 2 === 1 ? 'b' : 'w',
    bestMove,
    pv: [bestMove],
    scoreCpBefore: 0,
    createdAt: new Date().toISOString(),
    isEnabled: true,
  };
}

/**
 * Enqueues a missed research divergence position into quizPoolStorage.
 */
export function enqueueDivergenceToQuizPool(
  divergence: ResearchDivergenceResult,
  movesBeforeDivergence: string[],
  gameId: string
): TacticalQuizCard | null {
  const card = buildDivergenceQuizCard(divergence, movesBeforeDivergence, gameId);
  if (!card) return null;
  saveQuizCard(card);
  return card;
}
