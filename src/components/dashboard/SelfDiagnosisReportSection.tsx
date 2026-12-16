/**
 * Cross-Game Self-Play Weakness & Blunder Diagnosis Report Section (Issue #117).
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type {
  DiagnosisPhase,
  SelfDiagnosisReport,
} from '../../utils/selfDiagnosisReport';

export interface SelfDiagnosisReportSectionProps {
  report: SelfDiagnosisReport;
}

const PHASES: DiagnosisPhase[] = ['opening', 'midgame', 'endgame'];

export const SelfDiagnosisReportSection: React.FC<SelfDiagnosisReportSectionProps> = ({
  report,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <section className="rounded-2xl bg-slate-900/80 border border-slate-800 p-4 space-y-3 shadow-xl">
      <div>
        <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
          <span>🩺</span>
          <span>{t('self_diagnosis.title')}</span>
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          {t('self_diagnosis.subtitle', { count: report.analyzedSelfGamesCount })}
        </p>
      </div>

      {report.analyzedSelfGamesCount === 0 ? (
        <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-400">
          {t('self_diagnosis.empty')}
        </div>
      ) : (
        <div className="space-y-3">
          {report.weakestPhase && (
            <div className="p-2.5 rounded-xl bg-amber-950/35 border border-amber-500/30 text-xs text-amber-200 font-semibold">
              {t(`self_diagnosis.weakest_callout_${report.weakestPhase}`)}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {PHASES.map((phase) => {
              const count = report.phaseCounts[phase];
              const pct =
                report.totalBlunders > 0
                  ? Math.round((count / report.totalBlunders) * 100)
                  : 0;
              const isWeakest = report.weakestPhase === phase;
              return (
                <div
                  key={phase}
                  className={`p-2.5 rounded-xl border ${
                    isWeakest
                      ? 'bg-rose-950/30 border-rose-500/40'
                      : 'bg-slate-950/60 border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300 font-semibold">
                      {t(`self_diagnosis.phase_${phase}`)}
                    </span>
                    <span className="font-mono font-bold text-slate-200">
                      {t('self_diagnosis.blunder_count', { count })}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        isWeakest ? 'bg-rose-400' : 'bg-amber-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {report.topWeakOpenings.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-400">
                {t('self_diagnosis.weak_openings_title')}
              </div>
              <div className="space-y-1.5">
                {report.topWeakOpenings.map((op) => (
                  <div
                    key={op.openingName}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950/60 border border-slate-800 text-xs"
                  >
                    <span className="font-semibold text-slate-200 truncate">
                      {op.openingName}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-mono text-rose-300">
                        {t('self_diagnosis.blunder_count', { count: op.blunderCount })}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`/studio?gameId=${encodeURIComponent(op.sampleRecordId)}`)
                        }
                        className="px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 text-[11px] font-semibold cursor-pointer"
                      >
                        {t('self_diagnosis.open_sample_btn')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
