/**
 * Resignation Mate Verification Mode Panel for Studio Right Pane.
 * Pure UI extraction from SingleScreenStudioPage with zero logic changes.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Shogi } from 'shogi.js';
import { SpotAnalysisRecord } from '../../../services/spotAnalysisSync';
import { formatUsiToJapanese } from '../../../utils/usiFormatter';

export interface ResignMateAnalysisResult {
  sfen: string;
  isMate: boolean;
  matePly?: number;
  scoreCp: number;
  pv: string[];
  depth: number;
}

export interface ResignMateModePanelProps {
  totalPlies: number;
  isResignMateAnalyzing: boolean;
  hasUserUid: boolean;
  activeSpotMate: SpotAnalysisRecord | null;
  isQueuingSpot: boolean;
  resignMateResult: ResignMateAnalysisResult | null;
  shogi: Shogi;
  onJumpToFinalPly: () => void;
  onAnalyzeResignMate: () => void;
  onQueueSpotMate: () => void;
  onReplayResignMatePv: (pv: string[]) => void;
  onAdoptResignMateAsStudy: () => void;
}

/** Right-pane resignation mate analysis view and cloud spot verification controls. */
export const ResignMateModePanel: React.FC<ResignMateModePanelProps> = ({
  totalPlies,
  isResignMateAnalyzing,
  hasUserUid,
  activeSpotMate,
  isQueuingSpot,
  resignMateResult,
  shogi,
  onJumpToFinalPly,
  onAnalyzeResignMate,
  onQueueSpotMate,
  onReplayResignMatePv,
  onAdoptResignMateAsStudy,
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-3">
      <h3 className="text-xs font-bold text-slate-400">{t('studio.resign_mate.title')}</h3>
      <p className="text-xs text-slate-400 leading-relaxed">
        {t('studio.resign_mate.desc')}
      </p>

      <button
        type="button"
        onClick={onJumpToFinalPly}
        className="w-full py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-xs font-bold text-amber-300 transition"
      >
        {t('studio.resign_mate.jump_btn', { ply: totalPlies })}
      </button>

      <button
        type="button"
        disabled={isResignMateAnalyzing}
        onClick={onAnalyzeResignMate}
        className="w-full py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed rounded text-xs font-bold text-white shadow-lg transition flex items-center justify-center gap-2"
      >
        {isResignMateAnalyzing ? (
          <>
            <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            <span>{t('studio.resign_mate.analyzing')}</span>
          </>
        ) : (
          <span>{t('studio.resign_mate.analyze_btn')}</span>
        )}
      </button>

      {hasUserUid && (
        <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2 text-xs">
          {activeSpotMate?.status === 'completed' && activeSpotMate.result ? (
            <div className="space-y-1.5">
              <div className="font-bold text-amber-300 flex items-center justify-between">
                <span>{t('studio.cloud_spot.mate_result_title', '☁️ クラウド精密詰み検証結果')}</span>
                <span className="font-mono text-[10px]">depth {activeSpotMate.result.depth}</span>
              </div>
              <div className="text-[11px] text-slate-200">
                {activeSpotMate.result.isMate
                  ? t('studio.cloud_spot.mate_detected', {
                      defaultValue: `詰みあり（${activeSpotMate.result.matePly ?? '?'}手詰）`,
                      ply: activeSpotMate.result.matePly ?? '?',
                    })
                  : t('studio.cloud_spot.no_mate_score', {
                      defaultValue: `詰みなし（評価値 ${activeSpotMate.result.scoreCp} cp）`,
                      score: activeSpotMate.result.scoreCp,
                    })}
              </div>
              {activeSpotMate.result.pv && activeSpotMate.result.pv.length > 0 && (
                <button
                  type="button"
                  onClick={() => onReplayResignMatePv(activeSpotMate.result!.pv!)}
                  className="w-full py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-xs transition"
                >
                  {t('studio.cloud_spot.replay_pv', '▶ クラウド読み筋を盤面再生')}
                </button>
              )}
            </div>
          ) : activeSpotMate ? (
            <div className="text-[11px] text-slate-400">
              {t('studio.cloud_spot.mate_queued', {
                defaultValue: `☁️ クラウド詰み検証キュー登録済み（${activeSpotMate.status}）`,
                status: activeSpotMate.status,
              })}
            </div>
          ) : (
            <button
              type="button"
              disabled={isQueuingSpot}
              onClick={onQueueSpotMate}
              className="w-full py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-amber-300 font-semibold text-xs transition"
            >
              {t('studio.cloud_spot.mate_queue_btn', '☁️ 投了図をクラウドで精密詰み検証を予約')}
            </button>
          )}
        </div>
      )}

      {/* Analysis Results Card */}
      {resignMateResult && (
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-3 animate-fade-in text-xs">
          {/* Header Verdict Badge */}
          <div className="flex items-center justify-between pb-2 border-b border-slate-800">
            <span className="font-bold flex items-center gap-1.5">
              {resignMateResult.isMate ? (
                <span className="text-amber-400">
                  {t('studio.resign_mate.mate_detected_title', { ply: resignMateResult.matePly ?? '?' })}
                </span>
              ) : (
                <span className="text-cyan-400">
                  {t('studio.resign_mate.no_mate_title')}
                </span>
              )}
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              {t('studio.resign_mate.eval_score', {
                score: (resignMateResult.scoreCp > 0 ? '+' : '') + resignMateResult.scoreCp,
              })}
            </span>
          </div>

          <p className="text-[11px] text-slate-300 leading-relaxed">
            {resignMateResult.isMate
              ? t('studio.resign_mate.mate_detected_desc')
              : t('studio.resign_mate.no_mate_desc')}
          </p>

          {/* Continuation Sequence */}
          {resignMateResult.pv && resignMateResult.pv.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] font-bold text-slate-400">
                {t('studio.resign_mate.pv_heading')}
              </span>
              <div className="p-2 rounded bg-slate-950 border border-slate-800/80 font-mono text-[11px] text-amber-200 break-words leading-relaxed">
                {resignMateResult.pv.map((usi, idx) => {
                  const side = (shogi.turn + idx) % 2 === 0 ? 0 : 1;
                  const formatted = formatUsiToJapanese(usi, side as 0 | 1, shogi);
                  return (
                    <span key={`${usi}-${idx}`} className="mr-1.5 inline-block">
                      {formatted}
                    </span>
                  );
                })}
              </div>

              {/* Interactive Buttons: Replay PV on board & Adopt to Study Tree */}
              <div className="flex flex-col gap-1.5 pt-2">
                <button
                  type="button"
                  onClick={() => onReplayResignMatePv(resignMateResult.pv)}
                  className="w-full py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-xs shadow transition active:scale-95 flex items-center justify-center gap-1.5"
                >
                  <span>{t('studio.resign_mate.replay_pv_btn')}</span>
                </button>

                <button
                  type="button"
                  onClick={onAdoptResignMateAsStudy}
                  className="w-full py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs transition active:scale-95 flex items-center justify-center gap-1.5"
                >
                  <span>{t('studio.resign_mate.adopt_branch_btn')}</span>
                </button>
              </div>
            </div>
          )}

          {!resignMateResult.isMate && (
            <p className="text-[10px] text-slate-500 italic pt-1">
              {t('studio.resign_mate.mate_not_found_tip')}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
