/**
 * Transposition (合流) Detection & Merged Statistics for Joseki Tree (Issue #243).
 * Groups tree nodes that reach the same board+turn+hands SFEN via different move orders.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

export interface TranspositionNodeLike {
  id: string;
  ply: number;
  sfen: string;
  gameCount: number;
  senteWins: number;
  goteWins: number;
  draws: number;
}

export interface TranspositionGroup {
  sfenKey: string;
  nodeIds: string[];
  totalGameCount: number;
  totalSenteWins: number;
  totalGoteWins: number;
  totalDraws: number;
  senteWinRatePct: number;
}

/**
 * Strips the move-number counter from a SFEN string, keeping `board turn hands`.
 */
export function normalizePositionSfenKey(sfen: string): string {
  const parts = sfen.trim().split(/\s+/);
  if (parts.length < 3) return sfen.trim();
  return `${parts[0]} ${parts[1]} ${parts[2]}`;
}

/**
 * Builds a map from `node.id` -> `TranspositionGroup` for all positions
 * that appear at 2 or more distinct non-root nodes in the tree.
 */
export function buildTranspositionMap(
  nodes: TranspositionNodeLike[]
): Map<string, TranspositionGroup> {
  const bySfen = new Map<string, TranspositionNodeLike[]>();

  for (const node of nodes) {
    if (node.ply <= 0 || !node.sfen) continue;
    const key = normalizePositionSfenKey(node.sfen);
    const list = bySfen.get(key);
    if (list) {
      list.push(node);
    } else {
      bySfen.set(key, [node]);
    }
  }

  const result = new Map<string, TranspositionGroup>();
  for (const [sfenKey, groupNodes] of bySfen.entries()) {
    if (groupNodes.length < 2) continue;

    let totalGameCount = 0;
    let totalSenteWins = 0;
    let totalGoteWins = 0;
    let totalDraws = 0;
    const nodeIds: string[] = [];

    for (const n of groupNodes) {
      nodeIds.push(n.id);
      totalGameCount += n.gameCount;
      totalSenteWins += n.senteWins;
      totalGoteWins += n.goteWins;
      totalDraws += n.draws;
    }

    const decisive = totalSenteWins + totalGoteWins;
    const senteWinRatePct =
      decisive > 0 ? Math.round((totalSenteWins / decisive) * 100) : 0;

    const group: TranspositionGroup = {
      sfenKey,
      nodeIds,
      totalGameCount,
      totalSenteWins,
      totalGoteWins,
      totalDraws,
      senteWinRatePct,
    };

    for (const id of nodeIds) {
      result.set(id, group);
    }
  }

  return result;
}
