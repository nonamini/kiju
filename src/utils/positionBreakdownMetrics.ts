/**
 * Deterministic 3-Factor Position Breakdown Metrics (Issue #241).
 * Computes Material, King Safety, and Major Piece Activity scores for Sente vs Gote
 * directly from a SFEN string in < 1ms.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

export interface FactorBalance {
  sente: number;
  gote: number;
  diff: number;
  sentePct: number;
}

export interface PositionBreakdownMetrics {
  material: FactorBalance;
  kingSafety: FactorBalance;
  majorActivity: FactorBalance;
}

interface ParsedPiece {
  side: 'b' | 'w';
  kind: string; // e.g. 'P', 'R', '+R', 'K'
}

const MATERIAL_WEIGHTS: Record<string, number> = {
  P: 1,
  L: 3,
  N: 4,
  S: 5,
  G: 6,
  B: 8,
  R: 10,
  '+P': 6,
  '+L': 6,
  '+N': 6,
  '+S': 6,
  '+B': 10,
  '+R': 12,
  K: 0,
};

function toBalance(sente: number, gote: number): FactorBalance {
  const diff = Math.round((sente - gote) * 10) / 10;
  const total = sente + gote;
  const sentePct = total > 0 ? Math.round((sente / total) * 100) : 50;
  return { sente, gote, diff, sentePct };
}

function parseBoardAndHands(sfen: string): {
  grid: Array<Array<ParsedPiece | null>>;
  senteKing: { file: number; rank: number } | null;
  goteKing: { file: number; rank: number } | null;
  hands: { b: Record<string, number>; w: Record<string, number> };
} {
  const grid: Array<Array<ParsedPiece | null>> = Array.from({ length: 10 }, () =>
    Array<ParsedPiece | null>(10).fill(null)
  );
  let senteKing: { file: number; rank: number } | null = null;
  let goteKing: { file: number; rank: number } | null = null;
  const hands = { b: {} as Record<string, number>, w: {} as Record<string, number> };

  const parts = sfen.trim().split(/\s+/);
  const boardPart = parts[0] ?? '';
  const handsPart = parts[2] ?? '-';

  const ranks = boardPart.split('/');
  if (ranks.length === 9) {
    for (let r = 0; r < 9; r++) {
      const rankStr = ranks[r] ?? '';
      let file = 9;
      let promoted = false;
      for (let i = 0; i < rankStr.length; i++) {
        const ch = rankStr[i] ?? '';
        if (ch === '+') {
          promoted = true;
          continue;
        }
        if (ch >= '1' && ch <= '9') {
          file -= Number(ch);
          promoted = false;
          continue;
        }
        const side: 'b' | 'w' = ch === ch.toUpperCase() ? 'b' : 'w';
        const base = ch.toUpperCase();
        const kind = promoted ? `+${base}` : base;
        if (file >= 1 && file <= 9) {
          grid[file]![r + 1] = { side, kind };
          if (base === 'K') {
            if (side === 'b') senteKing = { file, rank: r + 1 };
            else goteKing = { file, rank: r + 1 };
          }
        }
        file -= 1;
        promoted = false;
      }
    }
  }

  if (handsPart !== '-') {
    let countStr = '';
    for (let i = 0; i < handsPart.length; i++) {
      const ch = handsPart[i] ?? '';
      if (ch >= '0' && ch <= '9') {
        countStr += ch;
        continue;
      }
      const n = countStr ? Number(countStr) : 1;
      countStr = '';
      const side: 'b' | 'w' = ch === ch.toUpperCase() ? 'b' : 'w';
      const base = ch.toUpperCase();
      hands[side][base] = (hands[side][base] ?? 0) + n;
    }
  }

  return { grid, senteKing, goteKing, hands };
}

function scoreKingSafety(
  grid: Array<Array<ParsedPiece | null>>,
  king: { file: number; rank: number } | null,
  side: 'b' | 'w'
): number {
  if (!king) return 0;
  let score = 0;

  for (let df = -2; df <= 2; df++) {
    for (let dr = -2; dr <= 2; dr++) {
      if (df === 0 && dr === 0) continue;
      const f = king.file + df;
      const r = king.rank + dr;
      if (f < 1 || f > 9 || r < 1 || r > 9) continue;
      const piece = grid[f]?.[r];
      if (!piece || piece.side !== side) continue;
      const dist = Math.max(Math.abs(df), Math.abs(dr));
      const isGoldSilver =
        piece.kind === 'G' ||
        piece.kind === 'S' ||
        piece.kind === '+P' ||
        piece.kind === '+L' ||
        piece.kind === '+N' ||
        piece.kind === '+S';
      if (dist === 1) {
        score += isGoldSilver ? 3 : 1;
      } else if (dist === 2 && isGoldSilver) {
        score += 1;
      }
    }
  }

  // Back-rank shelter bonus
  if ((side === 'b' && king.rank >= 8) || (side === 'w' && king.rank <= 2)) {
    score += 2;
  }

  return score;
}

const ORTHO_DIRS: Array<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const DIAG_DIRS: Array<[number, number]> = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

function countRayMobility(
  grid: Array<Array<ParsedPiece | null>>,
  file: number,
  rank: number,
  side: 'b' | 'w',
  dirs: Array<[number, number]>
): number {
  let moves = 0;
  for (const [df, dr] of dirs) {
    let f = file + df;
    let r = rank + dr;
    while (f >= 1 && f <= 9 && r >= 1 && r <= 9) {
      const target = grid[f]?.[r];
      if (!target) {
        moves += 1;
      } else {
        if (target.side !== side) moves += 1;
        break;
      }
      f += df;
      r += dr;
    }
  }
  return moves;
}

/**
 * Computes Material, King Safety, and Major Piece Activity balances from SFEN.
 */
export function computePositionBreakdown(sfen: string): PositionBreakdownMetrics {
  const { grid, senteKing, goteKing, hands } = parseBoardAndHands(sfen);

  let matB = 0;
  let matW = 0;
  let actB = 0;
  let actW = 0;

  for (let f = 1; f <= 9; f++) {
    for (let r = 1; r <= 9; r++) {
      const p = grid[f]?.[r];
      if (!p) continue;
      const w = MATERIAL_WEIGHTS[p.kind] ?? 0;
      if (p.side === 'b') matB += w;
      else matW += w;

      if (p.kind === 'R' || p.kind === '+R' || p.kind === 'B' || p.kind === '+B') {
        const isRook = p.kind === 'R' || p.kind === '+R';
        const isPromoted = p.kind.startsWith('+');
        const dirs = isRook ? ORTHO_DIRS : DIAG_DIRS;
        let mobility = countRayMobility(grid, f, r, p.side, dirs);
        if (isPromoted) mobility += 3;
        const inEnemyCamp =
          (p.side === 'b' && r <= 3) || (p.side === 'w' && r >= 7);
        if (inEnemyCamp) mobility += 4;
        if (p.side === 'b') actB += mobility;
        else actW += mobility;
      }
    }
  }

  for (const [k, cnt] of Object.entries(hands.b)) {
    matB += (MATERIAL_WEIGHTS[k] ?? 0) * cnt;
    if (k === 'R') actB += 6 * cnt;
    if (k === 'B') actB += 5 * cnt;
  }
  for (const [k, cnt] of Object.entries(hands.w)) {
    matW += (MATERIAL_WEIGHTS[k] ?? 0) * cnt;
    if (k === 'R') actW += 6 * cnt;
    if (k === 'B') actW += 5 * cnt;
  }

  const safeB = scoreKingSafety(grid, senteKing, 'b');
  const safeW = scoreKingSafety(grid, goteKing, 'w');

  return {
    material: toBalance(matB, matW),
    kingSafety: toBalance(safeB, safeW),
    majorActivity: toBalance(actB, actW),
  };
}
