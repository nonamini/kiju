/**
 * Pro Player Style Similarity Matcher & Model Game Recommender (Issue #118).
 * Compares the user's opening/midgame move transitions (from self-play and
 * repertoire tree records) against pro player records to find the closest
 * matching pro players and recommend model games.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import type { KifuOpeningMove, KifuRecord } from '../types/kifuRecord';
import type { ShogiPlayerProfile } from '../types/player';

export interface ProModelGameRecommendation {
  recordId: string;
  title: string;
  openingName: string;
  matchRatePct: number;
  matchedPlies: number;
  totalComparedPlies: number;
  matchedUserGame?: {
    recordId: string;
    title: string;
    matchedPlies: number;
  };
}

export interface ProStyleMatchResult {
  playerId: string;
  playerName: string;
  playerTitle?: string;
  matchRatePct: number;
  comparedGamesCount: number;
  sharedOpenings: string[];
  recommendedGames: ProModelGameRecommendation[];
}

export interface ProStyleDiagnosisSummary {
  userGamesCount: number;
  proPlayersEvaluated: number;
  matches: ProStyleMatchResult[];
}

function extractTransitions(line: KifuOpeningMove[]): string[] {
  const transitions: string[] = [];
  for (let i = 0; i < line.length; i++) {
    const move = line[i];
    if (!move) continue;
    const prevMove = i > 0 ? line[i - 1] : undefined;
    const prevSfen = prevMove ? prevMove.sfen : 'startpos';
    transitions.push(`${prevSfen}|${move.usi}`);
  }
  return transitions;
}

export function buildProStyleDiagnosis(
  records: KifuRecord[],
  players: ShogiPlayerProfile[],
  maxMatches = 3
): ProStyleDiagnosisSummary {
  const userRecordMap = new Map<string, KifuRecord>();
  const transitionToUserIds = new Map<string, Set<string>>();
  const userOpeningNames = new Set<string>();
  let userGamesCount = 0;

  for (const rec of records) {
    if (rec.deletedAt) continue;
    if (
      rec.gameKind !== 'self' &&
      !(rec.isIncludedInTree && rec.gameKind !== 'pro' && rec.gameKind !== 'ladies')
    ) {
      continue;
    }
    if (!rec.openingLine || rec.openingLine.length < 2) continue;

    userGamesCount += 1;
    userRecordMap.set(rec.id, rec);
    if (rec.openingName) {
      userOpeningNames.add(rec.openingName);
    }
    for (const key of extractTransitions(rec.openingLine)) {
      let set = transitionToUserIds.get(key);
      if (!set) {
        set = new Set<string>();
        transitionToUserIds.set(key, set);
      }
      set.add(rec.id);
    }
  }

  if (userGamesCount === 0 || transitionToUserIds.size === 0) {
    return {
      userGamesCount: 0,
      proPlayersEvaluated: 0,
      matches: [],
    };
  }

  const proPlayers = players.filter(
    (p) =>
      !p.deletedAt &&
      (p.category === 'pro' || p.category === 'ladies') &&
      !p.isOwner
  );

  const matches: ProStyleMatchResult[] = [];
  let proPlayersEvaluated = 0;

  for (const player of proPlayers) {
    const proGames = records.filter(
      (r) =>
        !r.deletedAt &&
        !userRecordMap.has(r.id) &&
        (r.sentePlayerId === player.id || r.gotePlayerId === player.id) &&
        r.openingLine &&
        r.openingLine.length >= 2
    );
    if (proGames.length === 0) continue;

    proPlayersEvaluated += 1;
    const scoredGames: ProModelGameRecommendation[] = [];
    const sharedOpeningsSet = new Set<string>();

    for (const game of proGames) {
      const line = game.openingLine ?? [];
      const transitions = extractTransitions(line);
      let matchedPlies = 0;
      const userOverlapCounts = new Map<string, number>();
      for (const key of transitions) {
        const userIds = transitionToUserIds.get(key);
        if (userIds && userIds.size > 0) {
          matchedPlies += 1;
          for (const uid of userIds) {
            userOverlapCounts.set(uid, (userOverlapCounts.get(uid) ?? 0) + 1);
          }
        }
      }
      if (matchedPlies === 0) continue;

      let bestUserId: string | undefined;
      let bestUserPlies = 0;
      for (const [uid, count] of userOverlapCounts.entries()) {
        if (count > bestUserPlies) {
          bestUserPlies = count;
          bestUserId = uid;
        }
      }
      const bestUserRec = bestUserId ? userRecordMap.get(bestUserId) : undefined;

      const matchRatePct = Math.round((matchedPlies / transitions.length) * 100);
      if (game.openingName && userOpeningNames.has(game.openingName)) {
        sharedOpeningsSet.add(game.openingName);
      }
      scoredGames.push({
        recordId: game.id,
        title: game.title,
        openingName: game.openingName,
        matchRatePct,
        matchedPlies,
        totalComparedPlies: transitions.length,
        ...(bestUserRec
          ? {
              matchedUserGame: {
                recordId: bestUserRec.id,
                title: bestUserRec.title,
                matchedPlies: bestUserPlies,
              },
            }
          : {}),
      });
    }

    if (scoredGames.length === 0) continue;

    scoredGames.sort(
      (a, b) =>
        b.matchRatePct - a.matchRatePct || b.matchedPlies - a.matchedPlies
    );

    const topForAvg = scoredGames.slice(0, 3);
    const avgMatchRatePct = Math.round(
      topForAvg.reduce((sum, g) => sum + g.matchRatePct, 0) / topForAvg.length
    );

    if (avgMatchRatePct <= 0) continue;

    matches.push({
      playerId: player.id,
      playerName: player.name,
      playerTitle: player.title,
      matchRatePct: avgMatchRatePct,
      comparedGamesCount: proGames.length,
      sharedOpenings: Array.from(sharedOpeningsSet).slice(0, 3),
      recommendedGames: scoredGames.slice(0, 2),
    });
  }

  matches.sort(
    (a, b) =>
      b.matchRatePct - a.matchRatePct ||
      b.comparedGamesCount - a.comparedGamesCount
  );

  return {
    userGamesCount,
    proPlayersEvaluated,
    matches: matches.slice(0, maxMatches),
  };
}
