/**
 * Study (Free Exploration) Mode Panel for Studio Right Pane.
 * Pure UI extraction from SingleScreenStudioPage with zero logic changes.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Shogi } from 'shogi.js';
import { StudioAiEvalPanel, StudioAiEvalPanelProps } from '../../eval/StudioAiEvalPanel';
import { SpotAnalysisRecord } from '../../../services/spotAnalysisSync';
import { formatUsiToJapanese } from '../../../utils/usiFormatter';

export interface StudyAutoReplyCandidateInfo {
  rank: number;
  usi: string;
  label: string;
  scoreCp: number;
}

export interface StudyAutoReplyInfo {
  appliedUsi: string;
  candidates: StudyAutoReplyCandidateInfo[];
}

export interface StudyModePanelProps {
  assistSummaryNode?: React.ReactNode;
  resignMateNode?: React.ReactNode;
  aiEvalPanelProps: StudioAiEvalPanelProps;
  hasUserUid: boolean;
  activeSpotPosition: SpotAnalysisRecord | null;
  isQueuingSpot: boolean;
  shogi: Shogi;
  onQueueSpotPosition: () => void;
  onPlayRecommendedMove: (usi: string) => void;
  isCommentEditing: boolean;
  commentDraft: string;
  onStartCommentEdit: () => void;
  onCommentDraftChange: (draft: string) => void;
  onCancelCommentEdit: () => void;
  onSaveComment: (draft: string) => void;
  studyAutoReplySide: 'off' | 'gote' | 'sente';
  isStudyAutoReplying: boolean;
  lastStudyAutoReply: StudyAutoReplyInfo | null;
  onChangeStudyAutoReplySide: (side: 'off' | 'gote' | 'sente') => void;
  onBranchStudyAutoReplyCandidate: (usi: string) => void;
}

/** Right-pane evaluation, cloud spot check, comment editor, and auto-reply panel for Study mode. */
export const StudyModePanel: React.FC<StudyModePanelProps> = ({
  assistSummaryNode,
  resignMateNode,
  aiEvalPanelProps,
  hasUserUid,
  activeSpotPosition,
  isQueuingSpot,
  shogi,
  onQueueSpotPosition,
  onPlayRecommendedMove,
  isCommentEditing,
  commentDraft,
  onStartCommentEdit,
  onCommentDraftChange,
  onCancelCommentEdit,
  onSaveComment,
  studyAutoReplySide,
  isStudyAutoReplying,
  lastStudyAutoReply,
  onChangeStudyAutoReplySide,
  onBranchStudyAutoReplyCandidate,
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      {assistSummaryNode}

      {/* Wasm AI Live Evaluation Panel */}
      <StudioAiEvalPanel
        {...aiEvalPanelProps}
        onAppendMoveComment={(text) => {
          const next = commentDraft.trim() ? `${commentDraft.trim()}\n\n${text}` : text;
          onCommentDraftChange(next);
          onSaveComment(next);
        }}
      />

      {/* Spot Cloud Analysis Card (#62) */}
      {hasUserUid && (
        <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-amber-300 flex items-center gap-1.5">
              <span>☁️</span>
              <span>{t('studio.cloud_spot.title', 'スポットクラウド解析 (深層AI)')}</span>
            </span>
            {activeSpotPosition && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 font-mono">
                {activeSpotPosition.status}
              </span>
            )}
          </div>
          {activeSpotPosition?.status === 'completed' && activeSpotPosition.result ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-mono text-emerald-300">
                {t('studio.cloud_spot.eval_score', {
                  score: activeSpotPosition.result.scoreCp > 0 ? `+${activeSpotPosition.result.scoreCp}` : activeSpotPosition.result.scoreCp,
                  depth: activeSpotPosition.result.depth,
                })}
              </div>
              {activeSpotPosition.result.candidates?.slice(0, 3).map((c) => (
                <button
                  key={`spot-cand-${c.multipv}`}
                  type="button"
                  onClick={() => onPlayRecommendedMove(c.usi)}
                  className="w-full text-left px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center justify-between text-[11px]"
                >
                  <span className="font-bold text-slate-200">
                    {c.multipv}. {formatUsiToJapanese(c.usi, shogi.turn, shogi)}
                  </span>
                  <span className="font-mono text-amber-300">
                    {c.scoreCp > 0 ? `+${c.scoreCp}` : c.scoreCp} cp
                  </span>
                </button>
              ))}
            </div>
          ) : activeSpotPosition ? (
            <p className="text-[11px] text-slate-400">
              {t('studio.cloud_spot.queued', 'クラウド解析キューに登録済みです（次回バッチで解析されます）。')}
            </p>
          ) : (
            <button
              type="button"
              disabled={isQueuingSpot}
              onClick={onQueueSpotPosition}
              className="w-full py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-amber-300 font-semibold text-xs transition"
            >
              {t('studio.cloud_spot.queue_btn', '☁️ この局面をクラウドで精密解析を予約')}
            </button>
          )}
        </div>
      )}

      {/* Position Note & Thoughts */}
      <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-bold text-slate-300 flex items-center gap-1.5">
            <span>📝</span>
            <span>{t('studio.comment.title')}</span>
          </span>
          {!isCommentEditing && (
            <button
              type="button"
              onClick={onStartCommentEdit}
              className="text-[11px] text-amber-400 hover:text-amber-300 font-semibold transition"
            >
              {commentDraft ? t('common.edit', '編集') : `＋ ${t('studio.comment.add_note', 'メモを追加')}`}
            </button>
          )}
        </div>

        {isCommentEditing ? (
          <div className="space-y-2">
            <textarea
              value={commentDraft}
              onChange={(e) => onCommentDraftChange(e.target.value)}
              placeholder={t('studio.comment.placeholder')}
              rows={3}
              className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded p-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none resize-none font-sans"
              autoFocus
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={onCancelCommentEdit}
                className="px-2.5 py-1 text-[11px] rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => onSaveComment(commentDraft)}
                className="px-3 py-1 text-[11px] rounded bg-amber-600 hover:bg-amber-500 font-bold text-slate-950 transition shadow"
              >
                {t('common.save')}
              </button>
            </div>
          </div>
        ) : commentDraft ? (
          <div
            onClick={onStartCommentEdit}
            className="p-2 rounded bg-slate-900/60 border border-slate-800 text-slate-200 whitespace-pre-wrap leading-relaxed cursor-pointer hover:border-slate-700 transition"
            title={t('studio.comment.click_to_edit', 'クリックして編集')}
          >
            {commentDraft}
          </div>
        ) : (
          <div
            onClick={onStartCommentEdit}
            className="py-3 text-center text-slate-500 border border-dashed border-slate-800 rounded cursor-pointer hover:border-slate-700 hover:text-slate-400 transition"
          >
            {t('studio.comment.empty_hint')}
          </div>
        )}
      </div>

      {/* Study AI Auto-Reply Assist Card (#25) */}
      <div className="p-3 rounded-xl bg-slate-950/75 border border-slate-800 space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-slate-200">
            {t('studio.study.auto_reply_title')}
          </span>
          {isStudyAutoReplying && (
            <span className="text-[11px] font-semibold text-amber-300 animate-pulse">
              {t('studio.study.auto_reply_thinking')}
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1">
          {(['off', 'gote', 'sente'] as const).map((sideOption) => {
            const isActiveOption = studyAutoReplySide === sideOption;
            const labelKey =
              sideOption === 'off'
                ? 'studio.study.auto_reply_off'
                : sideOption === 'gote'
                  ? 'studio.study.auto_reply_gote'
                  : 'studio.study.auto_reply_sente';
            return (
              <button
                key={sideOption}
                type="button"
                onClick={() => onChangeStudyAutoReplySide(sideOption)}
                className={`py-1.5 px-2 rounded-lg font-bold border text-[11px] transition ${
                  isActiveOption
                    ? sideOption === 'off'
                      ? 'bg-slate-700 text-slate-100 border-slate-500'
                      : 'bg-amber-500/20 text-amber-300 border-amber-500/60'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t(labelKey)}
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-slate-400 leading-snug">
          {t('studio.study.auto_reply_desc')}
        </p>

        {lastStudyAutoReply && lastStudyAutoReply.candidates.length > 1 && (
          <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-300">
              {t('studio.study.auto_reply_alt_heading')}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {lastStudyAutoReply.candidates.map((cand) => {
                const isApplied = cand.usi === lastStudyAutoReply.appliedUsi;
                const scoreLabel =
                  Math.abs(cand.scoreCp) >= 29000
                    ? cand.scoreCp > 0
                      ? '+詰'
                      : '-詰'
                    : cand.scoreCp > 0
                      ? `+${cand.scoreCp}`
                      : `${cand.scoreCp}`;
                return (
                  <button
                    key={cand.usi}
                    type="button"
                    disabled={isStudyAutoReplying || isApplied}
                    onClick={() => onBranchStudyAutoReplyCandidate(cand.usi)}
                    className={`px-2 py-1 rounded border font-mono text-[11px] transition ${
                      isApplied
                        ? 'bg-amber-500/20 border-amber-500/60 text-amber-200 font-bold'
                        : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200 hover:border-sky-500/50 disabled:opacity-50'
                    }`}
                  >
                    {t('studio.study.auto_reply_alt_rank', { rank: cand.rank })}{' '}
                    {cand.label} ({scoreLabel})
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="text-xs font-bold text-slate-400">{t('studio.study.title')}</h3>
        <p className="text-xs text-slate-400 leading-relaxed">
          {t('studio.study.desc')}
        </p>
        <div className="p-3 bg-amber-950/20 rounded border border-amber-500/20 text-xs text-amber-200/90">
          {t('studio.study.hint')}
        </div>
      </div>

      {resignMateNode && (
        <details className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 text-xs">
          <summary className="cursor-pointer font-bold text-slate-300 hover:text-amber-300 flex items-center justify-between select-none">
            <span>{t('studio.resign_mate.title')}</span>
            <span className="text-[10px] text-slate-500">▼</span>
          </summary>
          <div className="mt-3 pt-2 border-t border-slate-800/80">
            {resignMateNode}
          </div>
        </details>
      )}
    </div>
  );
};
