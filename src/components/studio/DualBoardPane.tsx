/**
 * Single pane for Dual-Board Study Workspace (Issue #203).
 * Renders a kifu selector, board controls, StudioShogiBoardView, and ply playback.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { BoardSessionHandle } from '../../hooks/useBoardSession';
import type { KifuRecord } from '../../types/kifuRecord';
import { StudioShogiBoardView } from '../board/StudioShogiBoardView';

export interface DualBoardPaneProps {
  label: string;
  session: BoardSessionHandle;
  records: KifuRecord[];
  onSelectRecord: (recordId: string) => void;
  onStep: (delta: number) => void;
  onGotoStart: () => void;
  onGotoEnd: () => void;
  onCopyFromOther?: () => void;
  onOpenDiagramEditor?: () => void;
}

export const DualBoardPane: React.FC<DualBoardPaneProps> = ({
  label,
  session,
  records,
  onSelectRecord,
  onStep,
  onGotoStart,
  onGotoEnd,
  onCopyFromOther,
  onOpenDiagramEditor,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <section className="rounded-2xl bg-slate-900/80 border border-slate-800 p-3 sm:p-4 flex flex-col gap-3 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-amber-300 uppercase tracking-wider">
          {label}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {onCopyFromOther && (
            <button
              type="button"
              onClick={onCopyFromOther}
              className="px-2 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-[11px] font-semibold text-indigo-200 cursor-pointer"
            >
              {t('dual_studio.copy_left_to_right')}
            </button>
          )}
          {onOpenDiagramEditor && (
            <button
              type="button"
              onClick={onOpenDiagramEditor}
              className="px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-[11px] font-semibold text-emerald-200 cursor-pointer"
            >
              {t('dual_studio.save_as_diagram')}
            </button>
          )}
          <button
            type="button"
            onClick={session.toggleFlipped}
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
          >
            {t('dual_studio.flip_board')}
          </button>
          <button
            type="button"
            onClick={session.resetBoard}
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
          >
            {t('dual_studio.reset_board')}
          </button>
          {session.activeGameId && (
            <button
              type="button"
              onClick={() =>
                navigate(
                  `/studio?gameId=${encodeURIComponent(session.activeGameId!)}`
                )
              }
              className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[11px] font-semibold text-amber-200 cursor-pointer"
            >
              {t('dual_studio.open_in_studio')}
            </button>
          )}
        </div>
      </div>

      <select
        value={session.activeGameId ?? ''}
        onChange={(e) => onSelectRecord(e.target.value)}
        className="w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-500/60"
      >
        <option value="">{t('dual_studio.select_kifu')}</option>
        {records.map((rec) => (
          <option key={rec.id} value={rec.id}>
            {rec.title} ({rec.totalPlies})
          </option>
        ))}
      </select>

      <div className="flex justify-center">
        <div className="w-full max-w-[440px]">
          <StudioShogiBoardView
            key={session.version}
            shogi={session.player.shogi}
            isFlipped={session.isFlipped}
          />
        </div>
      </div>

      <div className="flex items-center justify-center gap-2 pt-1">
        <button
          type="button"
          onClick={onGotoStart}
          disabled={session.currentPly === 0}
          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-mono font-bold text-slate-200 cursor-pointer"
        >
          |&lt;
        </button>
        <button
          type="button"
          onClick={() => onStep(-1)}
          disabled={session.currentPly === 0}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-mono font-bold text-slate-200 cursor-pointer"
        >
          &lt;
        </button>
        <span className="px-3 text-xs font-mono text-slate-300 min-w-[90px] text-center">
          {t('dual_studio.ply_counter', {
            current: session.currentPly,
            max: session.maxPly,
          })}
        </span>
        <button
          type="button"
          onClick={() => onStep(1)}
          disabled={session.currentPly >= session.maxPly}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-mono font-bold text-slate-200 cursor-pointer"
        >
          &gt;
        </button>
        <button
          type="button"
          onClick={onGotoEnd}
          disabled={session.currentPly >= session.maxPly}
          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-mono font-bold text-slate-200 cursor-pointer"
        >
          &gt;|
        </button>
      </div>
    </section>
  );
};
