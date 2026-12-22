/**
 * Modal dialog for pasting Japanese BOD text board diagrams or SFEN strings
 * to load positions into the Study Board, Tsumego/Position Editor, or Partial Diagram Editor (Issue #14).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { parseBodOrSfenToSfen } from '../../utils/bodParser';
import { isByokLlmConfigured } from '../../services/byokLlmClient';
import {
  recognizeBoardImageWithByokVision,
  VisionBoardOcrResult,
} from '../../utils/visionBoardOcr';

export interface BodPasteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (sfen: string, rawText: string) => void;
}

export const BodPasteModal: React.FC<BodPasteModalProps> = ({
  isOpen,
  onClose,
  onApply,
}) => {
  const { t } = useTranslation();
  const [rawText, setRawText] = useState<string>('');
  const [ocrLoading, setOcrLoading] = useState<boolean>(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<VisionBoardOcrResult | null>(null);
  const ocrFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setRawText('');
    setOcrError(null);
    setOcrResult(null);
  }, [isOpen]);

  const handleOcrButtonClick = () => {
    setOcrError(null);
    if (!isByokLlmConfigured()) {
      setOcrError(t('diagram_editor.vision_ocr_no_key'));
      return;
    }
    ocrFileInputRef.current?.click();
  };

  const handleOcrFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setOcrLoading(true);
    setOcrError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] ?? '' : dataUrl;
        const res = await recognizeBoardImageWithByokVision(
          base64,
          file.type || 'image/png'
        );
        setOcrResult(res);
        setRawText(res.sfen);
      } catch (err) {
        setOcrError(
          err instanceof Error
            ? err.message
            : t('diagram_editor.vision_ocr_error')
        );
      } finally {
        setOcrLoading(false);
      }
    };
    reader.onerror = () => {
      setOcrLoading(false);
      setOcrError(t('diagram_editor.vision_ocr_error'));
    };
    reader.readAsDataURL(file);
  };

  const parsedSfen = useMemo(() => parseBodOrSfenToSfen(rawText), [rawText]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('bod_paste.modal_title')}
        className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-amber-300 flex items-center gap-2">
              <span>📋</span>
              <span>{t('bod_paste.modal_title')}</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('bod_paste.modal_subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 px-2 py-1 rounded-lg hover:bg-slate-800 transition"
            aria-label={t('common.close')}
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleOcrButtonClick}
              disabled={ocrLoading}
              className="px-2.5 py-1 rounded-lg border border-violet-500/40 bg-violet-500/20 hover:bg-violet-500/30 disabled:opacity-50 text-[11px] font-bold text-violet-200 transition"
            >
              📷{' '}
              {ocrLoading
                ? t('diagram_editor.vision_ocr_loading')
                : t('diagram_editor.vision_ocr_btn')}
            </button>
            <input
              ref={ocrFileInputRef}
              type="file"
              accept="image/*"
              onChange={handleOcrFileChange}
              className="hidden"
            />
          </div>
          {ocrError && (
            <div className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-[11px] text-rose-200">
              {ocrError}
            </div>
          )}
          {ocrResult && !ocrResult.validation.valid && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-[11px] text-rose-200">
              {t('diagram_editor.vision_ocr_count_warning')}:{' '}
              {ocrResult.validation.violations
                .map((v) => `${v.piece}: ${v.count}/${v.max}`)
                .join(', ')}
            </div>
          )}
          <textarea
            rows={12}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={t('bod_paste.placeholder')}
            autoFocus
            className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
          />

          {rawText.trim().length > 0 && (
            <div
              className={`rounded-lg border px-3 py-2 text-[11px] font-mono break-all ${
                parsedSfen
                  ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
              }`}
            >
              {parsedSfen ? (
                <div>
                  <span className="font-sans font-bold text-emerald-300 mr-2">
                    ✓ {t('bod_paste.valid_sfen_label')}:
                  </span>
                  <span>{parsedSfen}</span>
                </div>
              ) : (
                <div className="font-sans">{t('bod_paste.invalid_hint')}</div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-950/60 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={!parsedSfen}
            onClick={() => {
              if (!parsedSfen) return;
              onApply(parsedSfen, rawText);
              onClose();
            }}
            className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-slate-950 text-xs font-bold transition"
          >
            {t('bod_paste.apply_btn')}
          </button>
        </div>
      </div>
    </div>
  );
};
