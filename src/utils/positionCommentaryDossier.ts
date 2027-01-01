/**
 * Structured Position Fact Dossier Builder (Issue #362).
 * Organizes verified Shogi board facts, Multi-PV candidates, DennoKiju breakdown,
 * and null-move opponent threats into a strictly typed JSON dossier for
 * grounded 3-perspective AI commentary generation.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { Shogi } from 'shogi.js';
import type { KijuEvalBreakdown, MoveEvaluation, MultiPvCandidate } from '../types/shogi';
import { detectEndgameAlerts, type EndgameAlert } from './endgameAlerts';
import { cpToWinRate } from './gameEvaluationEngine';
import { computeMaterialAndImpasse } from './materialBalance';
import { buildFlippedTurnSfen, formatThreatPvMoves } from './opponentThreat';
import { hasAnyLegalMoves } from './shogiEndgameJudger';
import { formatUsiToJapanese } from './usiFormatter';

export interface DossierCandidateMove {
  rank: number;
  usi: string;
  moveJp: string;
  pvJp: string[];
  scoreCp: number;
  isMate?: boolean;
  matePly?: number;
}

export interface DossierOpponentThreat {
  skippedInCheck: boolean;
  threatMoveJp?: string;
  threatPvJp?: string[];
  alerts: EndgameAlert[];
}

export interface DossierKeyMoment {
  ply: number;
  side: 'sente' | 'gote';
  kind: 'blunder' | 'mistake' | 'good_swing';
  deltaCp: number;
  beforeCp: number;
  afterCp: number;
  summaryJp: string;
}

export interface PositionFactDossier {
  sfen: string;
  sideToMove: 'b' | 'w';
  ply: number;
  inCheck: boolean;
  isGameOver: boolean;
  winner?: 'sente' | 'gote';
  materialDiff: number;
  materialSummary: string;
  scoreCp: number;
  winRateSentePct: number;
  ciLo?: number;
  ciHi?: number;
  difficulty?: number;
  breakdown?: KijuEvalBreakdown;
  topCandidates: DossierCandidateMove[];
  opponentThreat: DossierOpponentThreat;
  keyMoments: DossierKeyMoment[];
  focalFacts: string[];
}

export interface BuildPositionDossierInput {
  sfen: string;
  ply: number;
  evaluation?: MoveEvaluation | null;
  candidates?: MultiPvCandidate[];
  nullMoveEval?: MoveEvaluation | null;
  evalHistory?: Map<number, MoveEvaluation>;
}

function formatMoveSequenceJp(
  shogiBase: Shogi,
  pv: ReadonlyArray<string> | undefined
): string[] {
  if (!pv || pv.length === 0) return [];
  const sim = new Shogi();
  try {
    sim.initializeFromSFENString(shogiBase.toSFENString());
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const usi of pv.slice(0, 6)) {
    const turn: 0 | 1 = sim.turn === 1 ? 1 : 0;
    const jp = formatUsiToJapanese(usi, turn, sim);
    if (!jp) break;
    out.push(jp);
    // Advance simulation best-effort via formatThreatPvMoves-compatible USI
    try {
      const m = usi.match(/^([1-9])([a-i])([1-9])([a-i])(\+)?$/);
      if (!m) break;
      const fx = Number(m[1]);
      const fy = m[2]!.charCodeAt(0) - 96;
      const tx = Number(m[3]);
      const ty = m[4]!.charCodeAt(0) - 96;
      sim.move(fx, fy, tx, ty, Boolean(m[5]));
    } catch {
      break;
    }
  }
  return out;
}

/**
 * Builds a verified `PositionFactDossier` from an SFEN and engine evaluations.
 */
export function buildPositionFactDossier(
  input: BuildPositionDossierInput
): PositionFactDossier {
  const shogi = new Shogi();
  shogi.initializeFromSFENString(input.sfen);

  const turnColor: 0 | 1 = shogi.turn === 1 ? 1 : 0;
  const sideToMove: 'b' | 'w' = turnColor === 1 ? 'w' : 'b';
  const inCheck = shogi.isCheck(turnColor);
  const hasLegal = hasAnyLegalMoves(
    shogi as unknown as Parameters<typeof hasAnyLegalMoves>[0]
  );
  const isGameOver =
    !hasLegal ||
    Boolean(input.evaluation?.isMate && input.evaluation?.matePly === 0);
  const winner: 'sente' | 'gote' | undefined = isGameOver
    ? sideToMove === 'b'
      ? 'gote'
      : 'sente'
    : undefined;

  const PIECE_JP: Record<string, string> = {
    HI: '飛',
    KA: '角',
    KI: '金',
    GI: '銀',
    KE: '桂',
    KY: '香',
    FU: '歩',
  };
  const mat = computeMaterialAndImpasse(shogi);
  const sentePlus = mat.pieceDiffs
    .filter((d) => d.diff > 0)
    .map((d) => `${PIECE_JP[d.baseKind] ?? d.baseKind}${d.diff > 1 ? `${d.diff}枚` : ''}`);
  const gotePlus = mat.pieceDiffs
    .filter((d) => d.diff < 0)
    .map((d) => `${PIECE_JP[d.baseKind] ?? d.baseKind}${Math.abs(d.diff) > 1 ? `${Math.abs(d.diff)}枚` : ''}`);
  const matParts: string[] = [];
  if (sentePlus.length > 0) matParts.push(`▲先手 ${sentePlus.join('・')}得`);
  if (gotePlus.length > 0) matParts.push(`△後手 ${gotePlus.join('・')}得`);
  const materialSummary = matParts.length > 0 ? matParts.join(' / ') : '駒の損得なし';

  const scoreCp = input.evaluation?.scoreCp ?? 0;
  const winRateSentePct = Math.round(cpToWinRate(scoreCp));
  const breakdown = input.evaluation?.breakdown;

  const rawCandidates =
    input.evaluation?.candidates && input.evaluation.candidates.length > 0
      ? input.evaluation.candidates
      : input.candidates ?? [];

  const topCandidates: DossierCandidateMove[] = [...rawCandidates]
    .sort((a, b) => a.multipv - b.multipv)
    .slice(0, 3)
    .map((c, idx) => {
      const pvSource = c.pv && c.pv.length > 0 ? c.pv : [c.usi];
      return {
        rank: idx + 1,
        usi: c.usi,
        moveJp: formatUsiToJapanese(c.usi, turnColor, shogi) || c.usi,
        pvJp: formatMoveSequenceJp(shogi, pvSource),
        scoreCp: c.scoreCp,
        ...(c.isMate !== undefined ? { isMate: c.isMate } : {}),
        ...(c.matePly !== undefined ? { matePly: c.matePly } : {}),
      };
    });

  const flippedSfen = inCheck ? null : buildFlippedTurnSfen(shogi, input.sfen);
  const alerts = detectEndgameAlerts({
    turnColor,
    curEval: input.evaluation,
    nullMoveEval: flippedSfen ? input.nullMoveEval : null,
  });

  let threatMoveJp: string | undefined;
  let threatPvJp: string[] | undefined;
  if (flippedSfen && input.nullMoveEval?.bestMove) {
    const oppColor: 0 | 1 = turnColor === 0 ? 1 : 0;
    threatMoveJp = formatUsiToJapanese(
      input.nullMoveEval.bestMove,
      oppColor,
      shogi
    );
    const pv =
      input.nullMoveEval.pv && input.nullMoveEval.pv.length > 0
        ? input.nullMoveEval.pv
        : [input.nullMoveEval.bestMove];
    threatPvJp = formatThreatPvMoves(pv, flippedSfen, 4);
  }

  const ALERT_JP: Record<string, string> = {
    enemy_mate: '相手玉に詰みあり',
    own_hisshi: '自玉に必至（受けなし）',
    own_tsumero: '自玉に詰めろ',
    enemy_decisive: '決定的優勢',
  };

  const focalFacts: string[] = [];
  if (isGameOver) {
    focalFacts.push(
      winner === 'sente' ? '終局局面（▲先手勝ち・詰み）' : '終局局面（△後手勝ち・詰み）'
    );
  }
  focalFacts.push(`駒割: ${materialSummary}`);
  if (topCandidates.length >= 2) {
    const spread = Math.abs(
      topCandidates[0]!.scoreCp - topCandidates[1]!.scoreCp
    );
    if (spread >= 150) {
      focalFacts.push(`最善手と次善手の差が大きい急所局面（${spread}点差）`);
    }
  }
  if (breakdown) {
    focalFacts.push(
      `玉の堅さ=${breakdown.kingSafety} / 攻め=${breakdown.attack} / 駒の働き=${breakdown.mobility}`
    );
  }
  for (const a of alerts) {
    focalFacts.push(ALERT_JP[a.kind] ?? a.kind);
  }

  const keyMoments: DossierKeyMoment[] = [];
  if (input.evalHistory && input.ply >= 1) {
    const rawMoments: DossierKeyMoment[] = [];
    for (let p = 1; p <= input.ply; p++) {
      const prev = input.evalHistory.get(p - 1);
      const cur = input.evalHistory.get(p);
      if (!prev || !cur) continue;
      const side: 'sente' | 'gote' = p % 2 === 1 ? 'sente' : 'gote';
      const sign = side === 'sente' ? 1 : -1;
      const beforeSide = prev.scoreCp * sign;
      const afterSide = cur.scoreCp * sign;
      const deltaSide = afterSide - beforeSide;
      if (deltaSide <= -400) {
        rawMoments.push({
          ply: p,
          side,
          kind: 'blunder',
          deltaCp: deltaSide,
          beforeCp: prev.scoreCp,
          afterCp: cur.scoreCp,
          summaryJp: `${p}手目（${side === 'sente' ? '▲先手' : '△後手'}）: 評価値が ${prev.scoreCp} → ${cur.scoreCp} へ急落（痛恨の悪手）`,
        });
      } else if (deltaSide <= -150) {
        rawMoments.push({
          ply: p,
          side,
          kind: 'mistake',
          deltaCp: deltaSide,
          beforeCp: prev.scoreCp,
          afterCp: cur.scoreCp,
          summaryJp: `${p}手目（${side === 'sente' ? '▲先手' : '△後手'}）: 評価値が ${prev.scoreCp} → ${cur.scoreCp} へ低下（疑問手・緩手）`,
        });
      } else if (deltaSide >= 250) {
        rawMoments.push({
          ply: p,
          side,
          kind: 'good_swing',
          deltaCp: deltaSide,
          beforeCp: prev.scoreCp,
          afterCp: cur.scoreCp,
          summaryJp: `${p}手目（${side === 'sente' ? '▲先手' : '△後手'}）: 評価値が ${prev.scoreCp} → ${cur.scoreCp} へ好転（好手）`,
        });
      }
    }
    rawMoments.sort((a, b) => Math.abs(b.deltaCp) - Math.abs(a.deltaCp));
    keyMoments.push(...rawMoments.slice(0, 5).sort((a, b) => a.ply - b.ply));
  }

  return {
    sfen: input.sfen,
    sideToMove,
    ply: input.ply,
    inCheck,
    isGameOver,
    ...(winner ? { winner } : {}),
    materialDiff: mat.diff,
    materialSummary,
    scoreCp,
    winRateSentePct,
    ...(breakdown?.ciLo !== undefined ? { ciLo: breakdown.ciLo } : {}),
    ...(breakdown?.ciHi !== undefined ? { ciHi: breakdown.ciHi } : {}),
    ...(breakdown?.difficulty !== undefined
      ? { difficulty: breakdown.difficulty }
      : {}),
    ...(breakdown ? { breakdown } : {}),
    topCandidates,
    opponentThreat: {
      skippedInCheck: inCheck,
      ...(threatMoveJp ? { threatMoveJp } : {}),
      ...(threatPvJp && threatPvJp.length > 0 ? { threatPvJp } : {}),
      alerts,
    },
    keyMoments,
    focalFacts,
  };
}
