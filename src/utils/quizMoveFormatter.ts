/**
 * Japanese move formatting helpers for TacticalQuizCard lists and the interactive editor.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import type { TacticalQuizCard } from '../types/quiz';
import {
  applyUsiMovesToShogi,
  applyUsiMoveToShogi,
  createShogiFromSfen,
  formatUsiMoveOnShogi,
} from './shogiJsHelper';

export interface FormattedUsiStep {
  usi: string;
  label: string;
  sfenAfter: string;
  lastMove: {
    from?: { x: number; y: number };
    to: { x: number; y: number };
  };
}

/**
 * Replays a card's setup USI moves from `startSfen` to obtain the quiz position SFEN.
 */
export function resolveQuizPositionSfen(
  card: Pick<TacticalQuizCard, 'startSfen' | 'usiMovesToPosition'>
): string {
  try {
    return applyUsiMovesToShogi(card.startSfen, card.usiMovesToPosition).toSFENString();
  } catch {
    return card.startSfen;
  }
}

/**
 * Formats a TacticalQuizCard's `bestMove` USI string into readable Japanese notation
 * (e.g. "▲５五角") using the resolved quiz board state.
 */
export function formatQuizBestMoveJapanese(
  card: Pick<TacticalQuizCard, 'startSfen' | 'usiMovesToPosition' | 'sideToMove' | 'bestMove'>
): string {
  if (!card.bestMove) return '';
  try {
    const shogi = applyUsiMovesToShogi(card.startSfen, card.usiMovesToPosition);
    return formatUsiMoveOnShogi(shogi, card.bestMove) || card.bestMove;
  } catch {
    return card.bestMove;
  }
}

/**
 * Replays a sequence of USI moves from `baseSfen` and returns step-by-step
 * Japanese labels, resulting SFENs, and last-move coordinates.
 */
export function formatUsiLineFromSfen(
  baseSfen: string,
  usiLine: readonly string[],
  maxPlies: number = 6
): FormattedUsiStep[] {
  const steps: FormattedUsiStep[] = [];
  if (!baseSfen || usiLine.length === 0) return steps;

  try {
    const shogi = createShogiFromSfen(baseSfen);

    for (let i = 0; i < usiLine.length && steps.length < maxPlies; i++) {
      const usi = usiLine[i];
      if (!usi) break;
      const label = formatUsiMoveOnShogi(shogi, usi) || usi;

      const isDrop = usi[1] === '*';
      const toX = Number(usi[2]);
      const toY = (usi.charCodeAt(3) - 96) || 0;
      const from = !isDrop ? { x: Number(usi[0]), y: usi.charCodeAt(1) - 96 } : undefined;

      if (!applyUsiMoveToShogi(shogi, usi)) break;

      steps.push({
        usi,
        label,
        sfenAfter: shogi.toSFENString(),
        lastMove: {
          from,
          to: { x: toX, y: toY },
        },
      });
    }
  } catch {
    return steps;
  }

  return steps;
}
