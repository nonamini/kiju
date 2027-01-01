/**
 * 3-Perspective Grounded Position AI Commentary Modal (Issue #363).
 * Displays Overall / Sente Advice / Gote Advice tabs backed by a verified
 * `PositionFactDossier` and collapsible engine evidence card.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  CommentaryPerspective,
  PositionAiCommentaryResult,
} from '../../utils/positionAiCommentary';
import type { PositionFactDossier } from '../../utils/positionCommentaryDossier';

export interface PositionAiCommentaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  isLoading: boolean;
  error: string | null;
  dossier: PositionFactDossier | null;
  result: PositionAiCommentaryResult | null;
  onRegenerate?: () => void;
  onSaveComment?: (text: string) => void;
}

export const PositionAiCommentaryModal: React.FC<PositionAiCommentaryModalProps> = ({
  isOpen,
  onClose,
  isLoading,
  error,
  dossier,
  result,
  onRegenerate,
  onSaveComment,
}) => {
  const { t } = useTranslation();
  const [perspective, setPerspective] = useState<CommentaryPerspective>('overall');
  const [showDossier, setShowDossier] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  if (!isOpen) return null;

  const activeText = result ? result[perspective] : '';
  const allPerspectivesText = result
    ? [
        `【${t('studio.eval_panel.ai_commentary.tab_overall')}】\n${result.overall}`,
        `【${t('studio.eval_panel.ai_commentary.tab_sente')}】\n${result.sente}`,
        `【${t('studio.eval_panel.ai_commentary.tab_gote')}】\n${result.gote}`,
      ].join('\n\n')
    : '';

  const handleCopy = async (text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-2xl space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-amber-300">
              {t('studio.eval_panel.ai_commentary.title')}
            </h3>
            {result && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                {result.source === 'byok-llm'
                  ? t('studio.eval_panel.ai_commentary.source_byok')
                  : t('studio.eval_panel.ai_commentary.source_fallback')}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-1 rounded text-xs text-slate-400 hover:text-white hover:bg-slate-800"
          >
            ✕
          </button>
        </div>

        {/* 3 Perspective Tabs */}
        <div className="grid grid-cols-3 gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
          {(
            [
              ['overall', t('studio.eval_panel.ai_commentary.tab_overall')],
              ['sente', t('studio.eval_panel.ai_commentary.tab_sente')],
              ['gote', t('studio.eval_panel.ai_commentary.tab_gote')],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPerspective(key)}
              className={`py-1.5 px-2 rounded-md text-xs font-semibold transition ${
                perspective === key
                  ? 'bg-amber-500/25 text-amber-200 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Commentary Body */}
        <div className="min-h-[120px] rounded-lg border border-slate-800 bg-slate-950/80 p-3 text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
          {isLoading ? (
            <div className="text-slate-400">{t('studio.eval_panel.ai_commentary.generating')}</div>
          ) : error ? (
            <div className="text-rose-400">{error}</div>
          ) : (
            activeText
          )}
        </div>

        {/* Collapsible Engine Evidence Dossier */}
        {dossier && (
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
            <button
              type="button"
              onClick={() => setShowDossier((p) => !p)}
              className="flex w-full items-center justify-between text-[11px] font-semibold text-slate-300 hover:text-amber-300"
            >
              <span>{t('studio.eval_panel.ai_commentary.evidence_toggle')}</span>
              <span>{showDossier ? '▾' : '▸'}</span>
            </button>
            {showDossier && (
              <div className="mt-2 space-y-1 text-[11px] text-slate-400">
                <div>
                  評価値: {dossier.scoreCp > 0 ? `+${dossier.scoreCp}` : dossier.scoreCp}点 | 先手勝率: {dossier.winRateSentePct}% | 駒割: {dossier.materialSummary}
                  {dossier.isGameOver && (
                    <span className="ml-1.5 text-amber-300 font-semibold">
                      （終局：{dossier.winner === 'sente' ? '▲先手勝ち' : '△後手勝ち'}）
                    </span>
                  )}
                </div>
                {dossier.topCandidates.map((c) => (
                  <div key={c.rank}>
                    候補{c.rank}: {c.moveJp}（{c.scoreCp > 0 ? `+${c.scoreCp}` : c.scoreCp}点） {c.pvJp.join(' ')}
                  </div>
                ))}
                {dossier.opponentThreat.threatMoveJp && (
                  <div>
                    相手の狙い: {dossier.opponentThreat.threatMoveJp} {dossier.opponentThreat.threatPvJp?.join(' ')}
                  </div>
                )}
                {dossier.keyMoments.map((m) => (
                  <div key={m.ply}>{m.summaryJp}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
          {onRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              disabled={isLoading}
              className="mr-auto px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-slate-300"
            >
              🔄 {t('studio.eval_panel.ai_commentary.regenerate')}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy(activeText)}
            disabled={!activeText}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-slate-200"
          >
            {copied ? t('studio.eval_panel.ai_commentary.copied') : t('studio.eval_panel.ai_commentary.copy')}
          </button>
          <button
            type="button"
            onClick={() => void handleCopy(allPerspectivesText)}
            disabled={!allPerspectivesText}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-slate-200"
          >
            {t('studio.eval_panel.ai_commentary.copy_all')}
          </button>
          {onSaveComment && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (activeText) {
                    onSaveComment(activeText);
                    onClose();
                  }
                }}
                disabled={!activeText}
                className="px-2.5 py-1.5 rounded-lg bg-amber-600/80 hover:bg-amber-500 disabled:opacity-50 text-xs font-semibold text-white"
              >
                {t('studio.eval_panel.ai_commentary.save_comment')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (allPerspectivesText) {
                    onSaveComment(allPerspectivesText);
                    onClose();
                  }
                }}
                disabled={!allPerspectivesText}
                className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-semibold text-white"
              >
                {t('studio.eval_panel.ai_commentary.save_comment_all')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
