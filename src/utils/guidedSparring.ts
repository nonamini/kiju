/**
 * Guided Sparring Utilities (Issue #111).
 * Builds a guided opening configuration from a Tactic Note and resolves
 * whether the AI should play the next guided move or transition to free play.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import type { TacticsNoteItem } from '../types/tacticsNote';
import { extractUsiMovesFromJkf } from './kifuShareLink';

export type GuidedStopOffset = 0 | 1 | 2;

export interface GuidedSparringConfig {
  tacticId: string;
  tacticTitle: string;
  moves: string[];
  freePlayFromPly: number;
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
  const moves = extractMovesFromTactic(tactic);
  if (moves.length === 0) return null;

  const freePlayFromPly = Math.max(1, moves.length - stopOffset);
  return {
    tacticId: tactic.id,
    tacticTitle: tactic.title,
    moves,
    freePlayFromPly,
  };
}

/**
 * Resolves the next AI move under Guided Sparring.
 * Returns `isGuidedActive: true` with `moveUsi` while the game matches
 * the tactic's prefix and has not reached `freePlayFromPly`.
 */
export function resolveGuidedAiMove(
  config: GuidedSparringConfig | null,
  playedMoves: string[],
  currentPly: number
): GuidedMoveResolution {
  if (!config || config.moves.length === 0) {
    return {
      moveUsi: null,
      isGuidedActive: false,
      remainingGuidedPlies: 0,
      reason: 'inactive',
    };
  }

  if (currentPly >= config.freePlayFromPly || currentPly >= config.moves.length) {
    return {
      moveUsi: null,
      isGuidedActive: false,
      remainingGuidedPlies: 0,
      reason: 'completed',
    };
  }

  for (let i = 0; i < currentPly; i++) {
    if (playedMoves[i] !== config.moves[i]) {
      return {
        moveUsi: null,
        isGuidedActive: false,
        remainingGuidedPlies: 0,
        reason: 'deviated',
      };
    }
  }

  const nextMove = config.moves[currentPly] ?? null;
  if (!nextMove) {
    return {
      moveUsi: null,
      isGuidedActive: false,
      remainingGuidedPlies: 0,
      reason: 'completed',
    };
  }

  const targetEnd = Math.min(config.freePlayFromPly, config.moves.length);
  return {
    moveUsi: nextMove,
    isGuidedActive: true,
    remainingGuidedPlies: Math.max(0, targetEnd - currentPly),
    reason: 'guiding',
  };
}
