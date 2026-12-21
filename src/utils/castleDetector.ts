/**
 * SFEN-based Deterministic Shogi Castle Detector (Issue #237).
 * Identifies major Shogi castles from geometric piece coordinates on the board,
 * using 180-degree symmetry so Sente and Gote share the exact same pattern table.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

export type CastleId =
  | 'anaguma_ibisha'
  | 'anaguma_furibisha'
  | 'ginkanmuri'
  | 'takamino'
  | 'mino'
  | 'kin_yagura'
  | 'kata_yagura'
  | 'elmo'
  | 'funa'
  | 'gangi'
  | 'nakazumai'
  | 'hakoiri'
  | 'hidari_mino';

export interface CastleMatch {
  id: CastleId;
  nameKey: string;
  icon: string;
}

type PieceCode = 'K' | 'G' | 'S';

interface CastleSquareReq {
  file: number; // 1..9 from Sente's perspective
  rank: number; // 1..9 from Sente's perspective
  piece: PieceCode;
}

interface CastlePattern {
  id: CastleId;
  nameKey: string;
  icon: string;
  /** All required squares must match (OR among alternative square sets). */
  variants: CastleSquareReq[][];
}

const CASTLE_PATTERNS: CastlePattern[] = [
  {
    id: 'anaguma_ibisha',
    nameKey: 'castles.anaguma_ibisha',
    icon: '🐻',
    variants: [
      [
        { file: 1, rank: 9, piece: 'K' },
        { file: 2, rank: 8, piece: 'S' },
        { file: 3, rank: 9, piece: 'G' },
      ],
      [
        { file: 1, rank: 9, piece: 'K' },
        { file: 2, rank: 8, piece: 'G' },
        { file: 3, rank: 9, piece: 'S' },
      ],
    ],
  },
  {
    id: 'anaguma_furibisha',
    nameKey: 'castles.anaguma_furibisha',
    icon: '🐻',
    variants: [
      [
        { file: 9, rank: 9, piece: 'K' },
        { file: 8, rank: 8, piece: 'S' },
        { file: 7, rank: 9, piece: 'G' },
      ],
      [
        { file: 9, rank: 9, piece: 'K' },
        { file: 8, rank: 8, piece: 'G' },
        { file: 7, rank: 9, piece: 'S' },
      ],
    ],
  },
  {
    id: 'ginkanmuri',
    nameKey: 'castles.ginkanmuri',
    icon: '👑',
    variants: [
      [
        { file: 2, rank: 8, piece: 'K' },
        { file: 2, rank: 7, piece: 'S' },
        { file: 3, rank: 8, piece: 'G' },
      ],
    ],
  },
  {
    id: 'takamino',
    nameKey: 'castles.takamino',
    icon: '🏯',
    variants: [
      [
        { file: 2, rank: 8, piece: 'K' },
        { file: 3, rank: 8, piece: 'S' },
        { file: 3, rank: 7, piece: 'G' },
        { file: 4, rank: 9, piece: 'G' },
      ],
      [
        { file: 2, rank: 8, piece: 'K' },
        { file: 3, rank: 8, piece: 'S' },
        { file: 4, rank: 7, piece: 'G' },
        { file: 4, rank: 9, piece: 'G' },
      ],
    ],
  },
  {
    id: 'mino',
    nameKey: 'castles.mino',
    icon: '🏯',
    variants: [
      [
        { file: 2, rank: 8, piece: 'K' },
        { file: 3, rank: 8, piece: 'S' },
        { file: 4, rank: 9, piece: 'G' },
      ],
    ],
  },
  {
    id: 'kin_yagura',
    nameKey: 'castles.kin_yagura',
    icon: '🏰',
    variants: [
      [
        { file: 8, rank: 8, piece: 'K' },
        { file: 7, rank: 7, piece: 'S' },
        { file: 7, rank: 8, piece: 'G' },
        { file: 6, rank: 7, piece: 'G' },
      ],
    ],
  },
  {
    id: 'kata_yagura',
    nameKey: 'castles.kata_yagura',
    icon: '🏰',
    variants: [
      [
        { file: 8, rank: 8, piece: 'K' },
        { file: 7, rank: 7, piece: 'S' },
        { file: 7, rank: 8, piece: 'G' },
      ],
    ],
  },
  {
    id: 'hidari_mino',
    nameKey: 'castles.hidari_mino',
    icon: '🏯',
    variants: [
      [
        { file: 8, rank: 8, piece: 'K' },
        { file: 7, rank: 8, piece: 'S' },
        { file: 6, rank: 9, piece: 'G' },
      ],
    ],
  },
  {
    id: 'elmo',
    nameKey: 'castles.elmo',
    icon: '🛡️',
    variants: [
      [
        { file: 7, rank: 9, piece: 'K' },
        { file: 7, rank: 8, piece: 'S' },
        { file: 6, rank: 8, piece: 'G' },
      ],
    ],
  },
  {
    id: 'hakoiri',
    nameKey: 'castles.hakoiri',
    icon: '📦',
    variants: [
      [
        { file: 7, rank: 8, piece: 'K' },
        { file: 6, rank: 8, piece: 'G' },
        { file: 6, rank: 9, piece: 'G' },
        { file: 7, rank: 9, piece: 'S' },
      ],
    ],
  },
  {
    id: 'funa',
    nameKey: 'castles.funa',
    icon: '⛵',
    variants: [
      [
        { file: 7, rank: 8, piece: 'K' },
        { file: 6, rank: 9, piece: 'G' },
        { file: 5, rank: 8, piece: 'G' },
        { file: 7, rank: 9, piece: 'S' },
      ],
    ],
  },
  {
    id: 'gangi',
    nameKey: 'castles.gangi',
    icon: '🪜',
    variants: [
      [
        { file: 6, rank: 9, piece: 'K' },
        { file: 6, rank: 7, piece: 'S' },
        { file: 5, rank: 8, piece: 'G' },
        { file: 7, rank: 8, piece: 'G' },
      ],
    ],
  },
  {
    id: 'nakazumai',
    nameKey: 'castles.nakazumai',
    icon: '🏠',
    variants: [
      [
        { file: 5, rank: 8, piece: 'K' },
        { file: 4, rank: 8, piece: 'G' },
        { file: 6, rank: 8, piece: 'G' },
      ],
    ],
  },
];

/**
 * Parses the board section of a SFEN string into a 10x10 lookup
 * indexed by [file][rank] (1..9).
 */
function parseSfenBoard(sfen: string): Array<Array<string | null>> {
  const grid: Array<Array<string | null>> = Array.from({ length: 10 }, () =>
    Array<string | null>(10).fill(null)
  );
  const boardPart = sfen.trim().split(/\s+/)[0] ?? '';
  if (!boardPart) return grid;

  const ranks = boardPart.split('/');
  if (ranks.length !== 9) return grid;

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
      if (file >= 1 && file <= 9) {
        grid[file]![r + 1] = promoted ? `+${ch}` : ch;
      }
      file -= 1;
      promoted = false;
    }
  }

  return grid;
}

function matchSideCastle(
  grid: Array<Array<string | null>>,
  side: 'b' | 'w'
): CastleMatch | null {
  for (const pattern of CASTLE_PATTERNS) {
    const matched = pattern.variants.some((variant) =>
      variant.every((req) => {
        const f = side === 'b' ? req.file : 10 - req.file;
        const r = side === 'b' ? req.rank : 10 - req.rank;
        const expected = side === 'b' ? req.piece : req.piece.toLowerCase();
        return grid[f]?.[r] === expected;
      })
    );
    if (matched) {
      return {
        id: pattern.id,
        nameKey: pattern.nameKey,
        icon: pattern.icon,
      };
    }
  }
  return null;
}

/**
 * Detects Sente and Gote castles from a SFEN string.
 */
export function detectCastlesFromSfen(sfen: string): {
  sente: CastleMatch | null;
  gote: CastleMatch | null;
} {
  if (!sfen) return { sente: null, gote: null };
  const grid = parseSfenBoard(sfen);
  return {
    sente: matchSideCastle(grid, 'b'),
    gote: matchSideCastle(grid, 'w'),
  };
}

/**
 * Scans a sequence of SFENs (ply 0..N) and returns the first ply where
 * Sente / Gote each completed a castle.
 */
export function detectCastleCompletionPlies(sfens: string[]): {
  sente?: { castle: CastleMatch; ply: number };
  gote?: { castle: CastleMatch; ply: number };
} {
  let sente: { castle: CastleMatch; ply: number } | undefined;
  let gote: { castle: CastleMatch; ply: number } | undefined;

  for (let ply = 0; ply < sfens.length; ply++) {
    const sfen = sfens[ply];
    if (!sfen) continue;
    const res = detectCastlesFromSfen(sfen);
    if (!sente && res.sente) {
      sente = { castle: res.sente, ply };
    }
    if (!gote && res.gote) {
      gote = { castle: res.gote, ply };
    }
    if (sente && gote) break;
  }

  return { sente, gote };
}
