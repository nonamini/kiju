/**
 * AI Coach Weekly / Monthly Growth Report Section for /stats (Issue #206).
 * Displays period toggle, 4 KPI cards with deltas, and actionable coaching advice.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { KifuRecord } from '../../types/kifuRecord';
import type { MatchRecord } from '../../types/match';
import type { SRSReviewCard } from '../../types/srs';
import {
  buildAiCoachReport,
  type CoachReportPeriod,
} from '../../utils/aiCoachReport';

export interface AiCoachReportSectionProps {
  kifuRecords: KifuRecord[];
  matchRecords: MatchRecord[];
  srsCards: SRSReviewCard[];
}

function formatDelta(
  current: number | null,
  previous: number | null,
  suffix = ''
): string | null {
  if (current === null || previous === null) return null;
  const diff = Number((current - previous).toFixed(1));
  const sign = diff > 0 ? '+' : '';
  return `${sign}${diff}${suffix}`;
}

export const AiCoachReportSection: React.FC<AiCoachReportSectionProps> = ({
  kifuRecords,
  matchRecords,
  srsCards,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [period, setPeriod] = useState<CoachReportPeriod>('weekly');

  const report = useMemo(
    () => buildAiCoachReport(kifuRecords, matchRecords, srsCards, period),
    [kifuRecords, matchRecords, srsCards, period]
  );

  const gamesDelta = formatDelta(
    report.current.gamesPlayed,
    report.previous.gamesPlayed
  );
  const winRateDelta = formatDelta(
    report.current.winRatePct,
    report.previous.winRatePct,
    '%'
  );
  const blunderDelta = formatDelta(
    report.current.avgBlunders,
    report.previous.avgBlunders
  );
  const srsDelta = formatDelta(
    report.current.srsReviewedCount,
    report.previous.srsReviewedCount
  );

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-4 shadow-xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-100 flex items-center gap-2">
            <span>🎓</span>
            <span>{t('ai_coach_report.title')}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('ai_coach_report.subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-1.5 bg-slate-950/80 p-1 rounded-xl border border-slate-800 self-start sm:self-auto">
          {(['weekly', 'monthly'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                period === p
                  ? 'bg-amber-500/20 border border-amber-500/50 text-amber-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t(`ai_coach_report.period_${p}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-[11px] text-slate-400">
            {t('ai_coach_report.kpi_games')}
          </div>
          <div className="text-lg font-bold font-mono text-slate-100 mt-0.5">
            {report.current.gamesPlayed}
          </div>
          {gamesDelta && (
            <div className="text-[10px] text-slate-400 mt-0.5">
              {t('ai_coach_report.vs_prev')}: {gamesDelta}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-[11px] text-slate-400">
            {t('ai_coach_report.kpi_winrate')}
          </div>
          <div className="text-lg font-bold font-mono text-emerald-300 mt-0.5">
            {report.current.winRatePct !== null
              ? `${report.current.winRatePct}%`
              : '—'}
          </div>
          {winRateDelta && (
            <div className="text-[10px] text-slate-400 mt-0.5">
              {t('ai_coach_report.vs_prev')}: {winRateDelta}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-[11px] text-slate-400">
            {t('ai_coach_report.kpi_blunders')}
          </div>
          <div className="text-lg font-bold font-mono text-rose-300 mt-0.5">
            {report.current.avgBlunders !== null
              ? report.current.avgBlunders.toFixed(1)
              : '—'}
          </div>
          {blunderDelta && (
            <div className="text-[10px] text-slate-400 mt-0.5">
              {t('ai_coach_report.vs_prev')}: {blunderDelta}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-[11px] text-slate-400">
            {t('ai_coach_report.kpi_srs')}
          </div>
          <div className="text-lg font-bold font-mono text-sky-300 mt-0.5">
            {report.current.srsReviewedCount}
          </div>
          {srsDelta && (
            <div className="text-[10px] text-slate-400 mt-0.5">
              {t('ai_coach_report.vs_prev')}: {srsDelta}
            </div>
          )}
        </div>
      </div>

      {report.current.topOpening && (
        <div className="text-xs text-amber-300/90 font-semibold">
          {t('ai_coach_report.top_opening', {
            opening: report.current.topOpening,
          })}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {report.advice.map((item) => {
          const toneStyle =
            item.tone === 'praise'
              ? 'border-emerald-500/30 bg-emerald-500/10'
              : item.tone === 'focus'
                ? 'border-rose-500/30 bg-rose-500/10'
                : 'border-indigo-500/30 bg-indigo-500/10';
          return (
            <div
              key={item.id}
              className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 ${toneStyle}`}
            >
              <div className="space-y-1">
                <div className="text-xs font-bold text-slate-100">
                  {t(item.titleKey, item.params)}
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {t(item.bodyKey, item.params)}
                </p>
              </div>
              {item.actionRoute && item.actionLabelKey && (
                <button
                  type="button"
                  onClick={() => navigate(item.actionRoute!)}
                  className="self-start px-2.5 py-1 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200 transition cursor-pointer"
                >
                  {t(item.actionLabelKey)} →
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
