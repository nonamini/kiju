/**
 * Converts joseki-tree TacticsNote items and OpeningTreeIndex into
 * YaneuraOu `#YANEURAOU-DB2016 1.00` text format for DennoKiju-Type0.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict without any (Rule 2).
 */

import { Formats } from 'json-kifu-format';
import { Shogi } from 'shogi.js';
import type { KifuGameKind, KifuRecord } from '../types/kifuRecord';
import type { PieceType } from '../types/shogi';
import { TacticsNoteItem } from '../types/tacticsNote';
import { extractOpeningLineFromJkf } from './kifuOpeningLine';
import { OpeningTreeIndex, OpeningTreeIndexNode } from './openingTreeIndex';
import { createJkfPlayerFromTactic } from './tacticsJkfConverter';
import {
  normalizeSfenKey,
  serializeYaneuraBookDb,
  YaneuraBookEntry,
} from './yaneuraBookDb';

const HIRATE_SFEN =
  'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';

const PIECE_TO_USI: Record<string, string> = {
  FU: 'P',
  KY: 'L',
  KE: 'N',
  GI: 'S',
  KI: 'G',
  KA: 'B',
  HI: 'R',
};

function moveFormatToUsi(mv: Formats.MoveFormat): string | null {
  if (!mv.move) return null;
  const toFile = mv.move.to.x;
  const toRank = String.fromCharCode('a'.charCodeAt(0) + (mv.move.to.y - 1));
  if (mv.move.from) {
    const fromFile = mv.move.from.x;
    const fromRank = String.fromCharCode('a'.charCodeAt(0) + (mv.move.from.y - 1));
    return `${fromFile}${fromRank}${toFile}${toRank}${mv.move.promote ? '+' : ''}`;
  }
  const p = PIECE_TO_USI[mv.move.piece];
  if (!p) return null;
  return `${p}*${toFile}${toRank}`;
}

function addBookEntry(
  book: Map<string, YaneuraBookEntry[]>,
  sfen: string,
  bestMove: string,
  count: number
): void {
  const key = normalizeSfenKey(sfen);
  const existing = book.get(key) ?? [];
  const found = existing.find((e) => e.bestMove === bestMove);
  if (found) {
    found.count += count;
  } else {
    existing.push({
      bestMove,
      nextMove: 'none',
      score: 0,
      depth: 1,
      count: Math.max(1, count),
    });
  }
  book.set(key, existing);
}

function walkJkfMoves(
  baseSfen: string,
  moves: Formats.MoveFormat[],
  book: Map<string, YaneuraBookEntry[]>
): void {
  const sim = new Shogi();
  sim.initializeFromSFENString(baseSfen);

  for (let i = 0; i < moves.length; i++) {
    const entry = moves[i];
    if (!entry) break;
    if (entry.forks && entry.forks.length > 0) {
      const forkBaseSfen = sim.toSFENString();
      for (const forkMoves of entry.forks) {
        walkJkfMoves(forkBaseSfen, forkMoves, book);
      }
    }
    if (!entry.move) continue;
    const usi = moveFormatToUsi(entry);
    if (!usi) break;
    const curSfen = sim.toSFENString();
    addBookEntry(book, curSfen, usi, 100);
    try {
      if (entry.move.from) {
        sim.move(
          entry.move.from.x,
          entry.move.from.y,
          entry.move.to.x,
          entry.move.to.y,
          Boolean(entry.move.promote)
        );
      } else {
        sim.drop(entry.move.to.x, entry.move.to.y, entry.move.piece as PieceType);
      }
    } catch {
      break;
    }
  }
}

/**
 * Extracts position-to-move pairs from TacticsNote items (mainlines and branches)
 * and serializes them into `#YANEURAOU-DB2016 1.00` text.
 */
export function buildKijuBookFromTacticsNotes(
  items: ReadonlyArray<TacticsNoteItem>
): string {
  const book = new Map<string, YaneuraBookEntry[]>();
  for (const item of items) {
    const player = createJkfPlayerFromTactic(item);
    const baseSfen = item.sfen || HIRATE_SFEN;
    walkJkfMoves(baseSfen, player.kifu.moves, book);
  }
  return serializeYaneuraBookDb(book);
}

/**
 * Walks an OpeningTreeIndex and serializes its branches into `#YANEURAOU-DB2016 1.00` text.
 * When `preferWeakOrUnexplored` is true, less-explored branches receive higher selection weights.
 */
export function buildKijuBookFromOpeningTree(
  index: OpeningTreeIndex,
  options: { preferWeakOrUnexplored?: boolean } = {}
): string {
  const book = new Map<string, YaneuraBookEntry[]>();
  const preferWeak = Boolean(options.preferWeakOrUnexplored);

  const visit = (node: OpeningTreeIndexNode) => {
    if (node.children.length === 0) return;
    let maxSibCount = 1;
    if (preferWeak) {
      for (const child of node.children) {
        if (child.gameIds.length > maxSibCount) {
          maxSibCount = child.gameIds.length;
        }
      }
    }
    for (const child of node.children) {
      const weight = preferWeak
        ? Math.max(1, maxSibCount + 1 - child.gameIds.length)
        : Math.max(1, child.gameIds.length);
      addBookEntry(book, node.sfen, child.usi, weight);
      visit(child);
    }
  };

  visit(index.root);
  return serializeYaneuraBookDb(book);
}

export interface KifuRecordsBookOptions {
  gameKinds?: ReadonlyArray<KifuGameKind>;
  playerFilterId?: string;
  playerFilterName?: string;
  preferWeakSelfBranches?: boolean;
  maxPly?: number;
}

export interface KifuRecordsBookResult {
  bookText: string;
  positionCount: number;
  gameCount: number;
}

/**
 * Builds a weighted `#YANEURAOU-DB2016 1.00` opening book directly from KifuRecord
 * opening lines (supporting category trends, player-specific books, and
 * unmastered/low-win-rate branch prioritization).
 */
export function buildKijuBookFromKifuRecords(
  records: ReadonlyArray<KifuRecord>,
  options: KifuRecordsBookOptions = {}
): KifuRecordsBookResult {
  const maxPly = options.maxPly ?? 30;
  const preferWeak = Boolean(options.preferWeakSelfBranches);
  const kindSet = options.gameKinds ? new Set(options.gameKinds) : null;

  const branchStats = new Map<
    string,
    Map<string, { totalGames: number; selfLosses: number }>
  >();
  const book = new Map<string, YaneuraBookEntry[]>();
  let gameCount = 0;

  for (const rec of records) {
    if (rec.deletedAt) continue;
    if (kindSet && (!rec.gameKind || !kindSet.has(rec.gameKind))) continue;
    if (preferWeak && rec.isIncludedInTree === false) continue;

    let isPlayerSente = false;
    let isPlayerGote = false;
    if (options.playerFilterId || options.playerFilterName) {
      isPlayerSente =
        (Boolean(options.playerFilterId) && rec.sentePlayerId === options.playerFilterId) ||
        (Boolean(options.playerFilterName) && rec.senteName === options.playerFilterName);
      isPlayerGote =
        (Boolean(options.playerFilterId) && rec.gotePlayerId === options.playerFilterId) ||
        (Boolean(options.playerFilterName) && rec.goteName === options.playerFilterName);
      if (!isPlayerSente && !isPlayerGote) continue;
    }

    if (rec.jkfJson && rec.jkfJson.includes('"preset":"OTHER"')) {
      continue;
    }

    const line =
      rec.openingLine && rec.openingLine.length > 0
        ? rec.openingLine.slice(0, maxPly)
        : extractOpeningLineFromJkf(rec.jkfJson, maxPly);
    if (line.length === 0) continue;

    gameCount += 1;
    const isSelfLoss =
      rec.gameKind === 'self' &&
      ((rec.sentePlayerId === 'user_me' && rec.winner === 'gote') ||
        (rec.gotePlayerId === 'user_me' && rec.winner === 'sente'));

    for (let i = 0; i < line.length; i++) {
      const step = line[i];
      if (!step?.usi) break;
      const sfenBefore = i === 0 ? HIRATE_SFEN : line[i - 1]?.sfen;
      if (!sfenBefore) break;
      const normKey = normalizeSfenKey(sfenBefore);

      if (preferWeak) {
        let childMap = branchStats.get(normKey);
        if (!childMap) {
          childMap = new Map();
          branchStats.set(normKey, childMap);
        }
        const cur = childMap.get(step.usi) ?? { totalGames: 0, selfLosses: 0 };
        cur.totalGames += 1;
        if (isSelfLoss) cur.selfLosses += 1;
        childMap.set(step.usi, cur);
      } else {
        const isTargetSide =
          (i % 2 === 0 && isPlayerSente) || (i % 2 === 1 && isPlayerGote);
        const weight =
          options.playerFilterId || options.playerFilterName
            ? isTargetSide
              ? 30
              : 10
            : 10;
        addBookEntry(book, sfenBefore, step.usi, weight);
      }
    }
  }

  if (preferWeak) {
    for (const [normKey, childMap] of branchStats.entries()) {
      let maxSibGames = 1;
      for (const st of childMap.values()) {
        if (st.totalGames > maxSibGames) maxSibGames = st.totalGames;
      }
      for (const [usi, st] of childMap.entries()) {
        const weight = Math.max(
          1,
          (maxSibGames + 1 - st.totalGames) * 15 + st.selfLosses * 50
        );
        addBookEntry(book, normKey, usi, weight);
      }
    }
  }

  return {
    bookText: serializeYaneuraBookDb(book),
    positionCount: book.size,
    gameCount,
  };
}
