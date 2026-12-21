/**
 * PositionBreakdownMeter — 3-factor deterministic position balance bars (#241).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  computePositionBreakdown,
  type FactorBalance,
} from '../../utils/positionBreakdownMetrics';

export interface PositionBreakdownMeterProps {
  sfen: string;
}

const FactorRow: React.FC<{ label: string; factor: FactorBalance }> = ({
  label,
  factor,
}) => {
  const diffLabel =
    factor.diff > 0 ? `+${factor.diff}` : factor.diff < 0 ? `${factor.diff}` : '0';
  const diffColor =
    factor.diff > 0
      ? 'text-amber-300'
      : factor.diff < 0
        ? 'text-sky-300'
        : 'text-slate-400';

  return (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between text-[10px]">
        <span className="text-slate-300 font-medium">{label}</span>
        <span className={`font-mono font-bold ${diffColor}`}>{diffLabel}</span>
      </div>
      <div className="relative h-1.5 w-full rounded-full bg-sky-500/40 overflow-hidden">
        <div
          className="h-full bg-amber-400 transition-all duration-200"
          style={{ width: `${factor.sentePct}%` }}
        />
        <div className="absolute inset-y-0 left-1/2 w-px bg-slate-950/80" />
      </div>
    </div>
  );
};

export const PositionBreakdownMeter: React.FC<PositionBreakdownMeterProps> = ({
  sfen,
}) => {
  const { t } = useTranslation();
  const metrics = useMemo(() => computePositionBreakdown(sfen), [sfen]);

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2">
      <div className="text-[11px] font-bold text-slate-200">
        {t('studio.analysis.breakdown_title')}
      </div>
      <div className="space-y-1.5">
        <FactorRow
          label={t('studio.analysis.factor_material')}
          factor={metrics.material}
        />
        <FactorRow
          label={t('studio.analysis.factor_king_safety')}
          factor={metrics.kingSafety}
        />
        <FactorRow
          label={t('studio.analysis.factor_major_activity')}
          factor={metrics.majorActivity}
        />
      </div>
    </div>
  );
};
