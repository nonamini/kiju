/**
 * Novelty / Unknown Branch Detector for Imported Kifu (Issue #242).
 * Compares each imported game's opening line against an existing OpeningTreeIndex
 * to find the first ply where the game diverges into an unseen move.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import type { KifuRecord } from '../types/kifuRecord';
import { extractOpeningLineFromJkf } from './kifuOpeningLine';
import {
  insertGameIntoIndex,
  OPENING_TREE_MAX_PLY,
  type OpeningTreeGameInput,
  type OpeningTreeIndexNode,
} from './openingTreeIndex';
import { sanitizeJapaneseMoveFunari } from './shogiRules';

export interface NoveltyDetectionResult {
  gameId: string;
  gameTitle: string;
  noveltyPly: number | null;
  noveltyMove: string | null;
  matchedPlies: number;
}

export interface NoveltyGameInput {
  id: string;
  title: string;
  jkfJson: string;
  openingLine?: KifuRecord['openingLine'];
}

function createEmptyRoot(): OpeningTreeIndexNode {
  return {
    ply: 0,
    usi: 'root',
    japaneseMove: '平手初期局面',
    sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1',
    gameIds: [],
    children: [],
  };
}

/**
 * Walks `game`'s opening line against `root` and returns the first ply
 * where no matching child exists in the tree.
 */
export function detectNoveltyAgainstTree(
  root: OpeningTreeIndexNode,
  game: NoveltyGameInput,
  recordsMap?: Map<string, OpeningTreeGameInput>
): NoveltyDetectionResult {
  const line =
    game.openingLine && game.openingLine.length > 0
      ? game.openingLine.slice(0, OPENING_TREE_MAX_PLY)
      : extractOpeningLineFromJkf(game.jkfJson, OPENING_TREE_MAX_PLY);

  if (line.length === 0) {
    return {
      gameId: game.id,
      gameTitle: game.title,
      noveltyPly: null,
      noveltyMove: null,
      matchedPlies: 0,
    };
  }

  let current = root;
  for (let i = 0; i < line.length; i++) {
    const mv = line[i];
    if (!mv) break;
    const ply = i + 1;
    const child = current.children.find((c) => c.usi === mv.usi);
    if (!child) {
      const moveLabel = sanitizeJapaneseMoveFunari(
        mv.japaneseMove,
        mv.usi,
        ply % 2 === 1
      );
      return {
        gameId: game.id,
        gameTitle: game.title,
        noveltyPly: ply,
        noveltyMove: moveLabel || mv.usi,
        matchedPlies: i,
      };
    }
    // Radix leaf: if this node is a 1-game leaf with no expanded children,
    // compare the remaining plies directly against that existing game's line.
    if (child.children.length === 0 && child.gameIds.length === 1 && recordsMap) {
      const leafGame = recordsMap.get(child.gameIds[0] ?? '');
      if (leafGame) {
        const leafLine =
          leafGame.openingLine && leafGame.openingLine.length > 0
            ? leafGame.openingLine.slice(0, OPENING_TREE_MAX_PLY)
            : extractOpeningLineFromJkf(leafGame.jkfJson, OPENING_TREE_MAX_PLY);
        for (let j = i + 1; j < line.length; j++) {
          const impMv = line[j];
          const refMv = leafLine[j];
          if (!impMv) break;
          if (!refMv || refMv.usi !== impMv.usi) {
            const divPly = j + 1;
            const moveLabel = sanitizeJapaneseMoveFunari(
              impMv.japaneseMove,
              impMv.usi,
              divPly % 2 === 1
            );
            return {
              gameId: game.id,
              gameTitle: game.title,
              noveltyPly: divPly,
              noveltyMove: moveLabel || impMv.usi,
              matchedPlies: j,
            };
          }
        }
        return {
          gameId: game.id,
          gameTitle: game.title,
          noveltyPly: null,
          noveltyMove: null,
          matchedPlies: line.length,
        };
      }
    }
    current = child;
  }

  return {
    gameId: game.id,
    gameTitle: game.title,
    noveltyPly: null,
    noveltyMove: null,
    matchedPlies: line.length,
  };
}

/**
 * Builds an in-memory OpeningTreeIndex from `existingRecords` and returns
 * novelty results for all `importedGames` that diverge from the existing tree.
 */
export function detectNoveltiesForImportedGames(
  existingRecords: OpeningTreeGameInput[],
  importedGames: NoveltyGameInput[]
): NoveltyDetectionResult[] {
  if (importedGames.length === 0) return [];

  const root = createEmptyRoot();
  const recordsMap = new Map<string, OpeningTreeGameInput>();
  for (const r of existingRecords) {
    recordsMap.set(r.id, r);
  }
  for (const r of existingRecords) {
    insertGameIntoIndex(root, r, recordsMap, OPENING_TREE_MAX_PLY);
  }

  const results: NoveltyDetectionResult[] = [];
  for (const game of importedGames) {
    const res = detectNoveltyAgainstTree(root, game, recordsMap);
    if (res.noveltyPly !== null) {
      results.push(res);
    }
  }
  return results;
}
