/**
 * Mobile Board-Bottom 3-Way Fusion Strip & Half-Sheet (Issue #99).
 * Unifies Kifu navigation (|< < [current move] > >|) in Row 1,
 * full-width AI analysis summary in Row 2, and expandable Kifu/Analysis half-sheets
 * with matching candidate badges (最/次/3) and PV lines.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface MobileBoardFusionCandidate {
  rank: number;
  usi: string;
  japaneseMove: string;
  scoreLabel: string;
  pvText?: string;
}

export interface MobileBoardFusionStripProps {
  studioViewTier: 1 | 2 | 3;
  currentPly: number;
  totalPlies: number;
  lastMoveText: string;
  hasForks: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  kifuSteps: Array<{ kifu: string; hasForks?: boolean }>;
  bestMoveLabel: string | null;
  evalScoreLabel: string | null;
  hasThreatAlert: boolean;
  hasBlunderAlert: boolean;
  hasEndgameAlert: boolean;
  canUndo?: boolean;
  candidates: MobileBoardFusionCandidate[];
  assistSummaryNode?: React.ReactNode;
  onGoStart: () => void;
  onGoPrev: () => void;
  onGoNext: () => void;
  onGoEnd: () => void;
  onUndo?: () => void;
  onSelectPly: (ply: number) => void;
  onPlayCandidate: (usi: string) => void;
}

export const MobileBoardFusionStrip: React.FC<MobileBoardFusionStripProps> = ({
  studioViewTier,
  currentPly,
  totalPlies,
  lastMoveText,
  hasForks,
  canGoBack,
  canGoForward,
  kifuSteps,
  bestMoveLabel,
  evalScoreLabel,
  hasThreatAlert,
  hasBlunderAlert,
  hasEndgameAlert,
  canUndo = false,
  candidates,
  assistSummaryNode,
  onGoStart,
  onGoPrev,
  onGoNext,
  onGoEnd,
  onUndo,
  onSelectPly,
  onPlayCandidate,
}) => {
  const { t } = useTranslation();
  const [openSheet, setOpenSheet] = useState<'kifu' | 'analysis' | null>(null);

  if (studioViewTier === 1) {
    return null;
  }

  if (studioViewTier === 2) {
    return (
      <div className="lg:hidden w-full max-w-sm px-1.5 pt-1 shrink-0">
        <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/90 border border-slate-800 px-2.5 py-1.5 text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0 truncate text-slate-200">
            <span className="shrink-0">🤖</span>
            <span className="font-bold text-amber-300 truncate">
              {bestMoveLabel ?? t('studio.fusion.no_eval_yet')}
            </span>
            {evalScoreLabel && (
              <span className="font-mono text-[10px] text-slate-400 shrink-0">
                ({evalScoreLabel})
              </span>
            )}
          </div>
          <span className="flex items-center gap-0.5 shrink-0 text-[10px]">
            {hasThreatAlert && <span>🎯</span>}
            {hasBlunderAlert && <span>⚠️</span>}
            {hasEndgameAlert && <span>🚨</span>}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="lg:hidden w-full max-w-sm px-1.5 pt-1 space-y-1.5 shrink-0">
      {/* Row 1: Unified Kifu Navigation (|< < [current move] > >|) */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={!canGoBack}
          onClick={onGoStart}
          className="px-2 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-800 text-slate-300 text-[11px] font-mono font-bold disabled:opacity-35 shrink-0"
          aria-label="|<"
        >
          |&lt;
        </button>
        <button
          type="button"
          disabled={!canGoBack}
          onClick={onGoPrev}
          className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-800 text-slate-200 text-[11px] font-mono font-bold disabled:opacity-35 shrink-0"
          aria-label="<"
        >
          &lt;
        </button>

        <button
          type="button"
          onClick={() => setOpenSheet((prev) => (prev === 'kifu' ? null : 'kifu'))}
          className={`flex-1 min-w-0 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold truncate transition ${
            openSheet === 'kifu'
              ? 'bg-amber-500/20 border-amber-400 text-amber-200'
              : 'bg-slate-900/90 border-slate-800 text-slate-200 hover:border-slate-700'
          }`}
        >
          <span className="truncate">
            📜 {currentPly}/{totalPlies} {lastMoveText}
          </span>
          {hasForks && <span className="text-[10px] text-amber-400 shrink-0">🔀</span>}
        </button>

        <button
          type="button"
          disabled={!canGoForward}
          onClick={onGoNext}
          className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-800 text-slate-200 text-[11px] font-mono font-bold disabled:opacity-35 shrink-0"
          aria-label=">"
        >
          &gt;
        </button>
        <button
          type="button"
          disabled={!canGoForward}
          onClick={onGoEnd}
          className="px-2 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-800 text-slate-300 text-[11px] font-mono font-bold disabled:opacity-35 shrink-0"
          aria-label=">|"
        >
          &gt;|
        </button>
        {onUndo && (
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title={t('studio.tree.undo_last_move_title')}
            aria-label={t('studio.tree.undo_last_move')}
            className="px-2 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-800 text-amber-300 text-[11px] font-bold disabled:opacity-35 shrink-0"
          >
            ↩
          </button>
        )}
      </div>

      {/* Row 2: Full-width Analysis Summary Chip */}
      <button
        type="button"
        onClick={() => setOpenSheet((prev) => (prev === 'analysis' ? null : 'analysis'))}
        className={`relative w-full flex items-center justify-center gap-2 px-8 py-1.5 rounded-lg border text-[11px] font-semibold truncate transition ${
          openSheet === 'analysis'
            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
            : 'bg-slate-900/90 border-slate-800 text-slate-200 hover:border-slate-700'
        }`}
      >
        <span className="truncate">
          🤖 {bestMoveLabel ?? t('studio.fusion.no_eval_yet')}
          {evalScoreLabel ? ` (${evalScoreLabel})` : ''}
        </span>
        <span className="absolute right-2.5 flex items-center gap-1 shrink-0 text-[10px]">
          {hasThreatAlert && <span>🎯</span>}
          {hasBlunderAlert && <span>⚠️</span>}
          {hasEndgameAlert && <span>🚨</span>}
          <span className="text-slate-500">{openSheet === 'analysis' ? '▲' : '▼'}</span>
        </span>
      </button>

      {/* Expandable Half-Sheet */}
      {openSheet !== null && (
        <div className="rounded-xl bg-slate-900/95 border border-slate-700/80 shadow-xl overflow-hidden">
          <div className="flex items-center justify-between px-2 py-1 bg-slate-950/90 border-b border-slate-800 text-[11px] font-bold">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setOpenSheet('kifu')}
                className={`px-2 py-0.5 rounded ${
                  openSheet === 'kifu'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                📜 {t('studio.fusion.kifu_chip')}
              </button>
              <button
                type="button"
                onClick={() => setOpenSheet('analysis')}
                className={`px-2 py-0.5 rounded ${
                  openSheet === 'analysis'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                📊 {t('studio.fusion.analysis_chip')}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setOpenSheet(null)}
              className="px-1.5 py-0.5 rounded text-slate-400 hover:text-slate-200"
              aria-label={t('common.close', '閉じる')}
            >
              ✕
            </button>
          </div>

          {openSheet === 'kifu' && (
            <div className="max-h-40 overflow-y-auto p-1.5 space-y-0.5 text-xs font-mono">
              {kifuSteps.map((step, idx) => (
                <button
                  key={`fusion-ply-${idx}`}
                  type="button"
                  onClick={() => onSelectPly(idx)}
                  className={`w-full text-left px-2 py-1 rounded flex items-center justify-between transition ${
                    idx === currentPly
                      ? 'bg-amber-500/25 text-amber-200 font-bold'
                      : 'text-slate-300 hover:bg-slate-800/70'
                  }`}
                >
                  <span className="truncate">
                    {idx === 0 ? step.kifu : `${idx}. ${step.kifu}`}
                  </span>
                  {step.hasForks && <span className="text-[10px] text-amber-400">🔀</span>}
                </button>
              ))}
            </div>
          )}

          {openSheet === 'analysis' && (
            <div className="max-h-48 overflow-y-auto p-2 space-y-2 text-xs">
              {assistSummaryNode}
              {candidates.length > 0 && (
                <div className="space-y-1">
                  {candidates.slice(0, 3).map((cand) => {
                    const rankBadge =
                      cand.rank === 1
                        ? { label: '最', cls: 'bg-rose-500/20 border-rose-500/50 text-rose-300' }
                        : cand.rank === 2
                          ? { label: '次', cls: 'bg-amber-500/20 border-amber-500/50 text-amber-300' }
                          : { label: String(cand.rank), cls: 'bg-indigo-500/20 border-indigo-500/50 text-indigo-300' };
                    return (
                      <button
                        key={`fusion-cand-${cand.rank}-${cand.usi}`}
                        type="button"
                        onClick={() => onPlayCandidate(cand.usi)}
                        className="w-full text-left px-2 py-1.5 rounded-lg bg-slate-950/80 hover:bg-slate-800 border border-slate-800 space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`px-1.5 py-0.2 rounded border text-[10px] font-bold shrink-0 ${rankBadge.cls}`}
                            >
                              {rankBadge.label}
                            </span>
                            <span className="font-bold text-slate-200 truncate">
                              {cand.japaneseMove}
                            </span>
                          </div>
                          <span className="font-mono text-amber-300 shrink-0">
                            {cand.scoreLabel}
                          </span>
                        </div>
                        {cand.pvText && (
                          <div className="text-[10px] text-slate-400 truncate pl-6">
                            {cand.pvText}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
