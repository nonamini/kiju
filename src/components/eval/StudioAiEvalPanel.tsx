/**
 * Studio AI Engine Analysis & Evaluation Panel.
 * Shows:
 * 1. Engine selector (Fairy-Stockfish, Tuyouraou 11 Mini, Tuyouraou 11 Micro)
 * 2. Live Centipawn Evaluation Bar (-2000 to +2000 advantage gauge)
 * 3. Best move and Principal Variation (PV) formatted in Japanese notation
 * 4. Step-by-step Evaluation Timeline Graph with clear zero-line & current-ply cursor
 * Follows Rule 1: strictly English code, comments, and identifiers.
 * Follows Rule 2: strict TypeScript, zero any.
 */

import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EngineId, EngineProfile, resolveEngineDisplayName } from '../../engine/engineConfig';
import { EngineSearchInfo, EngineStatus } from '../../engine/types';
import { MoveEvaluation, MultiPvCandidate } from '../../types/shogi';
import { formatEvalScore, clampEvalForChart } from '../../utils/evalChartHelper';
import { formatUsiToJapanese, UsiShogiBoardLike } from '../../utils/usiFormatter';
import { useSettings } from '../../contexts/SettingsContext';
import { buildPositionFactDossier, type PositionFactDossier } from '../../utils/positionCommentaryDossier';
import { generatePositionAiCommentary, type PositionAiCommentaryResult } from '../../utils/positionAiCommentary';
import { PositionAiCommentaryModal } from './PositionAiCommentaryModal';
import type { Shogi } from 'shogi.js';

export interface StudioAiEvalPanelProps {
  status: EngineStatus;
  isReady: boolean;
  isSearching: boolean;
  activeEngineId: EngineId;
  availableEngines: EngineProfile[];
  onSwitchEngine: (engineId: EngineId) => void;
  evaluation: MoveEvaluation | null;
  candidates?: MultiPvCandidate[];
  multiPv?: 1 | 3;
  onMultiPvChange?: (n: 1 | 3) => void;
  currentInfo: EngineSearchInfo | null;
  evalHistory: Map<number, MoveEvaluation>;
  localEvalHistory?: Map<number, MoveEvaluation>;
  evalSourceView?: 'cloud' | 'local';
  onChangeEvalSourceView?: (view: 'cloud' | 'local') => void;
  currentPly: number;
  totalPlies: number;
  currentTurn: 0 | 1;
  shogiInstance?: UsiShogiBoardLike;
  onAnalyzeCurrent: (depth?: number) => void;
  onBatchAnalyzeGame?: (forceRestart?: boolean, depth?: number) => void;
  batchProgress?: { current: number; total: number } | { currentPly: number; totalPlies: number } | null;
  onSelectPly?: (ply: number) => void;
  onPlayRecommendedMove?: (usi: string) => void;
  onOpenMatchReview?: () => void;
  onOpenFiveMinReview?: () => void;
  showFutureMoves?: boolean;
  showEval?: boolean;
  showBestMove?: boolean;
  showCandidates?: boolean;
  onToggleFutureMoves?: () => void;
  onToggleEval?: () => void;
  onToggleBestMove?: () => void;
  onToggleCandidates?: () => void;
  onAppendMoveComment?: (text: string) => void;
  className?: string;
}

export const StudioAiEvalPanel: React.FC<StudioAiEvalPanelProps> = ({
  isReady,
  isSearching,
  activeEngineId,
  availableEngines,
  onSwitchEngine,
  evaluation,
  candidates = [],
  multiPv = 3,
  onMultiPvChange,
  currentInfo,
  evalHistory,
  localEvalHistory,
  evalSourceView = 'cloud',
  onChangeEvalSourceView,
  currentPly,
  totalPlies,
  currentTurn,
  shogiInstance,
  onAnalyzeCurrent,
  onBatchAnalyzeGame,
  batchProgress,
  onSelectPly,
  onPlayRecommendedMove,
  onOpenMatchReview,
  onOpenFiveMinReview,
  showFutureMoves = true,
  showEval = true,
  showBestMove = true,
  showCandidates = true,
  onToggleFutureMoves,
  onToggleEval,
  onToggleBestMove,
  onToggleCandidates,
  onAppendMoveComment,
  className = '',
}) => {
  const { t } = useTranslation();
  // Configurable depth level: initialized from app settings (#47);
  // in-context override still allowed per operation.
  const { settings } = useSettings();
  const [analysisDepth, setAnalysisDepth] = useState<number>(settings.defaultAnalysisDepth);
  const [isBreakdownOpen, setIsBreakdownOpen] = useState<boolean>(true);
  const [commentaryOpen, setCommentaryOpen] = useState<boolean>(false);
  const [commentaryLoading, setCommentaryLoading] = useState<boolean>(false);
  const [commentaryError, setCommentaryError] = useState<string | null>(null);
  const [commentaryDossier, setCommentaryDossier] = useState<PositionFactDossier | null>(null);
  const [commentaryResult, setCommentaryResult] = useState<PositionAiCommentaryResult | null>(null);
  const commentaryCacheRef = useRef<
    Map<string, { dossier: PositionFactDossier; result: PositionAiCommentaryResult }>
  >(new Map());

  const handleOpenAiCommentary = async (forceRegenerate = false) => {
    if (!shogiInstance) return;
    const sfen = (shogiInstance as Shogi).toSFENString();
    setCommentaryOpen(true);
    setCommentaryError(null);

    const cached = commentaryCacheRef.current.get(sfen);
    if (!forceRegenerate && cached) {
      setCommentaryDossier(cached.dossier);
      setCommentaryResult(cached.result);
      setCommentaryLoading(false);
      return;
    }

    setCommentaryLoading(true);
    try {
      const dossier = buildPositionFactDossier({
        sfen,
        ply: currentPly,
        evaluation,
        candidates: effectiveCandidates,
        evalHistory,
      });
      setCommentaryDossier(dossier);
      const res = await generatePositionAiCommentary(dossier);
      commentaryCacheRef.current.set(sfen, { dossier, result: res });
      setCommentaryResult(res);
    } catch (err) {
      setCommentaryError(err instanceof Error ? err.message : String(err));
    } finally {
      setCommentaryLoading(false);
    }
  };

  // Current centipawn score directly from evaluated history or live search info
  const scoreCp = evaluation?.scoreCp ?? currentInfo?.scoreCp ?? 0;
  const isMate = evaluation?.isMate ?? currentInfo?.isMate ?? false;
  const matePly = evaluation?.matePly ?? currentInfo?.matePly;

  const rawBestMove = evaluation?.bestMove ?? currentInfo?.bestMove;
  const rawPv = evaluation?.pv ?? (currentInfo?.pv ? (Array.isArray(currentInfo.pv) ? currentInfo.pv : [currentInfo.pv]) : []);
  const activeBreakdown = evaluation?.breakdown ?? currentInfo?.breakdown;

  // Format best move and PV to Japanese notation (e.g. "▲７六歩", "△６三銀打")
  const formattedBestMove = useMemo(() => {
    if (!rawBestMove) return null;
    return formatUsiToJapanese(rawBestMove, currentTurn, shogiInstance);
  }, [rawBestMove, currentTurn, shogiInstance]);

  const formattedPvList = useMemo(() => {
    if (!rawPv || rawPv.length === 0) return [];
    let turn = currentTurn;
    return rawPv.slice(0, 6).map((mStr) => {
      const res = formatUsiToJapanese(mStr, turn, shogiInstance);
      turn = (turn === 0 ? 1 : 0) as 0 | 1;
      return res;
    });
  }, [rawPv, currentTurn, shogiInstance]);

  const effectiveCandidates = useMemo(() => {
    const rawList =
      evaluation?.candidates && evaluation.candidates.length > 0
        ? evaluation.candidates
        : candidates;
    if (!rawList || rawList.length === 0) return [];
    return [...rawList].sort((a, b) => a.multipv - b.multipv).slice(0, 3);
  }, [evaluation?.candidates, candidates]);

  // Compute percentage for visual gauge (0% Gote winning, 50% Even, 100% Sente winning)
  const clampedScore = clampEvalForChart(scoreCp, 2000);
  const senteWinPct = Math.round(50 + (clampedScore / 2000) * 50);

  // Advantage description
  const advantageText = useMemo(() => {
    if (isMate) {
      if (matePly === 0) {
        return scoreCp > 0
          ? t('studio.eval_panel.mate_gote_sente_win', '後手玉詰み（先手勝ち）')
          : t('studio.eval_panel.mate_sente_gote_win', '先手玉詰み（後手勝ち）');
      }
      return scoreCp > 0
        ? t('studio.eval_panel.mate_in_ply_sente_win', '後手玉の詰み発見 ({{ply}}手・先手勝ち)', { ply: matePly })
        : t('studio.eval_panel.mate_in_ply_gote_win', '先手玉の詰み発見 ({{ply}}手・後手勝ち)', { ply: matePly });
    }
    if (scoreCp > 800) return t('studio.eval_panel.sente_winning', '先手勝勢');
    if (scoreCp > 300) return t('studio.eval_panel.sente_advantage_large', '先手優勢');
    if (scoreCp > 100) return t('studio.eval_panel.sente_advantage_small', '先手有利');
    if (scoreCp >= -100) return t('studio.eval_panel.even', '互角');
    if (scoreCp >= -300) return t('studio.eval_panel.gote_advantage_small', '後手有利');
    if (scoreCp >= -800) return t('studio.eval_panel.gote_advantage_large', '後手優勢');
    return t('studio.eval_panel.gote_winning', '後手勝勢');
  }, [scoreCp, isMate, matePly, t]);

  // Prepare ordered data points for evaluation chart
  const chartPoints = useMemo(() => {
    const list: Array<{ ply: number; scoreCp: number | null }> = [];
    const maxP = Math.max(totalPlies, currentPly, 1);
    for (let p = 0; p <= maxP; p++) {
      const e = evalHistory.get(p);
      list.push({
        ply: p,
        scoreCp: e ? clampEvalForChart(e.scoreCp, 1500) : null,
      });
    }
    return list;
  }, [evalHistory, totalPlies, currentPly]);

  return (
    <div className={`flex flex-col gap-3 p-3.5 bg-slate-900/90 border border-slate-800 rounded-xl text-slate-100 ${className}`}>
      
      {/* Engine Switcher & Depth Selector */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span className="text-sm shrink-0">🤖</span>
          <select
            value={activeEngineId}
            onChange={(e) => onSwitchEngine(e.target.value as EngineId)}
            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] font-semibold text-amber-300 focus:outline-none focus:border-amber-500 cursor-pointer truncate w-full"
          >
            {availableEngines.map((eng) => (
              <option key={eng.id} value={eng.id}>
                {resolveEngineDisplayName(eng, t)}
              </option>
            ))}
          </select>
          <span
            className={`flex h-2 w-2 relative shrink-0 transition-opacity ${
              isSearching ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
            aria-hidden={!isSearching}
          >
            {isSearching && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
            )}
            <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
          </span>
        </div>

        {/* Compact Depth Selector */}
        <select
          value={analysisDepth}
          onChange={(e) => setAnalysisDepth(Number(e.target.value))}
          className="bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] font-mono text-slate-300 focus:outline-none focus:border-amber-500 cursor-pointer shrink-0"
          title={t('studio.eval_panel.depth_tooltip', '解析の探索深さ（大きいほど高精度だが時間がかかります）')}
        >
            <option value={8}>{t('studio.eval_panel.depth_8', '深さ 8 (速い)')}</option>
            <option value={10}>{t('studio.eval_panel.depth_10', '深さ 10 (軽快)')}</option>
          <option value={12}>{t('studio.eval_panel.depth_12', '深さ 12 (標準)')}</option>
          <option value={16}>{t('studio.eval_panel.depth_16', '深さ 16 (深層)')}</option>
        </select>
      </div>

      {/* 4-Item Visibility Toggle Strip */}
      {(onToggleFutureMoves || onToggleEval || onToggleBestMove || onToggleCandidates) && (
        <div className="flex flex-wrap items-center gap-1 bg-slate-950/60 border border-slate-800/80 rounded-lg px-2 py-1 text-[10px]">
          <span className="text-slate-500 mr-0.5 shrink-0" title="表示切替">
            👁️
          </span>
          {onToggleFutureMoves && (
            <button
              type="button"
              onClick={onToggleFutureMoves}
              className={`px-1.5 py-0.5 rounded border font-semibold transition ${
                showFutureMoves
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-slate-300'
              }`}
            >
              {t('studio.visibility.future_moves')}
            </button>
          )}
          {onToggleEval && (
            <button
              type="button"
              onClick={onToggleEval}
              className={`px-1.5 py-0.5 rounded border font-semibold transition ${
                showEval
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                  : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-slate-300'
              }`}
            >
              {t('studio.visibility.eval_score')}
            </button>
          )}
          {onToggleBestMove && (
            <button
              type="button"
              onClick={onToggleBestMove}
              className={`px-1.5 py-0.5 rounded border font-semibold transition ${
                showBestMove
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-slate-300'
              }`}
            >
              {t('studio.visibility.best_move')}
            </button>
          )}
          {onToggleCandidates && (
            <button
              type="button"
              onClick={onToggleCandidates}
              className={`px-1.5 py-0.5 rounded border font-semibold transition ${
                showCandidates
                  ? 'bg-violet-500/20 text-violet-300 border-violet-500/40'
                  : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-slate-300'
              }`}
            >
              {t('studio.visibility.candidates')}
            </button>
          )}
        </div>
      )}

      {/* Centipawn Score & Advantage Gauge */}
      {showEval && (
        <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-sm text-slate-200">
            {formatEvalScore(scoreCp, isMate, matePly)}
          </span>
          <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
            scoreCp > 150
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              : scoreCp < -150
              ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
              : 'bg-slate-800 text-slate-300'
          }`}>
            {advantageText}
          </span>
        </div>

        {/* Two-sided Progress Bar: Black (Left) vs White (Right) */}
        <div className="w-full h-3 bg-slate-950 rounded-full overflow-hidden flex border border-slate-700/60 shadow-inner">
          <div
            className={`h-full transition-all duration-300 ${
              senteWinPct >= 100
                ? 'bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-200'
                : 'bg-gradient-to-r from-amber-600 to-amber-400'
            }`}
            style={{ width: `${senteWinPct}%` }}
            title={t('studio.eval_panel.sente_win_pct_title', '先手: {{pct}}%', { pct: senteWinPct })}
          />
          <div
            className={`h-full transition-all duration-300 ${
              senteWinPct <= 0
                ? 'bg-gradient-to-r from-blue-600 via-blue-500 to-sky-300'
                : 'bg-gradient-to-r from-slate-700 to-slate-800'
            }`}
            style={{ width: `${100 - senteWinPct}%` }}
            title={t('studio.eval_panel.gote_win_pct_title', '後手: {{pct}}%', { pct: 100 - senteWinPct })}
          />
        </div>
        <div className="flex justify-between text-[10px] font-semibold px-0.5">
          <span className={senteWinPct > 50 ? 'text-amber-400 font-bold' : 'text-slate-500'}>
            {t('studio.eval_panel.sente_label_with_pct', '▲ 先手 {{pct}}%', { pct: senteWinPct })}
          </span>
          <span className="text-slate-500">50:50</span>
          <span className={senteWinPct < 50 ? 'text-blue-400 font-bold' : 'text-slate-500'}>
            {t('studio.eval_panel.gote_label_with_pct', '後手 {{pct}}% △', { pct: 100 - senteWinPct })}
          </span>
        </div>
        </div>
      )}

      {/* DennoKiju-Type0 Explainable AI Breakdown & Fluctuation Card */}
      {showEval && activeBreakdown && (
        <div className="bg-slate-950/75 border border-slate-800/90 rounded-lg px-2.5 py-2 space-y-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => setIsBreakdownOpen((prev) => !prev)}
              className="flex items-center gap-1 text-[11px] font-bold text-slate-200 hover:text-amber-300 transition min-h-[28px]"
            >
              <span>🧠</span>
              <span>{t('studio.eval_panel.kiju_breakdown.title')}</span>
              <span className="text-[10px] text-slate-400">{isBreakdownOpen ? '▾' : '▸'}</span>
            </button>
            <div className="flex items-center gap-1 text-[10px] font-semibold">
              <span
                className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30"
                title={t('studio.eval_panel.kiju_breakdown.uncertainty')}
              >
                {t('studio.eval_panel.kiju_breakdown.uncertainty')}{' '}
                {t('studio.eval_panel.kiju_breakdown.uncertainty_val', { cp: activeBreakdown.uncertainty })}
              </span>
              <span
                className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                title={t('studio.eval_panel.kiju_breakdown.ease')}
              >
                {t('studio.eval_panel.kiju_breakdown.ease')}{' '}
                {t('studio.eval_panel.kiju_breakdown.ease_val', { val: activeBreakdown.ease })}
              </span>
              {typeof activeBreakdown.difficulty === 'number' && (
                <span
                  className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30"
                  title={t('studio.eval_panel.kiju_breakdown.difficulty')}
                >
                  {t('studio.eval_panel.kiju_breakdown.difficulty')}{' '}
                  {t('studio.eval_panel.kiju_breakdown.difficulty_val', { val: activeBreakdown.difficulty })}
                </span>
              )}
            </div>
          </div>

          {typeof activeBreakdown.ciLo === 'number' && typeof activeBreakdown.ciHi === 'number' && (
            <div className="flex items-center justify-between text-[10px] px-1.5 py-1 rounded bg-slate-900/90 border border-slate-800/80">
              <span className="text-slate-400">
                {t('studio.eval_panel.kiju_breakdown.confidence_interval')}
              </span>
              <span className="font-mono font-semibold text-indigo-300">
                [{activeBreakdown.ciLo > 0 ? `+${activeBreakdown.ciLo}` : activeBreakdown.ciLo} ..{' '}
                {activeBreakdown.ciHi > 0 ? `+${activeBreakdown.ciHi}` : activeBreakdown.ciHi}] cp
              </span>
            </div>
          )}

          {isBreakdownOpen && (
            <div className="grid grid-cols-2 gap-x-2.5 gap-y-1 pt-0.5">
              {(
                [
                  ['material', activeBreakdown.material],
                  ['king_safety', activeBreakdown.kingSafety],
                  ['attack', activeBreakdown.attack],
                  ['mobility', activeBreakdown.mobility],
                  ['connectivity', activeBreakdown.connectivity],
                  ['positional', activeBreakdown.positional],
                ] as const
              ).map(([axisKey, val]) => {
                const clamped = Math.max(-600, Math.min(600, val));
                const widthPct = Math.round((Math.abs(clamped) / 600) * 50);
                const isSente = val > 0;
                const isGote = val < 0;
                const signed = val > 0 ? `+${val}` : `${val}`;
                return (
                  <div key={axisKey} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-400">
                        {t(`studio.eval_panel.kiju_breakdown.${axisKey}`)}
                      </span>
                      <span
                        className={`font-mono font-bold ${
                          isSente ? 'text-amber-300' : isGote ? 'text-sky-300' : 'text-slate-400'
                        }`}
                      >
                        {signed}
                      </span>
                    </div>
                    <div className="relative h-1.5 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                      <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-700" />
                      {isSente && (
                        <div
                          className="absolute left-1/2 top-0 bottom-0 bg-amber-400/80 rounded-r-full"
                          style={{ width: `${widthPct}%` }}
                        />
                      )}
                      {isGote && (
                        <div
                          className="absolute right-1/2 top-0 bottom-0 bg-sky-400/80 rounded-l-full"
                          style={{ width: `${widthPct}%` }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* AI Recommendation in Japanese Notation */}
      <div className="bg-slate-950/70 border border-slate-800/80 rounded-lg p-2.5 space-y-1.5 text-xs">
        {showBestMove && (
          <>
            <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] text-slate-400 font-semibold">{t('studio.eval_panel.recommended_move_label', 'AI 推奨手:')}</span>
            {onMultiPvChange && (
              <div
                className="inline-flex rounded border border-slate-700 bg-slate-950 p-0.5 text-[10px] font-bold shrink-0"
                title={t('studio.eval_panel.multipv_tooltip')}
              >
                {([1, 3] as const).map((pvCount) => (
                  <button
                    key={pvCount}
                    type="button"
                    onClick={() => onMultiPvChange(pvCount)}
                    className={`px-1.5 py-0.5 rounded transition leading-none ${
                      multiPv === pvCount
                        ? 'bg-amber-500/25 text-amber-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {pvCount}
                  </button>
                ))}
              </div>
            )}
          </div>
          {formattedBestMove ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => rawBestMove && onPlayRecommendedMove?.(rawBestMove)}
                disabled={!onPlayRecommendedMove || isSearching || Boolean(batchProgress)}
                className="font-bold text-amber-300 hover:text-amber-200 hover:underline cursor-pointer text-sm flex items-center gap-1 group transition"
                title={t('studio.eval_panel.play_recommendation_title', 'クリックしてこの推奨手を盤面に反映')}
              >
                <span>{formattedBestMove}</span>
                <span className="text-[10px] opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition">▶</span>
              </button>
            </div>
          ) : (
            <span className="text-slate-500 text-[11px]">{t('studio.eval_panel.analyzing', '解析中...')}</span>
          )}
        </div>

        {formattedPvList.length > 0 && (
          <div className="space-y-0.5">
            <span className="text-[10px] text-slate-500">{t('studio.eval_panel.pv_label', '読み筋:')}</span>
            <div className="text-[11px] text-slate-300 bg-slate-900/90 rounded px-2 py-1 flex flex-wrap gap-x-2 gap-y-0.5 leading-relaxed font-sans">
              {formattedPvList.map((pvMove, idx) => (
                <span key={`${pvMove}-${idx}`} className="hover:text-amber-300 transition">
                  {pvMove}
                </span>
              ))}
            </div>
          </div>
        )}
          </>
        )}

        {showCandidates && multiPv === 3 && effectiveCandidates.length > 1 && (
          <div className="space-y-1 pt-0.5">
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span>
                {!evaluation?.candidates?.length && evalSourceView === 'cloud'
                  ? t('studio.eval_panel.candidates_title_local')
                  : t('studio.eval_panel.candidates_title')}
              </span>
              <span>{t('studio.eval_panel.candidate_score_header')}</span>
            </div>
            <div className="space-y-1">
              {effectiveCandidates.map((cand, idx) => {
                const rank = cand.multipv >= 1 ? cand.multipv : idx + 1;
                const badgeText =
                  rank === 1
                    ? t('studio.view_tier.arrow_best', '最')
                    : rank === 2
                      ? t('studio.view_tier.arrow_second', '次')
                      : String(rank);
                const badgeColorClass =
                  rank === 1
                    ? 'bg-rose-500/25 text-rose-300 border-rose-500/50'
                    : rank === 2
                      ? 'bg-amber-500/25 text-amber-300 border-amber-500/50'
                      : 'bg-violet-500/25 text-violet-300 border-violet-500/50';
                const moveLabel = formatUsiToJapanese(cand.usi, currentTurn, shogiInstance);
                return (
                  <button
                    key={`${rank}-${cand.usi}`}
                    type="button"
                    disabled={!onPlayRecommendedMove || isSearching || Boolean(batchProgress)}
                    onClick={() => onPlayRecommendedMove?.(cand.usi)}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded bg-slate-900/90 hover:bg-slate-800 border border-slate-800/90 disabled:opacity-60 text-[11px] transition text-left"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`inline-flex items-center justify-center w-4 h-4 rounded text-[9px] font-black border shrink-0 ${badgeColorClass}`}
                      >
                        {badgeText}
                      </span>
                      <span className="font-semibold text-slate-100 truncate">
                        {moveLabel}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">
                      {formatEvalScore(cand.scoreCp, cand.isMate, cand.matePly)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Action Buttons: Clean 2-row layout */}
        <div className="space-y-1.5 pt-1">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => onAnalyzeCurrent(analysisDepth)}
              disabled={!isReady || isSearching || Boolean(batchProgress)}
              className="flex-1 py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 font-semibold text-xs transition flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap"
            >
              <span>{isSearching && !batchProgress ? '⏳' : '🔍'}</span>
              <span>{isSearching && !batchProgress ? t('studio.eval_panel.searching_label', '思考中...') : t('studio.eval_panel.analyze_current_btn', '現局面解析')}</span>
            </button>

            {onBatchAnalyzeGame && (
              evalHistory.size > 0 && !batchProgress ? (
                <div className="flex gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onBatchAnalyzeGame(false, analysisDepth)}
                    disabled={!isReady || isSearching}
                    className="py-1.5 px-2.5 rounded-lg bg-amber-600/30 hover:bg-amber-600/50 border border-amber-500/40 disabled:opacity-50 text-amber-200 font-semibold text-xs transition flex items-center justify-center gap-1 whitespace-nowrap"
                    title={t('studio.eval_panel.batch_continue_title', '未解析の手数を追加解析')}
                  >
                    <span>⚡ {t('studio.eval_panel.batch_continue_btn', '続き')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onBatchAnalyzeGame(true, analysisDepth)}
                    disabled={!isReady || isSearching}
                    className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-rose-900/40 border border-slate-700 hover:border-rose-500/40 disabled:opacity-50 text-slate-300 hover:text-rose-200 font-semibold text-xs transition flex items-center justify-center gap-1 whitespace-nowrap"
                    title={t('studio.eval_panel.batch_restart_title', '最初から全手を再解析')}
                  >
                    <span>🔄 {t('studio.eval_panel.batch_restart_btn', '最初から')}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onBatchAnalyzeGame(false, analysisDepth)}
                  disabled={!isReady || isSearching || Boolean(batchProgress)}
                  className="py-1.5 px-3 rounded-lg bg-amber-600/30 hover:bg-amber-600/50 border border-amber-500/40 disabled:opacity-50 text-amber-200 font-semibold text-xs transition flex items-center justify-center gap-1 shrink-0 whitespace-nowrap"
                >
                  <span>
                    {batchProgress
                      ? `⚡ ${'currentPly' in batchProgress ? batchProgress.currentPly : batchProgress.current}/${'totalPlies' in batchProgress ? batchProgress.totalPlies : batchProgress.total}`
                      : `⚡ ${t('studio.eval_panel.batch_all_btn', '１局全解析')}`}
                  </span>
                </button>
              )
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleOpenAiCommentary()}
            disabled={!shogiInstance || Boolean(batchProgress)}
            className="w-full py-1.5 px-3 rounded-lg bg-indigo-600/35 hover:bg-indigo-600/55 border border-indigo-500/40 disabled:opacity-50 text-indigo-200 font-semibold text-xs transition flex items-center justify-center gap-1.5 whitespace-nowrap"
            title={t('studio.eval_panel.ai_commentary.btn_title')}
          >
            <span>💬</span>
            <span>{t('studio.eval_panel.ai_commentary.btn')}</span>
          </button>
        </div>
      </div>

      {/* Evaluation Trend Chart with Clear Baseline & Cursor */}
      {showEval && (() => {
        const displayedAnalyzedCount =
          evalSourceView === 'local' ? (localEvalHistory?.size ?? 0) : evalHistory.size;
        const activePlyEval =
          evalSourceView === 'local' ? localEvalHistory?.get(currentPly) : evalHistory.get(currentPly);
        return (
        <div className="space-y-1 pt-1 border-t border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span>{t('studio.eval_panel.trend_chart_title', '形勢推移')}</span>
            <span className="text-[10px] text-slate-500 font-mono">
              {t('studio.eval_panel.analyzed_plies_count', '({{count}}手解析済)', { count: displayedAnalyzedCount })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {onChangeEvalSourceView && (localEvalHistory?.size ?? 0) > 0 && (
              <div className="inline-flex rounded bg-slate-900 border border-slate-700 p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => onChangeEvalSourceView('cloud')}
                  className={`px-1.5 py-0.5 rounded transition whitespace-nowrap ${
                    evalSourceView === 'cloud' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  ☁️ {t('studio.eval_panel.source_cloud', 'クラウド')}
                </button>
                <button
                  type="button"
                  onClick={() => onChangeEvalSourceView('local')}
                  className={`px-1.5 py-0.5 rounded transition whitespace-nowrap ${
                    evalSourceView === 'local' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  💻 {t('studio.eval_panel.source_local', 'ローカル')}
                </button>
              </div>
            )}

              {onOpenMatchReview && evalHistory.size >= 2 && (
            <button
              type="button"
              onClick={onOpenMatchReview}
              className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[10px] font-bold transition flex items-center gap-1 shadow-sm whitespace-nowrap"
              title={t('studio.eval_panel.match_review_title', '１局全体の形勢グラフと悪手・疑問手を詳細レビュー')}
            >
              <span>📊</span>
              <span>{t('studio.eval_panel.match_review_btn', '悪手レビュー')}</span>
            </button>
            )}
              {onOpenFiveMinReview && evalHistory.size > 0 && (
            <button
              type="button"
              onClick={onOpenFiveMinReview}
              className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 text-[10px] font-bold transition flex items-center gap-1 shadow-sm whitespace-nowrap"
              title={t('five_min_review.open_title')}
            >
              <span>⏱️</span>
              <span>{t('five_min_review.open_btn')}</span>
            </button>
            )}
          </div>
        </div>

        {/* Clear SVG Line Chart */}
        <div className="h-20 w-full bg-slate-950/90 rounded-lg border border-slate-800 flex flex-col justify-between p-1.5 relative overflow-hidden">
          {/* Y-axis labels */}
          <div className="absolute right-1.5 top-1 text-[8px] text-amber-400/80 font-mono pointer-events-none">
            {t('studio.eval_panel.axis_plus_1500', '+1500 先手')}
          </div>
          <div className="absolute right-1.5 bottom-1 text-[8px] text-blue-400/80 font-mono pointer-events-none">
            {t('studio.eval_panel.axis_minus_1500', '-1500 後手')}
          </div>

          <svg
            className="w-full h-full cursor-crosshair"
            viewBox={`0 0 ${Math.max(totalPlies, 1)} 100`}
            preserveAspectRatio="none"
            onClick={(e) => {
              if (!onSelectPly) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const clickX = e.clientX - rect.left;
              const ratio = Math.max(0, Math.min(1, clickX / rect.width));
              const targetPly = Math.round(ratio * totalPlies);
              onSelectPly(targetPly);
            }}
          >
            {/* Zero midline (50% Y = 50) */}
            <line x1="0" y1="50" x2={totalPlies} y2="50" stroke="#475569" strokeWidth="0.8" strokeDasharray="2,2" />

            {/* Evaluated area fill / polyline */}
            {(() => {
              const points = chartPoints
                .filter((p) => p.scoreCp !== null)
                .map((p) => {
                  // Y: 0 score = 50. +1500 score = 5. -1500 score = 95.
                  const y = 50 - ((p.scoreCp as number) / 1500) * 45;
                  return `${p.ply},${y}`;
                });

              if (points.length < 2) return null;

              return (
                <polyline
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={evalSourceView === 'local' ? '1.2' : '1.8'}
                  strokeDasharray={evalSourceView === 'local' ? '2,2' : undefined}
                  strokeOpacity={evalSourceView === 'local' ? '0.35' : '1'}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={points.join(' ')}
                />
              );
            })()}

            {/* Local Spot / Batch Evaluation Overlay (Cyan) */}
            {localEvalHistory && localEvalHistory.size > 0 && (() => {
              const localPts: Array<{ ply: number; y: number }> = [];
              for (let p = 0; p <= totalPlies; p++) {
                const le = localEvalHistory.get(p);
                if (le) {
                  const clamped = clampEvalForChart(le.scoreCp, 1500);
                  const y = 50 - (clamped / 1500) * 45;
                  localPts.push({ ply: p, y });
                }
              }
              const isLocalPrimary = evalSourceView === 'local';
              return (
                <>
                  {localPts.length >= 2 && (
                    <polyline
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth={isLocalPrimary ? '1.8' : '1.3'}
                      strokeDasharray={isLocalPrimary ? undefined : '2,1.5'}
                      strokeOpacity={isLocalPrimary ? '1' : '0.65'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={localPts.map((pt) => `${pt.ply},${pt.y}`).join(' ')}
                    />
                  )}
                  {localPts.length < 15 && localPts.map((pt) => (
                    <circle
                      key={`local-pt-${pt.ply}`}
                      cx={pt.ply}
                      cy={pt.y}
                      r="1.6"
                      fill="#38bdf8"
                    />
                  ))}
                </>
              );
            })()}

            {/* Current Ply Cursor Line */}
            <line
              x1={currentPly}
              y1="0"
              x2={currentPly}
              y2="100"
              stroke="#38bdf8"
              strokeWidth="1.5"
            />
            {/* Current Ply Head Dot */}
            <circle
              cx={currentPly}
              cy={
                activePlyEval
                  ? 50 - (clampEvalForChart(activePlyEval.scoreCp, 1500) / 1500) * 45
                  : 50
              }
              r="2.5"
              fill={evalSourceView === 'local' ? '#38bdf8' : '#f59e0b'}
              stroke="#0f172a"
              strokeWidth="1"
            />
          </svg>
        </div>
        </div>
        );
      })()}
      <PositionAiCommentaryModal
        isOpen={commentaryOpen}
        onClose={() => setCommentaryOpen(false)}
        isLoading={commentaryLoading}
        error={commentaryError}
        dossier={commentaryDossier}
        result={commentaryResult}
        onRegenerate={() => void handleOpenAiCommentary(true)}
        onSaveComment={onAppendMoveComment}
      />
    </div>
  );
};
