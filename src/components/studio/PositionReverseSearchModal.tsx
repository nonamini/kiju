/**
 * Position Reverse Search Modal for SingleScreenStudioPage (Issue #10).
 * Finds all KifuRecords in the library containing the current board position (SFEN),
 * including transpositions converging at different ply counts, and jumps directly to the ply.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict without any (Rule 2).
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { KifuRecord } from '../../types/kifuRecord';
import { loadKifuRecords } from '../../utils/kifuRecordStorage';
import { loadTacticsItems } from '../../utils/tacticsStorage';
import {
  findMatchingTacticsNotes,
  groupPositionMatches,
} from '../../utils/positionCrossReference';
import {
  searchLibraryByPositionSfen,
  searchLibraryByPositionSfenAsync,
  SfenReverseMatch,
} from '../../utils/sfenReverseSearch';

type CrossRefTab = 'all' | 'my' | 'pro' | 'study' | 'tactics';

export interface PositionReverseSearchModalProps {
  isOpen: boolean;
  targetSfen: string;
  currentGameId?: string | null;
  onClose: () => void;
  onJumpToMatch: (record: KifuRecord, matchedPly: number) => void;
}

export const PositionReverseSearchModal: React.FC<
  PositionReverseSearchModalProps
> = ({ isOpen, targetSfen, currentGameId, onClose, onJumpToMatch }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [matches, setMatches] = useState<SfenReverseMatch[]>([]);
  const [activeTab, setActiveTab] = useState<CrossRefTab>('all');

  useEffect(() => {
    if (!isOpen || !targetSfen) {
      setMatches([]);
      return;
    }

    let cancelled = false;
    const records = loadKifuRecords();
    setMatches(searchLibraryByPositionSfen(targetSfen, records));

    void searchLibraryByPositionSfenAsync(targetSfen, records).then((all) => {
      if (!cancelled) {
        setMatches(all);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, targetSfen]);

  const grouped = useMemo(() => groupPositionMatches(matches), [matches]);

  const tacticsMatches = useMemo(() => {
    if (!isOpen || !targetSfen) return [];
    const matchedIds = new Set(matches.map((m) => m.record.id));
    return findMatchingTacticsNotes(
      targetSfen,
      loadTacticsItems(),
      matchedIds
    );
  }, [isOpen, targetSfen, matches]);

  const visibleMatches = useMemo(() => {
    if (activeTab === 'my') return grouped.myGames;
    if (activeTab === 'pro') return grouped.proGames;
    if (activeTab === 'study') return grouped.studyGames;
    return grouped.all;
  }, [activeTab, grouped]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('position_reverse_search.title')}
    >
      <div className="w-full max-w-2xl max-h-[85vh] rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-amber-300 flex items-center gap-2">
              <span>🔍</span>
              <span>{t('position_reverse_search.title')}</span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate">
              {t('position_reverse_search.match_count', { count: matches.length })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
          >
            ✕
          </button>
        </div>

        <div className="px-5 py-2 border-b border-slate-800 bg-slate-950/50 flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: t('position_reverse_search.tab_all'), count: grouped.all.length },
              { id: 'my', label: t('position_reverse_search.tab_my_games'), count: grouped.myGames.length },
              { id: 'pro', label: t('position_reverse_search.tab_pro_games'), count: grouped.proGames.length },
              { id: 'study', label: t('position_reverse_search.tab_study'), count: grouped.studyGames.length },
              { id: 'tactics', label: t('position_reverse_search.tab_tactics'), count: tacticsMatches.length },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-amber-500/20 border border-amber-500/50 text-amber-200'
                  : 'bg-slate-800/80 border border-slate-700/70 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span>{tab.label}</span>
              <span className="px-1.5 py-0.2 rounded bg-slate-900/80 text-[10px] font-mono">
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {activeTab === 'tactics' ? (
            tacticsMatches.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                {t('position_reverse_search.tactics_empty')}
              </div>
            ) : (
              tacticsMatches.map(({ item, matchedReason }) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-slate-700 transition"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-100 truncate">
                        {item.title}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/40 text-indigo-300 text-[10px] font-semibold">
                        {matchedReason === 'sfen'
                          ? t('position_reverse_search.matched_by_sfen')
                          : t('position_reverse_search.matched_by_kifu')}
                      </span>
                    </div>
                    {item.summary && (
                      <p className="text-[11px] text-slate-400 line-clamp-2">
                        {item.summary}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/tactics/${encodeURIComponent(item.id)}`);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-slate-950 font-bold text-xs transition shrink-0 cursor-pointer"
                  >
                    {t('position_reverse_search.open_tactic_note')}
                  </button>
                </div>
              ))
            )
          ) : (
            <>
              {grouped.nextMoves.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-300">
                    {t('position_reverse_search.next_moves_summary')}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {grouped.nextMoves.slice(0, 6).map((stat) => (
                      <span
                        key={stat.moveLabel}
                        className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-[11px] text-slate-200 font-mono"
                      >
                        {stat.moveLabel} ({stat.count}) ▲{stat.senteWins}/△{stat.goteWins}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {visibleMatches.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  {t('position_reverse_search.empty')}
                </div>
              ) : (
                visibleMatches.map(({ record, matchedPly, nextMoveLabel }) => {
              const isCurrent = Boolean(currentGameId && record.id === currentGameId);
              return (
                <div
                  key={`${record.id}-${matchedPly}`}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-slate-700 transition"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-100 truncate">
                        {record.title}
                      </span>
                      {isCurrent && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-semibold">
                          {t('position_reverse_search.current_game_badge')}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>
                        ▲ {record.senteName} vs △ {record.goteName}
                      </span>
                      {record.openingName && (
                        <span className="text-slate-500">· {record.openingName}</span>
                      )}
                      {record.matchDate && (
                        <span className="text-slate-500 font-mono">· {record.matchDate}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono font-semibold">
                        {t('position_reverse_search.matched_ply', { ply: matchedPly })}
                      </span>
                      {nextMoveLabel && (
                        <span className="text-sky-300">
                          {t('position_reverse_search.next_move', { move: nextMoveLabel })}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onJumpToMatch(record, matchedPly);
                      onClose();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition shrink-0"
                  >
                    {t('position_reverse_search.jump_btn')}
                  </button>
                </div>
                );
                })
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
