/**
 * Thin shogi.js Helper Utilities (Issue #134).
 * Provides SFEN initialization, USI move application, and Japanese move
 * formatting directly on `shogi.js` instances to replace `utils/shogiBoard.ts`.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import { Piece, Shogi } from 'shogi.js';
import type { Formats } from 'json-kifu-format';
import type { Color, PieceType, ShogiMove } from '../types/shogi';
import { HIRATE_SFEN } from './positionEditor';
import { formatUsiToJapanese } from './usiFormatter';

export const INITIAL_HIRATE_SFEN = HIRATE_SFEN;

export type BoardPiece =
  | 'p' | 'l' | 'n' | 's' | 'g' | 'b' | 'r' | 'k'
  | '+p' | '+l' | '+n' | '+s' | '+b' | '+r'
  | 'P' | 'L' | 'N' | 'S' | 'G' | 'B' | 'R' | 'K'
  | '+P' | '+L' | '+N' | '+S' | '+B' | '+R';

const KIND_TO_SFEN_CHAR: Record<string, { b: BoardPiece; w: BoardPiece }> = {
  FU: { b: 'P', w: 'p' },
  KY: { b: 'L', w: 'l' },
  KE: { b: 'N', w: 'n' },
  GI: { b: 'S', w: 's' },
  KI: { b: 'G', w: 'g' },
  KA: { b: 'B', w: 'b' },
  HI: { b: 'R', w: 'r' },
  OU: { b: 'K', w: 'k' },
  TO: { b: '+P', w: '+p' },
  NY: { b: '+L', w: '+l' },
  NK: { b: '+N', w: '+n' },
  NG: { b: '+S', w: '+s' },
  UM: { b: '+B', w: '+b' },
  RY: { b: '+R', w: '+r' },
};

const PIECE_TYPE_TO_USI_DROP: Record<PieceType, string> = {
  FU: 'P',
  KY: 'L',
  KE: 'N',
  GI: 'S',
  KI: 'G',
  KA: 'B',
  HI: 'R',
  OU: 'K',
  TO: 'P',
  NY: 'L',
  NK: 'N',
  NG: 'S',
  UM: 'B',
  RY: 'R',
};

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
    const inPromotionZone =
      shogi.turn === 0 ? fromY <= 3 || toY <= 3 : fromY >= 7 || toY >= 7;
    const promote = clean[4] === '+' && inPromotionZone;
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

/**
 * Thin `shogi.js`-backed adapter preserving the `ShogiBoard` API
 * for `shogiRules.ts` and legacy callers.
 */
export class ShogiBoard {
  private shogi: Shogi;
  private ply: number;

  constructor() {
    this.shogi = createShogiFromSfen(HIRATE_SFEN);
    this.ply = 1;
  }

  public setupInitialHirate(): void {
    this.shogi = createShogiFromSfen(HIRATE_SFEN);
    this.ply = 1;
  }

  public static fromSfen(sfen: string): ShogiBoard {
    const board = new ShogiBoard();
    board.shogi = createShogiFromSfen(sfen);
    const parts = sfen.trim().split(/\s+/);
    const parsedPly = parts[3] ? Number.parseInt(parts[3], 10) : 1;
    board.ply = Number.isFinite(parsedPly) && parsedPly > 0 ? parsedPly : 1;
    return board;
  }

  public clone(): ShogiBoard {
    return ShogiBoard.fromSfen(this.toSfen());
  }

  public toSfen(): string {
    return this.shogi.toSFENString(this.ply);
  }

  public getTurn(): Color {
    return this.shogi.turn === 1 ? 'w' : 'b';
  }

  public getPly(): number {
    return this.ply;
  }

  public getSquare(file: number, rank: number): BoardPiece | null {
    if (file < 1 || file > 9 || rank < 1 || rank > 9) return null;
    const piece = this.shogi.get(file, rank);
    if (!piece) return null;
    const mapping = KIND_TO_SFEN_CHAR[piece.kind];
    if (!mapping) return null;
    return piece.color === 1 ? mapping.w : mapping.b;
  }

  public setSquare(file: number, rank: number, piece: BoardPiece | null): void {
    if (file < 1 || file > 9 || rank < 1 || rank > 9) return;
    const col = this.shogi.board[file - 1];
    if (col) {
      (col as (Piece | null)[])[rank - 1] = piece ? Piece.fromSFENString(piece) : null;
    }
  }

  public getHand(color: Color): Record<string, number> {
    const counts: Record<string, number> = { R: 0, B: 0, G: 0, S: 0, N: 0, L: 0, P: 0 };
    const hand = this.shogi.hands[color === 'b' ? 0 : 1] ?? [];
    for (const piece of hand) {
      const mapping = KIND_TO_SFEN_CHAR[piece.kind];
      if (!mapping) continue;
      const ch = mapping.b;
      counts[ch] = (counts[ch] ?? 0) + 1;
    }
    return counts;
  }

  public applyMove(move: ShogiMove): void {
    let usi = move.sfenMove;
    if (!usi) {
      if (move.isDrop) {
        const dropChar = PIECE_TYPE_TO_USI_DROP[move.piece] ?? 'P';
        const toRank = String.fromCharCode(96 + move.to.rank);
        usi = `${dropChar}*${move.to.file}${toRank}`;
      } else if (move.from) {
        const fromRank = String.fromCharCode(96 + move.from.rank);
        const toRank = String.fromCharCode(96 + move.to.rank);
        usi = `${move.from.file}${fromRank}${move.to.file}${toRank}${move.promote ? '+' : ''}`;
      }
    }
    if (usi) {
      applyUsiMoveToShogi(this.shogi, usi);
    }
    this.ply += 1;
  }
}
