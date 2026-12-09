/**
 * Highlight 3-Move Trace Picker (Issue #106).
 * Finds the largest evaluation turning point in a game and returns
 * a short 3-ply trace window around it.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import type { MoveEvaluation } from '../types/shogi';

export interface HighlightTraceWindow {
  startPly: number;
  endPly: number;
  peakPly: number;
  swingCp: number;
}

function clampEvalScore(ev: MoveEvaluation): number {
  if (ev.isMate) {
    return ev.scoreCp >= 0 ? 3000 : -3000;
  }
  return Math.max(-3000, Math.min(3000, ev.scoreCp));
}

/**
 * Picks a 3-ply trace window centered on the largest evaluation swing (>= 100cp).
 */
export function pickHighlightTraceWindow(
  evalHistory: Map<number, MoveEvaluation>,
  totalPlies: number,
  windowPlies = 3
): HighlightTraceWindow | null {
  if (totalPlies < 1 || evalHistory.size < 2) return null;

  let peakPly = -1;
  let maxSwing = 0;

  for (let ply = 1; ply <= totalPlies; ply++) {
    const prev = evalHistory.get(ply - 1);
    const cur = evalHistory.get(ply);
    if (!prev || !cur) continue;
    const swing = Math.abs(clampEvalScore(cur) - clampEvalScore(prev));
    if (swing > maxSwing) {
      maxSwing = swing;
      peakPly = ply;
    }
  }

  if (peakPly < 0 || maxSwing < 100) return null;

  const startPly = Math.max(0, peakPly - 1);
  const endPly = Math.min(totalPlies, startPly + windowPlies);
  return {
    startPly,
    endPly,
    peakPly,
    swingCp: maxSwing,
  };
}
