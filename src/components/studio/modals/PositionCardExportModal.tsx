/**
 * PositionCardExportModal — Preview, customize note, download PNG, or copy (#240).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  copyPositionCardToClipboard,
  downloadPositionCardPng,
  renderPositionCardCanvas,
  type PositionCardAspect,
} from '../../../utils/positionCardExporter';

export interface PositionCardExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  sfen: string;
  title: string;
  senteName: string;
  goteName: string;
  ply: number;
  scoreCp?: number;
  bestMoveLabel?: string;
  initialNote?: string;
}

export const PositionCardExportModal: React.FC<PositionCardExportModalProps> = ({
  isOpen,
  onClose,
  sfen,
  title,
  senteName,
  goteName,
  ply,
  scoreCp,
  bestMoveLabel,
  initialNote = '',
}) => {
  const { t } = useTranslation();
  const [aspect, setAspect] = useState<PositionCardAspect>('landscape');
  const [note, setNote] = useState(initialNote);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setNote(initialNote);
  }, [initialNote, isOpen]);

  useEffect(() => {
    if (!isOpen || !previewRef.current) return;
    const canvas = renderPositionCardCanvas({
      sfen,
      title,
      senteName,
      goteName,
      ply,
      scoreCp,
      bestMoveLabel,
      note,
      aspect,
    });
    canvas.className = 'w-full h-auto rounded-xl border border-slate-700';
    previewRef.current.innerHTML = '';
    previewRef.current.appendChild(canvas);
  }, [isOpen, sfen, title, senteName, goteName, ply, scoreCp, bestMoveLabel, note, aspect]);

  if (!isOpen) return null;

  const opts = {
    sfen,
    title,
    senteName,
    goteName,
    ply,
    scoreCp,
    bestMoveLabel,
    note,
    aspect,
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <span>🖼️</span>
            <span>{t('studio.card_export.title')}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
          >
            {t('common.close')}
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setAspect('landscape')}
            className={`px-3 py-1 rounded-lg font-semibold ${
              aspect === 'landscape'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {t('studio.card_export.aspect_landscape')}
          </button>
          <button
            type="button"
            onClick={() => setAspect('square')}
            className={`px-3 py-1 rounded-lg font-semibold ${
              aspect === 'square'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {t('studio.card_export.aspect_square')}
          </button>
        </div>

        <div ref={previewRef} className="w-full" />

        <div className="space-y-1">
          <label className="text-xs text-slate-400">
            {t('studio.card_export.note_label')}
          </label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100"
            placeholder={t('studio.card_export.note_placeholder')}
          />
        </div>

        {statusMsg && (
          <div className="text-xs text-emerald-300 font-semibold">{statusMsg}</div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={async () => {
              const ok = await copyPositionCardToClipboard(opts);
              setStatusMsg(
                ok
                  ? t('studio.card_export.copied_toast')
                  : t('studio.card_export.copy_failed')
              );
            }}
            className="px-4 py-2 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-500/40 text-indigo-200 text-xs font-bold transition"
          >
            📋 {t('studio.card_export.copy_btn')}
          </button>
          <button
            type="button"
            onClick={() => {
              void downloadPositionCardPng(opts);
              setStatusMsg(t('studio.card_export.downloaded_toast'));
            }}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition"
          >
            ⬇️ {t('studio.card_export.download_btn')}
          </button>
        </div>
      </div>
    </div>
  );
};
