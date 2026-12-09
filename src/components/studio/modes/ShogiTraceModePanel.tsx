/**
 * Shogi Trace (Pro Sequence Drill) Mode Panel for Studio Right Pane.
 * Pure UI extraction from SingleScreenStudioPage with zero logic changes.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { TraceSessionStats } from '../../../utils/traceHistoryStorage';
import {
  TraceComparisonPanel,
  TraceComparisonPanelProps,
} from '../../trace/TraceComparisonPanel';
import type { HighlightTraceWindow } from '../../../utils/highlightTracePicker';

export interface ShogiTraceModePanelProps {
  isTraceActive: boolean;
  totalPlies: number;
  currentPly: number;
  targetGameTitle: string;
  senteName: string;
  goteName: string;
  traceStartMode: 'initial' | 'custom' | 'random';
  traceCustomPly: number;
  traceSideMode: 'both' | 'sente' | 'gote';
  traceStats: TraceSessionStats;
  traceExploredCount: number;
  traceBranchesAddedCount: number;
  traceFeedback: string | null;
  traceComparisonPanelProps: TraceComparisonPanelProps | null;
  onOpenLibraryForTrace: () => void;
  onSelectInitialStart: () => void;
  onSelectCustomStart: () => void;
  onSelectRandomStart: () => void;
  onChangeCustomStartPly: (ply: number) => void;
  onChangeSideMode: (mode: 'both' | 'sente' | 'gote') => void;
  onStartTrace: () => void;
  onRequestHint: () => void;
  onSkipMove: () => void;
  onEndTrace: () => void;
  highlightWindow?: HighlightTraceWindow | null;
  traceEndPlyLimit?: number | null;
  onStartHighlightTrace?: () => void;
}

/** Right-pane configuration, progress stats, and deviation comparison panel for Shogi Trace mode. */
export const ShogiTraceModePanel: React.FC<ShogiTraceModePanelProps> = ({
  isTraceActive,
  totalPlies,
  currentPly,
  targetGameTitle,
  senteName,
  goteName,
  traceStartMode,
  traceCustomPly,
  traceSideMode,
  traceStats,
  traceExploredCount,
  traceBranchesAddedCount,
  traceFeedback,
  traceComparisonPanelProps,
  onOpenLibraryForTrace,
  onSelectInitialStart,
  onSelectCustomStart,
  onSelectRandomStart,
  onChangeCustomStartPly,
  onChangeSideMode,
  onStartTrace,
  onRequestHint,
  onSkipMove,
  onEndTrace,
  highlightWindow,
  traceEndPlyLimit,
  onStartHighlightTrace,
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-3">
      <h3 className="text-xs font-bold text-slate-400">{t('studio.trace.title')}</h3>
      <p className="text-xs text-slate-400 leading-relaxed">
        {t('studio.trace.desc')}
      </p>

      {!isTraceActive ? (
        <>
          {/* Target Kifu Selection via Library Modal */}
          <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-400">
                {t('studio.trace.target_game', '対象棋譜')}
              </span>
              <span className="text-[11px] font-mono text-amber-300">
                {t('studio.match.plies_count', '{{count}} 手', { count: totalPlies })}
              </span>
            </div>
            <div className="text-xs font-bold text-slate-200 truncate">
              {targetGameTitle}
            </div>
            <div className="text-[11px] text-amber-200/90 font-semibold truncate">
              ▲ {senteName} vs △ {goteName}
            </div>
            <button
              type="button"
              onClick={onOpenLibraryForTrace}
              className="w-full py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs transition flex items-center justify-center gap-1.5"
            >
              <span>📚</span>
              <span>{t('studio.library_modal.tab_library', '棋譜ライブラリから選ぶ')}</span>
            </button>
          </div>

          {/* Start Position Selection: Initial / Custom Ply / Random */}
          <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2 text-xs">
            <div className="text-[11px] font-semibold text-slate-400">
              {t('studio.trace.start_pos_heading', '開始位置')}
            </div>
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={onSelectInitialStart}
                className={`py-1.5 rounded font-bold border transition text-[11px] ${
                  traceStartMode === 'initial'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('studio.trace.start_mode_initial', '初期 (0手)')}
              </button>
              <button
                type="button"
                onClick={onSelectCustomStart}
                className={`py-1.5 rounded font-bold border transition text-[11px] ${
                  traceStartMode === 'custom'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('studio.trace.start_mode_custom', '手数指定')}
              </button>
              <button
                type="button"
                onClick={onSelectRandomStart}
                className={`py-1.5 rounded font-bold border transition text-[11px] ${
                  traceStartMode === 'random'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('studio.trace.start_mode_random', 'ランダム')}
              </button>
            </div>

            {traceStartMode === 'custom' && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="number"
                  min={0}
                  max={Math.max(0, totalPlies - 1)}
                  value={traceCustomPly}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const clamped = Number.isFinite(v)
                      ? Math.max(0, Math.min(Math.max(0, totalPlies - 1), Math.floor(v)))
                      : 0;
                    onChangeCustomStartPly(clamped);
                  }}
                  className="w-20 rounded bg-slate-900 border border-slate-700 px-2 py-1 text-xs font-mono text-amber-300 focus:outline-none focus:border-amber-500"
                />
                <span className="text-[11px] text-slate-400">
                  {t('studio.trace.custom_start_ply_label', {
                    defaultValue: '手目から開始（最大 {{max}}）',
                    max: Math.max(0, totalPlies - 1),
                  })}
                </span>
              </div>
            )}
          </div>

          {/* Play Side Selection: Both / Sente only / Gote only (Pseudo-match) */}
          <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2 text-xs">
            <div className="text-[11px] font-semibold text-slate-400">
              {t('studio.trace.side_mode_heading', '担当手番')}
            </div>
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => onChangeSideMode('both')}
                className={`py-1.5 rounded font-bold border transition text-[11px] ${
                  traceSideMode === 'both'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('studio.trace.side_mode_both', '両方指す')}
              </button>
              <button
                type="button"
                onClick={() => onChangeSideMode('sente')}
                className={`py-1.5 rounded font-bold border transition text-[11px] ${
                  traceSideMode === 'sente'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('studio.trace.side_mode_sente', '▲ 先手番')}
              </button>
              <button
                type="button"
                onClick={() => onChangeSideMode('gote')}
                className={`py-1.5 rounded font-bold border transition text-[11px] ${
                  traceSideMode === 'gote'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('studio.trace.side_mode_gote', '△ 後手番')}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onStartTrace}
            className="w-full py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 hover:brightness-110 rounded-lg text-xs font-bold text-slate-950 shadow transition flex items-center justify-center gap-1.5"
          >
            <span>✍️</span>
            <span>{t('studio.trace.start_btn', 'なぞりを開始')}</span>
          </button>

          {highlightWindow && onStartHighlightTrace && (
            <button
              type="button"
              onClick={onStartHighlightTrace}
              className="w-full py-2 bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-500/40 rounded-lg text-xs font-bold text-indigo-200 transition flex items-center justify-center gap-1.5"
            >
              <span>✨</span>
              <span>
                {t('studio.trace.highlight_3move_btn', {
                  start: highlightWindow.startPly,
                  end: highlightWindow.endPly,
                })}
              </span>
            </button>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <div className="p-3 rounded-xl bg-slate-950/70 border border-amber-500/40 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-amber-300 flex items-center gap-1.5">
                <span className="animate-pulse">●</span>
                <span>{t('studio.trace.in_progress')}</span>
              </span>
              <span className="font-mono text-slate-300">
                {currentPly} / {totalPlies} 手
              </span>
            </div>

            {traceEndPlyLimit !== null && traceEndPlyLimit !== undefined && (
              <div className="px-2 py-1 rounded bg-indigo-950/60 border border-indigo-500/40 text-[11px] font-bold text-indigo-200 flex items-center gap-1.5">
                <span>✨</span>
                <span>
                  {t('studio.trace.highlight_3move_badge', {
                    start: traceCustomPly,
                    end: traceEndPlyLimit,
                  })}
                </span>
              </div>
            )}

            <div className="grid grid-cols-3 gap-1.5 pt-1 text-center font-mono text-[11px]">
              <div className="p-1.5 rounded bg-emerald-950/50 border border-emerald-500/30">
                <div className="text-[10px] text-emerald-300/80">{t('studio.trace.stat_exact')}</div>
                <div className="font-bold text-emerald-300">{traceStats.exact}</div>
              </div>
              <div className="p-1.5 rounded bg-sky-950/50 border border-sky-500/30">
                <div className="text-[10px] text-sky-300/80">{t('studio.trace.stat_explored')}</div>
                <div className="font-bold text-sky-300">{traceExploredCount}</div>
              </div>
              <div className="p-1.5 rounded bg-amber-950/50 border border-amber-500/30">
                <div className="text-[10px] text-amber-300/80">{t('studio.trace.stat_branches_added')}</div>
                <div className="font-bold text-amber-300">{traceBranchesAddedCount}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onRequestHint}
                className="py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-semibold text-xs transition"
              >
                {t('studio.trace.hint_btn')}
              </button>
              <button
                type="button"
                onClick={onSkipMove}
                className="py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-semibold text-xs transition"
              >
                {t('studio.trace.skip_btn')}
              </button>
            </div>

            <button
              type="button"
              onClick={onEndTrace}
              className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs transition"
            >
              {t('studio.trace.end_btn')}
            </button>
          </div>

          {traceFeedback && (
            <div
              className={`p-3 rounded border text-xs font-bold transition-all ${
                traceFeedback.includes('一致') || traceFeedback.includes('Matched') || traceFeedback.includes('正解') || traceFeedback.includes('Correct')
                  ? 'bg-emerald-950/50 border-emerald-500 text-emerald-200'
                  : traceFeedback.includes('ヒント') || traceFeedback.includes('Hint')
                  ? 'bg-amber-950/50 border-amber-500 text-amber-200'
                  : traceFeedback.includes('進み') || traceFeedback.includes('Advanced')
                  ? 'bg-slate-900 border-slate-700 text-slate-300'
                  : 'bg-red-950/50 border-red-500 text-red-200'
              }`}
            >
              {traceFeedback}
            </div>
          )}
        </div>
      )}

      {/* 3-Route Variation Comparison Card (visible whenever user diverges from mainline) */}
      {traceComparisonPanelProps && (
        <TraceComparisonPanel {...traceComparisonPanelProps} />
      )}
    </div>
  );
};
