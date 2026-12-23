/**
 * RevengeSimulatorCard — lists blunder-eve positions from analyzed self-games (#236).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { resolveAiMatchPresetLabel } from '../../utils/aiSparringPersonality';
import type { KifuRecord } from '../../types/kifuRecord';
import {
  RevengeExtractMode,
  computeRevengeWinRate,
  extractOpeningCollapsePositions,
  extractRevengePositions,
  loadOvercomeRevengeMap,
  loadRevengeStatsMap,
  markRevengeOvercome,
  unmarkRevengeOvercome,
} from '../../utils/revengeSimulator';

export interface RevengeSimulatorCardProps {
  records: KifuRecord[];
}

export const RevengeSimulatorCard: React.FC<RevengeSimulatorCardProps> = ({
  records,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [overcomeMap, setOvercomeMap] = useState<Record<string, string>>(() =>
    loadOvercomeRevengeMap()
  );
  const [statsMap] = useState(() => loadRevengeStatsMap());
  const [activeTab, setActiveTab] = useState<RevengeExtractMode>('blunder_eve');

  const blunderItems = useMemo(
    () => extractRevengePositions(records, overcomeMap).slice(0, 12),
    [records, overcomeMap]
  );
  const openingCollapseItems = useMemo(
    () => extractOpeningCollapsePositions(records, overcomeMap).slice(0, 12),
    [records, overcomeMap]
  );
  const items =
    activeTab === 'opening_collapse' ? openingCollapseItems : blunderItems;
  const recordById = useMemo(
    () => new Map(records.map((r) => [r.id, r])),
    [records]
  );

  return (
    <section className="rounded-2xl border border-rose-500/30 bg-slate-900/70 p-4 space-y-3">
      <div>
        <h3 className="text-sm font-bold text-rose-300 flex items-center gap-1.5">
          <span>🔥</span>
          <span>{t('revenge.section_title')}</span>
        </h3>
        <p className="text-xs text-slate-400 mt-0.5">{t('revenge.section_desc')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('blunder_eve')}
          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
            activeTab === 'blunder_eve'
              ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
              : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          {t('revenge.tab_blunder_eve')} ({blunderItems.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('opening_collapse')}
          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
            activeTab === 'opening_collapse'
              ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
              : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          {t('revenge.tab_opening_collapse')} ({openingCollapseItems.length})
        </button>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-slate-500 italic">
          {activeTab === 'opening_collapse'
            ? t('revenge.opening_collapse_empty_desc')
            : t('revenge.empty_desc')}
        </p>
      ) : (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {items.map((item) => {
            const rec = recordById.get(item.gameId);
            const aiProfileName = resolveAiMatchPresetLabel(rec?.aiMatchMeta, t);
            const aiProfileId = rec?.aiMatchMeta?.sparringProfileId;
            return (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="font-semibold text-slate-100 truncate">
                  {item.gameTitle}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                  <span>
                    {t('revenge.drop_label', {
                      ply: item.blunderPly,
                      drop: item.evalDropCp,
                    })}
                  </span>
                  {aiProfileName && (
                    <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 font-semibold text-[10px]">
                      🤖 {aiProfileName}
                    </span>
                  )}
                  {(() => {
                    const st = statsMap[item.id];
                    const rate = computeRevengeWinRate(st);
                    return st && st.attempts > 0 ? (
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 font-semibold text-[10px]">
                        {t('revenge.stats_badge', {
                          attempts: st.attempts,
                          wins: st.wins,
                          rate: rate ?? 0,
                        })}
                      </span>
                    ) : null;
                  })()}
                  {item.overcome && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px]">
                      {t('revenge.overcome_badge')}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setOvercomeMap(
                      item.overcome
                        ? unmarkRevengeOvercome(item.id)
                        : markRevengeOvercome(item.id)
                    )
                  }
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition"
                >
                  {item.overcome
                    ? t('revenge.overcome_badge')
                    : t('revenge.mark_overcome_btn')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/studio?gameId=${encodeURIComponent(item.gameId)}&ply=${item.startPly}&mode=match&side=${item.sideToMove}&revengeId=${encodeURIComponent(item.id)}${aiProfileId ? `&sparringProfileId=${encodeURIComponent(aiProfileId)}` : ''}`
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-rose-200 font-bold text-[11px] transition"
                >
                  {t('revenge.start_btn')}
                </button>
              </div>
            </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
