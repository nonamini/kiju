/**
 * AI Coach Weekly / Monthly Growth Report builder (Issue #206).
 * Aggregates self-game volume, win rate, blunder rate, SRS review count,
 * and top opening for current vs previous window, then generates actionable coaching advice.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import type { KifuRecord } from '../types/kifuRecord';
import type { MatchRecord } from '../types/match';
import type { SRSReviewCard } from '../types/srs';

export type CoachReportPeriod = 'weekly' | 'monthly';

export interface CoachReportMetrics {
  gamesPlayed: number;
  winRatePct: number | null;
  avgBlunders: number | null;
  srsReviewedCount: number;
  topOpening: string | null;
}

export interface CoachAdviceItem {
  id: string;
  tone: 'praise' | 'focus' | 'action';
  titleKey: string;
  bodyKey: string;
  params?: Record<string, string | number>;
  actionRoute?: string;
  actionLabelKey?: string;
}

export interface AiCoachReport {
  period: CoachReportPeriod;
  current: CoachReportMetrics;
  previous: CoachReportMetrics;
  advice: CoachAdviceItem[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseTimeMs(iso?: string): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

function computeWindowMetrics(
  kifuRecords: KifuRecord[],
  matchRecords: MatchRecord[],
  srsCards: SRSReviewCard[],
  startMs: number,
  endMs: number
): CoachReportMetrics {
  const selfGames = kifuRecords.filter((r) => {
    if (r.deletedAt || r.gameKind !== 'self') return false;
    const ts = parseTimeMs(r.matchDate || r.createdAt || r.updatedAt);
    return ts !== null && ts >= startMs && ts < endMs;
  });

  const windowMatches = matchRecords.filter((m) => {
    if (m.result === 'aborted') return false;
    const ts = parseTimeMs(m.endedAt || m.startedAt);
    return ts !== null && ts >= startMs && ts < endMs;
  });

  const gamesPlayed =
    selfGames.length > 0 ? selfGames.length : windowMatches.length;

  let wins = 0;
  let decided = 0;
  if (selfGames.length > 0) {
    for (const g of selfGames) {
      if (g.winner === 'sente' || g.winner === 'gote') {
        decided += 1;
        if (g.winner === 'sente') wins += 1;
      }
    }
  } else {
    for (const m of windowMatches) {
      if (m.result === 'win' || m.result === 'loss') {
        decided += 1;
        if (m.result === 'win') wins += 1;
      }
    }
  }
  const winRatePct = decided > 0 ? Math.round((wins / decided) * 100) : null;

  let analyzedCount = 0;
  let totalBlunders = 0;
  const openingCounts = new Map<string, number>();
  for (const g of selfGames) {
    if (g.evaluationSummary) {
      analyzedCount += 1;
      totalBlunders +=
        g.evaluationSummary.black.blunderCount +
        g.evaluationSummary.white.blunderCount;
    }
    if (g.openingName) {
      openingCounts.set(
        g.openingName,
        (openingCounts.get(g.openingName) ?? 0) + 1
      );
    }
  }

  const avgBlunders =
    analyzedCount > 0
      ? Number((totalBlunders / analyzedCount).toFixed(1))
      : null;

  let topOpening: string | null = null;
  let topCount = 0;
  for (const [name, count] of openingCounts.entries()) {
    if (count > topCount) {
      topCount = count;
      topOpening = name;
    }
  }

  const srsReviewedCount = srsCards.filter((c) => {
    const ts = parseTimeMs(c.lastReviewedAt);
    return ts !== null && ts >= startMs && ts < endMs;
  }).length;

  return {
    gamesPlayed,
    winRatePct,
    avgBlunders,
    srsReviewedCount,
    topOpening,
  };
}

export function buildAiCoachReport(
  kifuRecords: KifuRecord[],
  matchRecords: MatchRecord[],
  srsCards: SRSReviewCard[],
  period: CoachReportPeriod,
  now: Date = new Date()
): AiCoachReport {
  const windowDays = period === 'weekly' ? 7 : 30;
  const windowMs = windowDays * DAY_MS;
  const endMs = now.getTime() + 1;
  const midMs = endMs - windowMs;
  const startMs = midMs - windowMs;

  const current = computeWindowMetrics(
    kifuRecords,
    matchRecords,
    srsCards,
    midMs,
    endMs
  );
  const previous = computeWindowMetrics(
    kifuRecords,
    matchRecords,
    srsCards,
    startMs,
    midMs
  );

  const advice: CoachAdviceItem[] = [];

  if (
    current.winRatePct !== null &&
    previous.winRatePct !== null &&
    current.winRatePct > previous.winRatePct
  ) {
    advice.push({
      id: 'winrate-up',
      tone: 'praise',
      titleKey: 'ai_coach_report.advice_winrate_up_title',
      bodyKey: 'ai_coach_report.advice_winrate_up_body',
      params: {
        current: current.winRatePct,
        delta: current.winRatePct - previous.winRatePct,
      },
    });
  } else if (current.gamesPlayed > 0) {
    advice.push({
      id: 'volume-steady',
      tone: 'praise',
      titleKey: 'ai_coach_report.advice_volume_title',
      bodyKey: 'ai_coach_report.advice_volume_body',
      params: { count: current.gamesPlayed },
    });
  } else {
    advice.push({
      id: 'start-playing',
      tone: 'action',
      titleKey: 'ai_coach_report.advice_start_title',
      bodyKey: 'ai_coach_report.advice_start_body',
      actionRoute: '/studio?mode=match',
      actionLabelKey: 'ai_coach_report.action_play_match',
    });
  }

  if (current.avgBlunders !== null && current.avgBlunders >= 2.5) {
    advice.push({
      id: 'reduce-blunders',
      tone: 'focus',
      titleKey: 'ai_coach_report.advice_blunder_title',
      bodyKey: 'ai_coach_report.advice_blunder_body',
      params: { avg: current.avgBlunders },
      actionRoute: '/library',
      actionLabelKey: 'ai_coach_report.action_review_library',
    });
  }

  if (current.srsReviewedCount < 5) {
    advice.push({
      id: 'boost-srs',
      tone: 'action',
      titleKey: 'ai_coach_report.advice_srs_title',
      bodyKey: 'ai_coach_report.advice_srs_body',
      params: { count: current.srsReviewedCount },
      actionRoute: '/studio?quiz=true',
      actionLabelKey: 'ai_coach_report.action_start_quiz',
    });
  }

  return { period, current, previous, advice };
}
