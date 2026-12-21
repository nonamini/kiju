/**
 * TraceResultSummaryModal — extracted from SingleScreenStudioPage (#250).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React from 'react';
import { useTranslation } from 'react-i18next';

export interface TraceSummaryModalData {
  title: string;
  stats: { exact: number };
  exploredCount: number;
  branchesAddedCount: number;
}

export interface TraceResultSummaryModalProps {
  summary: TraceSummaryModalData | null;
  onClose: () => void;
}

export const TraceResultSummaryModal: React.FC<TraceResultSummaryModalProps> = ({
  summary,
  onClose,
}) => {
  const { t } = useTranslation();
  if (!summary) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div className="bg-slate-900 border-2 border-amber-500/50 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4 text-center">
        <div className="space-y-1">
          <div className="text-3xl">✍️</div>
          <h3 className="text-base font-bold text-amber-300">{t('studio.trace.report_title')}</h3>
          <p className="text-xs text-slate-400 truncate">{summary.title}</p>
        </div>
        <div className="grid grid-cols-3 gap-2 text-xs font-mono">
          <div className="p-2.5 rounded-xl bg-emerald-950/50 border border-emerald-500/40">
            <div className="text-[11px] text-emerald-300/80">{t('studio.trace.stat_exact')}</div>
            <div className="text-lg font-extrabold text-emerald-300">{summary.stats.exact}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-sky-950/50 border border-sky-500/40">
            <div className="text-[11px] text-sky-300/80">{t('studio.trace.stat_explored')}</div>
            <div className="text-lg font-extrabold text-sky-300">{summary.exploredCount}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-amber-950/50 border border-amber-500/40">
            <div className="text-[11px] text-amber-300/80">
              {t('studio.trace.stat_branches_added')}
            </div>
            <div className="text-lg font-extrabold text-amber-300">
              {summary.branchesAddedCount}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 text-slate-950 font-bold text-xs shadow transition"
        >
          {t('studio.trace.close_report')}
        </button>
      </div>
    </div>
  );
};
