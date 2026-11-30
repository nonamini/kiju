/**
 * Five-Minute Post-Game Review Utilities (Issue #31).
 * Extracts Top-3 critical turning points from game evaluations and builds
 * Tactics Notebook entries and SRS Quiz cards from user reflections.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import type { Color, MoveEvaluation } from '../types/shogi';
import type { TacticalQuizCard, TacticalQuizType } from '../types/quiz';
import type { TacticsNoteItem } from '../types/tacticsNote';
import { cpToWinRate } from './gameEvaluationEngine';

export type ReviewPerspective = 'all' | 'sente' | 'gote';
export type TurningPointSeverity = 'blunder' | 'mistake' | 'missed_chance';

export interface TurningPointItem {
  id: string;
  /** 1-based ply of the actual played move that triggered the swing */
  ply: number;
  /** 0-based ply right before the move (the position to think from) */
  beforePly: number;
  /** Mover color: 0 = Sente, 1 = Gote */
  moverColor: 0 | 1;
  /** Display label of the played move (e.g. from JKFPlayer.getReadableKifu) */
  moveText: string;
  severity: TurningPointSeverity;
  /** Evaluation before move from Sente POV (cp) */
  evalBeforeSente: number;
  /** Evaluation after move from Sente POV (cp) */
  evalAfterSente: number;
  /** Centipawn change from mover POV (negative = loss) */
  deltaCp: number;
  /** Expected win rate before move from mover POV (0..100) */
  winRateBefore: number;
  /** Expected win rate after move from mover POV (0..100) */
  winRateAfter: number;
  /** Win-rate change from mover POV (negative = drop in percentage points) */
  winRateDiff: number;
  /** AI recommended best move USI from the beforePly evaluation */
  aiBestMoveUsi?: string;
  /** AI recommended best move KIF string if available */
  aiBestMoveKif?: string;
  /** AI principal variation (USI list) starting from beforePly */
  aiPvUsi: string[];
}

export interface ExtractTurningPointsParams {
  evalHistory: Map<number, MoveEvaluation>;
  totalPlies: number;
  perspective?: ReviewPerspective;
  getMoveText?: (ply: number) => string;
  limit?: number;
}

const MIN_CP_LOSS_TRIGGER = 80;
const MIN_WR_LOSS_TRIGGER = 4;

/**
 * Extracts up to `limit` (default 3) critical turning points ordered by
 * win-rate swing impact, then centipawn swing magnitude.
 */
export function extractTopTurningPoints({
  evalHistory,
  totalPlies,
  perspective = 'all',
  getMoveText,
  limit = 3,
}: ExtractTurningPointsParams): TurningPointItem[] {
  if (totalPlies <= 0 || evalHistory.size === 0 || limit <= 0) {
    return [];
  }

  const maxEvalPly = Math.max(0, ...Array.from(evalHistory.keys()));
  const maxPly = Math.min(totalPlies, maxEvalPly);
  const candidates: TurningPointItem[] = [];

  for (let p = 1; p <= maxPly; p++) {
    const currEval = evalHistory.get(p);
    if (!currEval) continue;

    // Require previous evaluation for p > 1 to avoid synthetic swings across unanalyzed gaps
    if (p > 1 && !evalHistory.has(p - 1)) continue;
    const prevEval = evalHistory.get(p - 1);

    const moverColor: 0 | 1 = p % 2 === 1 ? 0 : 1;
    if (perspective === 'sente' && moverColor !== 0) continue;
    if (perspective === 'gote' && moverColor !== 1) continue;

    const evalBeforeSente = prevEval?.scoreCp ?? 0;
    const evalAfterSente = currEval.scoreCp;

    const scoreBeforeMover = moverColor === 0 ? evalBeforeSente : -evalBeforeSente;
    const scoreAfterMover = moverColor === 0 ? evalAfterSente : -evalAfterSente;
    const deltaCp = scoreAfterMover - scoreBeforeMover;

    const winRateBefore = cpToWinRate(scoreBeforeMover);
    const winRateAfter = cpToWinRate(scoreAfterMover);
    const winRateDiff = winRateAfter - winRateBefore;

    if (deltaCp > -MIN_CP_LOSS_TRIGGER && winRateDiff > -MIN_WR_LOSS_TRIGGER) {
      continue;
    }

    let severity: TurningPointSeverity = 'missed_chance';
    if (winRateDiff <= -15 || deltaCp <= -350) {
      severity = 'blunder';
    } else if (winRateDiff <= -7 || deltaCp <= -150) {
      severity = 'mistake';
    }

    const aiPvUsi = Array.isArray(prevEval?.pv)
      ? prevEval.pv.filter((m): m is string => typeof m === 'string' && m.length > 0)
      : [];
    const aiBestMoveUsi = prevEval?.bestMove || aiPvUsi[0];

    candidates.push({
      id: `tp_${p}`,
      ply: p,
      beforePly: p - 1,
      moverColor,
      moveText: getMoveText ? getMoveText(p) : `#${p}`,
      severity,
      evalBeforeSente,
      evalAfterSente,
      deltaCp,
      winRateBefore,
      winRateAfter,
      winRateDiff,
      aiBestMoveUsi,
      aiBestMoveKif: prevEval?.bestMoveKif,
      aiPvUsi,
    });
  }

  candidates.sort((a, b) => {
    const wrGap = Math.abs(b.winRateDiff) - Math.abs(a.winRateDiff);
    if (Math.abs(wrGap) > 0.5) return wrGap;
    return Math.abs(b.deltaCp) - Math.abs(a.deltaCp);
  });

  return candidates.slice(0, limit);
}

export interface BuildReviewQuizCardParams {
  point: TurningPointItem;
  sourceGameId: string;
  startSfen: string;
  title?: string;
  userCandidateMove?: string;
  userNote?: string;
  actualMoveUsi?: string;
  defaultTag?: string;
}

function classifyQuizType(point: TurningPointItem): TacticalQuizType {
  if (Math.abs(point.evalBeforeSente) >= 2000) return 'mate';
  if (point.beforePly >= 70) return 'race';
  if (point.deltaCp <= -350) return 'defense';
  return 'attack';
}

/**
 * Builds a persistent SRS TacticalQuizCard centered on a reviewed turning point.
 */
export function buildQuizCardFromTurningPoint({
  point,
  sourceGameId,
  startSfen,
  title,
  userCandidateMove,
  userNote,
  actualMoveUsi,
  defaultTag = '5min-review',
}: BuildReviewQuizCardParams): TacticalQuizCard {
  const safeGameId = sourceGameId || 'studio_review';
  const bestMove = point.aiBestMoveUsi || point.aiPvUsi[0] || userCandidateMove?.trim() || '';
  const pv =
    point.aiPvUsi.length > 0
      ? point.aiPvUsi
      : bestMove
        ? [bestMove]
        : [];
  const sideToMove: Color = point.moverColor === 0 ? 'b' : 'w';
  const scoreBeforeMover =
    point.moverColor === 0 ? point.evalBeforeSente : -point.evalBeforeSente;
  const nowIso = new Date().toISOString();

  const noteParts = [
    userCandidateMove?.trim() ? `[My Plan] ${userCandidateMove.trim()}` : '',
    userNote?.trim() ? userNote.trim() : '',
  ].filter(Boolean);

  return {
    id: `review_${safeGameId}_${point.beforePly}`,
    title: title ? `${title} (#${point.ply})` : `#${point.ply} ${point.moveText}`,
    source: 'kifu-extract',
    sourceGameId: safeGameId,
    openingId: defaultTag,
    type: classifyQuizType(point),
    turningPointType: point.severity === 'blunder' ? 'reversal' : 'tactical_shift',
    evalSwing: Math.abs(Math.round(point.deltaCp)),
    ply: point.beforePly,
    startSfen,
    usiMovesToPosition: [],
    sideToMove,
    bestMove,
    pv,
    scoreCpBefore: scoreBeforeMover,
    winRateBefore: cpToWinRate(point.evalBeforeSente) / 100,
    winRateSwing: Math.abs(point.winRateDiff) / 100,
    actualMove: actualMoveUsi,
    explanation: noteParts.length > 0 ? noteParts.join(' / ') : undefined,
    packName: defaultTag,
    isEnabled: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export interface BuildReviewTacticsNoteParams {
  point: TurningPointItem;
  sourceGameId: string;
  positionSfen: string;
  title: string;
  tag: string;
  summary: string;
  userNote?: string;
}

/**
 * Builds a custom TacticsNoteItem from a turning point's position, AI PV, and user memo.
 */
export function buildTacticsNoteFromTurningPoint({
  point,
  sourceGameId,
  positionSfen,
  title,
  tag,
  summary,
  userNote,
}: BuildReviewTacticsNoteParams): TacticsNoteItem {
  const safeGameId = (sourceGameId || 'studio_review').replace(/[^a-zA-Z0-9_-]/g, '_');
  const pvMoves =
    point.aiPvUsi.length > 0
      ? point.aiPvUsi.slice(0, 6)
      : point.aiBestMoveUsi
        ? [point.aiBestMoveUsi]
        : [];
  const trimmedNote = userNote?.trim();

  return {
    id: `custom_review_${safeGameId}_p${point.beforePly}`,
    category: 'custom',
    title,
    tag,
    summary,
    tip: trimmedNote || undefined,
    sfen: positionSfen,
    moves: pvMoves,
    moveComments:
      trimmedNote && pvMoves.length > 0
        ? [{ ply: 1, comment: trimmedNote }]
        : undefined,
    isCustom: true,
    updatedAt: new Date().toISOString(),
  };
}
