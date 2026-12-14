/**
 * Thin shogi.js Helper Utilities (Issue #134).
 * Provides SFEN initialization, USI move application, and Japanese move
 * formatting directly on `shogi.js` instances to replace `utils/shogiBoard.ts`.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import { Shogi } from 'shogi.js';
import type { Formats } from 'json-kifu-format';
import { HIRATE_SFEN } from './positionEditor';
import { formatUsiToJapanese } from './usiFormatter';

const USI_DROP_PIECE_TO_KIND: Record<string, Formats.Kind> = {
  P: 'FU',
  L: 'KY',
  N: 'KE',
  S: 'GI',
  G: 'KI',
  B: 'KA',
  R: 'HI',
};

function parseUsiRank(ch: string): number {
  const code = ch.charCodeAt(0) - 96; // 'a' -> 1 .. 'i' -> 9
  return code >= 1 && code <= 9 ? code : 0;
}

/**
 * Creates a `shogi.js` Shogi instance initialized from SFEN (defaults to hirate).
 */
export function createShogiFromSfen(sfen?: string): Shogi {
  const shogi = new Shogi();
  const target = sfen && sfen.trim() ? sfen.trim() : HIRATE_SFEN;
  try {
    shogi.initializeFromSFENString(target);
  } catch {
    shogi.initializeFromSFENString(HIRATE_SFEN);
  }
  return shogi;
}

/**
 * Applies a single USI move string (e.g. "7g7f", "2b3c+", "P*5e") to a `Shogi` instance.
 */
export function applyUsiMoveToShogi(shogi: Shogi, usi: string): boolean {
  const clean = usi.trim();
  if (!clean || clean === 'resign' || clean === 'win') return false;

  try {
    if (clean[1] === '*' && clean.length >= 4) {
      const kind = USI_DROP_PIECE_TO_KIND[clean[0] ?? ''];
      const toX = Number(clean[2]);
      const toY = parseUsiRank(clean[3] ?? '');
      if (!kind || !toX || !toY) return false;
      shogi.drop(toX, toY, kind, shogi.turn);
      return true;
    }

    if (clean.length < 4) return false;
    const fromX = Number(clean[0]);
    const fromY = parseUsiRank(clean[1] ?? '');
    const toX = Number(clean[2]);
    const toY = parseUsiRank(clean[3] ?? '');
    const promote = clean[4] === '+';
    if (!fromX || !fromY || !toX || !toY) return false;
    shogi.move(fromX, fromY, toX, toY, promote);
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates a `Shogi` instance from `startSfen` and applies `usiMoves` sequentially.
 */
export function applyUsiMovesToShogi(
  startSfen: string,
  usiMoves: string[]
): Shogi {
  const shogi = createShogiFromSfen(startSfen);
  for (const usi of usiMoves) {
    if (!applyUsiMoveToShogi(shogi, usi)) break;
  }
  return shogi;
}

/**
 * Formats a USI move in Japanese notation on the given `Shogi` position.
 */
export function formatUsiMoveOnShogi(shogi: Shogi, usi: string): string {
  const turn: 0 | 1 = shogi.turn === 1 ? 1 : 0;
  return formatUsiToJapanese(usi, turn, shogi);
}
