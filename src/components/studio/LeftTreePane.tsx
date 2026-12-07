/**
 * Left Tree & Move List Pane Component for SingleScreenStudioPage.
 * Pure UI extraction from SingleScreenStudioPage with zero logic changes.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { ForkPointer } from 'json-kifu-format';
import { MatchMoveEntry } from '../../hooks/useMatchSession';
import { StudioRightMode } from './RightModePanel';

export interface LeftTreeKifuStep {
  kifu: string;
  forks?: string[];
  comments?: string[];
}

export interface LeftTreePaneProps {
  isMobileVisible: boolean;
  isDesktopCollapsed?: boolean;
  isPositionEditMode: boolean;
  isMatchActive: boolean;
  activeMode: StudioRightMode;
  showStudyFutureMoves: boolean;
  isTreeEditMode: boolean;
  currentPly: number;
  totalPlies: number;
  forkPointers: ForkPointer[];
  isMainlineProtected: boolean;
  matchMovesList: MatchMoveEntry[];
  kifuSteps: LeftTreeKifuStep[];
  activePlyRef: React.RefObject<HTMLButtonElement>;
  onToggleTreeEditMode: () => void;
  onReturnToMainline: () => void;
  onSelectPly: (ply: number) => void;
  onSelectFork: (ply: number, forkIdx: number) => void;
  onDeleteFork: (ply: number, forkIdx: number, forkMoveStr: string) => void;
  onPruneSubsequentMoves: (ply: number) => void;
}

/** Left sidebar rendering the kifu move list, variation forks, or active match move log. */
export const LeftTreePane: React.FC<LeftTreePaneProps> = ({
  isMobileVisible,
  isDesktopCollapsed = false,
  isPositionEditMode,
  isMatchActive,
  activeMode,
  showStudyFutureMoves,
  isTreeEditMode,
  currentPly,
  totalPlies,
  forkPointers,
  isMainlineProtected,
  matchMovesList,
  kifuSteps,
  activePlyRef,
  onToggleTreeEditMode,
  onReturnToMainline,
  onSelectPly,
  onSelectFork,
  onDeleteFork,
  onPruneSubsequentMoves,
}) => {
  const { t } = useTranslation();

  return (
    <aside
      className={`w-full lg:w-[280px] bg-slate-900/90 lg:bg-slate-900/70 border-r border-slate-800 flex flex-col shrink-0 transition-opacity ${
        isMobileVisible ? 'flex flex-1 z-20' : isDesktopCollapsed ? 'hidden' : 'hidden lg:flex'
      } ${isPositionEditMode ? 'opacity-40 pointer-events-none select-none' : ''}`}
    >
      <div className="p-2.5 border-b border-slate-800 font-bold text-xs text-amber-300/90 flex justify-between items-center gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="truncate">
            {isMatchActive ? '⚔️ ' + t('studio.match.title') : t('studio.kifu_tree')}
          </span>
          {!isMatchActive &&
            (forkPointers.length > 0 ? (
              <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 whitespace-nowrap shrink-0">
                {t('studio.tree.variation')} ({t('studio.tree.depth', { depth: forkPointers.length })})
              </span>
            ) : (
              <>
                <span className="px-1.5 py-0.5 text-[10px] rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 whitespace-nowrap shrink-0">
                  {t('studio.tree.main_trunk')}
                </span>
                {isMainlineProtected && (
                  <span
                    className="px-1.5 py-0.5 text-[10px] rounded bg-sky-500/15 text-sky-300 border border-sky-500/40 whitespace-nowrap shrink-0 flex items-center gap-0.5"
                    title={t('studio.tree.mainline_protected_tooltip')}
                  >
                    <span>🛡️</span>
                    <span>{t('studio.tree.mainline_protected_badge')}</span>
                  </span>
                )}
              </>
            ))}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {!isMatchActive && totalPlies > 0 && (
            <button
              type="button"
              onClick={onToggleTreeEditMode}
              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition flex items-center justify-center whitespace-nowrap shrink-0 ${
                isTreeEditMode
                  ? 'bg-rose-950/80 text-rose-300 border-rose-500/70 shadow-sm animate-pulse'
                  : 'bg-slate-800 text-slate-400 hover:text-slate-200 border-slate-700 hover:bg-slate-750'
              }`}
              aria-label={
                isTreeEditMode
                  ? t('studio.tree.edit_mode_active', '手順編集・削除モードを終了')
                  : t('studio.tree.edit_mode_toggle', '手順編集・削除モード（不要な手や分岐を削除）')
              }
              title={
                isTreeEditMode
                  ? t('studio.tree.edit_mode_active', '手順編集・削除モードを終了')
                  : t('studio.tree.edit_mode_toggle', '手順編集・削除モード（不要な手や分岐を削除）')
              }
            >
              <span>{isTreeEditMode ? '🛑' : '✂️'}</span>
            </button>
          )}
          <span className="font-mono text-slate-400 text-[11px] whitespace-nowrap shrink-0">
            {`${currentPly}/${totalPlies}`}
          </span>
        </div>
      </div>

      {/* If Match is active, hide future study moves to avoid spoiler, show only match history */}
      {isMatchActive ? (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2.5 bg-amber-950/20 border-b border-amber-900/30 text-[11px] text-amber-300/80">
            <span>🔒 {t('studio.match.tree_hidden_during_match')}</span>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1 font-mono text-xs">
            <div className="text-[11px] text-slate-400 font-bold px-1 mb-1">
              {t('studio.match.match_moves_record', { count: matchMovesList.length })}
            </div>
            {matchMovesList.map((m, idx) => (
              <div
                key={`match-move-${idx}`}
                className="px-2 py-1 rounded bg-slate-800/60 border border-slate-700/50 flex items-center justify-between text-slate-200"
              >
                <span className="text-slate-400 text-[11px]">
                  {m.ply}
                  {t('studio.position_summary.last_move', { move: '' }).includes('手')
                    ? '手目:'
                    : ' ply:'}
                </span>
                <span className="font-bold text-amber-300">{m.moveText}</span>
              </div>
            ))}
            {matchMovesList.length === 0 && (
              <div className="text-center py-6 text-slate-500 italic text-[11px]">
                {t('studio.match.no_moves_recorded', '着手するとここに対局譜が記録されます')}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Breadcrumb if inside variation */}
          {forkPointers.length > 0 && (
            <div className="px-3 py-1.5 bg-amber-950/30 border-b border-amber-900/40 flex items-center justify-between text-[11px]">
              <span className="text-amber-300/80 truncate">
                {t('studio.tree.current_branch')}:
                {forkPointers.map((fp) => ` ${fp.te}手目`).join(' ➔ ')}
              </span>
              <button
                type="button"
                onClick={onReturnToMainline}
                className="px-2 py-0.5 rounded bg-amber-600/30 hover:bg-amber-600/50 text-amber-200 border border-amber-500/40 text-[10px] transition shrink-0 ml-1"
                title={t('studio.tree.return_to_main')}
              >
                ↩ {t('studio.tree.return_to_main')}
              </button>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5 font-mono text-xs">
            {(activeMode === 'SHOGI_TRACE' || activeMode === 'QUIZ') && (
              <div className="p-2 mb-1.5 rounded bg-amber-950/30 border border-amber-900/40 text-[11px] text-amber-300/90">
                🔒 {t('studio.trace.hidden_ahead', '特訓中は先の手順を非表示にしています')}
              </div>
            )}
            {activeMode === 'STUDY' && !showStudyFutureMoves && (
              <div className="p-2 mb-1.5 rounded bg-slate-800/70 border border-slate-700 text-[11px] text-slate-300">
                🙈 {t('studio.visibility.hidden_future_study')}
              </div>
            )}
            {kifuSteps.slice(1).map((step, idx) => {
              const ply = idx + 1;
              if (
                (activeMode === 'SHOGI_TRACE' ||
                  activeMode === 'QUIZ' ||
                  (activeMode === 'STUDY' && !showStudyFutureMoves)) &&
                ply > currentPly
              ) {
                return null;
              }
              const isSelected = ply === currentPly;
              const isForkOrigin = forkPointers.some((fp) => fp.te === ply);

              return (
                <div key={`ply-${ply}`} className="space-y-1">
                  <button
                    ref={isSelected ? activePlyRef : undefined}
                    type="button"
                    onClick={() => onSelectPly(ply)}
                    className={`w-full text-left px-2.5 py-1.5 rounded flex items-center justify-between transition-colors ${
                      isSelected
                        ? 'bg-amber-500/20 text-amber-300 font-bold border-l-2 border-amber-400'
                        : isForkOrigin
                          ? 'bg-indigo-950/40 text-indigo-300 border-l-2 border-indigo-400'
                          : 'hover:bg-slate-800/60 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="text-slate-500 text-[11px] w-5 text-right">{ply}.</span>
                      <span className="truncate">{step.kifu}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 ml-1">
                      {step.forks && step.forks.length > 0 && (
                        <span
                          className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30"
                          title={t('studio.tree.branch_count', { count: step.forks.length })}
                        >
                          +{step.forks.length}
                        </span>
                      )}
                      {step.comments && step.comments.length > 0 && (
                        <span className="text-[10px] text-slate-400" title={step.comments.join('\n')}>
                          💬
                        </span>
                      )}
                    </div>
                  </button>

                  {/* Fork Variation Buttons */}
                  {step.forks && step.forks.length > 0 && isSelected && (
                    <div className="ml-3 pl-2 pr-1 py-1.5 space-y-1 bg-slate-950/70 rounded-r border-l-2 border-amber-500 text-[11px]">
                      <div className="text-[10px] text-amber-400/90 font-semibold flex items-center justify-between">
                        <span>{t('studio.tree.fork_at', { ply })}</span>
                      </div>
                      {step.forks.map((forkMoveStr, forkIdx) => (
                        <div key={`fork-${ply}-${forkIdx}`} className="flex items-center gap-1 group">
                          <button
                            type="button"
                            onClick={() => onSelectFork(ply, forkIdx)}
                            className="flex-1 text-left px-2 py-1 rounded bg-slate-800 hover:bg-amber-600/30 text-slate-300 hover:text-amber-200 transition flex items-center justify-between"
                          >
                            <span className="font-semibold">↳ {forkMoveStr}</span>
                            <span className="text-[10px] text-slate-500 group-hover:text-amber-400">
                              {t('studio.tree.select_fork', '選択 ➔')}
                            </span>
                          </button>
                          {isTreeEditMode && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteFork(ply, forkIdx, forkMoveStr);
                              }}
                              className="px-1.5 py-1 rounded bg-rose-950/80 hover:bg-rose-900 border border-rose-700/60 text-rose-300 hover:text-white text-[10px] transition"
                              title={t('studio.tree.delete_fork')}
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Prune subsequent moves action button when selected, has future moves, AND edit mode is active */}
                  {isSelected && ply < totalPlies && !isMatchActive && isTreeEditMode && (
                    <div className="ml-3 pl-2 py-0.5">
                      <button
                        type="button"
                        onClick={() => onPruneSubsequentMoves(ply)}
                        className="px-2 py-0.5 rounded bg-rose-950/60 hover:bg-rose-900/80 border border-rose-800/80 hover:border-rose-600 text-rose-200 text-[10px] font-medium transition flex items-center gap-1 shadow-sm"
                        title={t('studio.tree.prune_subsequent')}
                      >
                        <span>✂️</span>
                        <span>{t('studio.tree.prune_subsequent')}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
};
