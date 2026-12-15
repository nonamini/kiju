/**
 * Guided Sparring Utilities (Issue #111).
 * Builds a guided opening configuration from a Tactic Note and resolves
 * whether the AI should play the next guided move or transition to free play.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import type { TacticsNoteItem } from '../types/tacticsNote';
import { extractUsiMovesFromJkf } from './kifuShareLink';

export type GuidedStopOffset = 0 | 1 | 2;

export interface GuidedSparringLine {
  moves: string[];
  freePlayFromPly: number;
}

export interface GuidedSparringConfig {
  tacticId: string;
  tacticTitle: string;
  moves: string[];
  freePlayFromPly: number;
  lines: GuidedSparringLine[];
}

export interface GuidedMoveResolution {
  moveUsi: string | null;
  isGuidedActive: boolean;
  remainingGuidedPlies: number;
  reason: 'guiding' | 'completed' | 'deviated' | 'inactive';
}

function extractMovesFromTactic(tactic: TacticsNoteItem): string[] {
  if (tactic.moves && tactic.moves.length > 0) {
    return tactic.moves.filter(Boolean);
  }
  if (tactic.jkfJson) {
    try {
      return extractUsiMovesFromJkf(
        JSON.parse(tactic.jkfJson) as Parameters<typeof extractUsiMovesFromJkf>[0]
      );
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Builds a GuidedSparringConfig from a TacticsNoteItem.
 * Returns null if the tactic has no usable move sequence.
 */
export function buildGuidedSparringConfig(
  tactic: TacticsNoteItem,
  stopOffset: GuidedStopOffset = 0
): GuidedSparringConfig | null {
  const mainMoves = extractMovesFromTactic(tactic);
  const branchLines = (tactic.branches ?? [])
    .map((b) => b.moves.filter(Boolean))
    .filter((m) => m.length > 0);

  const rawLines = mainMoves.length > 0 ? [mainMoves, ...branchLines] : branchLines;
  if (rawLines.length === 0) return null;

  const lines: GuidedSparringLine[] = rawLines.map((lineMoves) => ({
    moves: lineMoves,
    freePlayFromPly: Math.max(1, lineMoves.length - stopOffset),
  }));

  const primary = lines[0]!;
  return {
    tacticId: tactic.id,
    tacticTitle: tactic.title,
    moves: primary.moves,
    freePlayFromPly: primary.freePlayFromPly,
    lines,
  };
}

/**
 * Resolves the next AI move under Guided Sparring.
 * Returns `isGuidedActive: true` with `moveUsi` while the game matches
 * any line (main trunk or branch) in the tactic and has not reached `freePlayFromPly`.
 */
export function resolveGuidedAiMove(
  config: GuidedSparringConfig | null,
  playedMoves: string[],
  currentPly: number
): GuidedMoveResolution {
  if (!config || config.lines.length === 0) {
    return {
      moveUsi: null,
      isGuidedActive: false,
      remainingGuidedPlies: 0,
      reason: 'inactive',
    };
  }

  const matchingLines = config.lines.filter((line) => {
    if (line.moves.length < currentPly) return false;
    for (let i = 0; i < currentPly; i++) {
      if (playedMoves[i] !== line.moves[i]) return false;
    }
    return true;
  });

  if (matchingLines.length === 0) {
    return {
      moveUsi: null,
      isGuidedActive: false,
      remainingGuidedPlies: 0,
      reason: 'deviated',
    };
  }

  const activeLine = matchingLines.find(
    (line) => currentPly < line.freePlayFromPly && currentPly < line.moves.length
  );
  if (!activeLine) {
    return {
      moveUsi: null,
      isGuidedActive: false,
      remainingGuidedPlies: 0,
      reason: 'completed',
    };
  }

  const nextMove = activeLine.moves[currentPly] ?? null;
  if (!nextMove) {
    return {
      moveUsi: null,
      isGuidedActive: false,
      remainingGuidedPlies: 0,
      reason: 'completed',
    };
  }

  const targetEnd = Math.min(activeLine.freePlayFromPly, activeLine.moves.length);
  return {
    moveUsi: nextMove,
    isGuidedActive: true,
    remainingGuidedPlies: Math.max(0, targetEnd - currentPly),
    reason: 'guiding',
  };
}
