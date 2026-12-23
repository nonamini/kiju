/**
 * Pure utility for computing square-by-square piece differences between two SFENs
 * for Dual-Board Study Workspace (#280).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { parsePositionSfen } from './positionEditor';

export interface BoardDiffSquare {
  x: number; // 1..9 (file)
  y: number; // 1..9 (rank)
}

export function computeBoardDiffSquares(
  sfenA: string,
  sfenB: string
): BoardDiffSquare[] {
  if (!sfenA.trim() || !sfenB.trim()) return [];
  const posA = parsePositionSfen(sfenA);
  const posB = parsePositionSfen(sfenB);
  const diffs: BoardDiffSquare[] = [];

  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      const a = posA.board[row]?.[col] ?? '';
      const b = posB.board[row]?.[col] ?? '';
      if (a !== b) {
        diffs.push({ x: 9 - col, y: row + 1 });
      }
    }
  }
  return diffs;
}
