/**
 * AiKifCleanerModal — BYOK KIF text cleaner + JKFPlayer validator UI (#245).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  cleanseTextToKif,
  validateKifMoves,
  type KifValidationResult,
} from '../../utils/llmKifCleaner';

export interface AiKifCleanerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyKif: (kifText: string) => void;
}

export const AiKifCleanerModal: React.FC<AiKifCleanerModalProps> = ({
  isOpen,
  onClose,
  onApplyKif,
}) => {
  const { t } = useTranslation();
  const [rawText, setRawText] = useState('');
  const [kifText, setKifText] = useState('');
  const [validation, setValidation] = useState<KifValidationResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCleanse = async () => {
    if (!rawText.trim() || isLoading) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await cleanseTextToKif(rawText);
      setKifText(res.kifText);
      setValidation(res.validation);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('kifu.ai_cleaner.error'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-3 shadow-2xl text-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-100">
            🧹 {t('kifu.ai_cleaner.title')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
          >
            {t('common.close')}
          </button>
        </div>

        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={4}
          placeholder={t('kifu.ai_cleaner.input_placeholder')}
          className="w-full rounded-xl bg-slate-950 border border-slate-700 p-3 text-slate-100"
        />

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void handleCleanse()}
            disabled={isLoading || !rawText.trim()}
            className="px-4 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white font-bold"
          >
            {isLoading ? t('kifu.ai_cleaner.cleansing') : t('kifu.ai_cleaner.cleanse_btn')}
          </button>
        </div>

        {errorMsg && <div className="text-rose-300 font-semibold">{errorMsg}</div>}

        {kifText && (
          <div className="space-y-2">
            <textarea
              value={kifText}
              onChange={(e) => setKifText(e.target.value)}
              rows={6}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 p-3 text-slate-100 font-mono"
            />
            {validation && (
              <div
                className={`rounded-lg px-3 py-2 border ${
                  validation.isValid
                    ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                    : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                }`}
              >
                {validation.isValid
                  ? t('kifu.ai_cleaner.valid_msg', { count: validation.validMoveCount })
                  : t('kifu.ai_cleaner.invalid_msg', {
                      ply: validation.errorPly ?? 1,
                      valid: validation.validMoveCount,
                    })}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setValidation(validateKifMoves(kifText))}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
              >
                {t('kifu.ai_cleaner.revalidate_btn')}
              </button>
              {validation && !validation.isValid && validation.partialValidKif && (
                <button
                  type="button"
                  onClick={() => {
                    onApplyKif(validation.partialValidKif!);
                    onClose();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/40 text-amber-200 font-bold"
                >
                  {t('kifu.ai_cleaner.import_partial_btn', {
                    count: validation.validMoveCount,
                  })}
                </button>
              )}
              <button
                type="button"
                disabled={!validation?.isValid}
                onClick={() => {
                  onApplyKif(kifText);
                  onClose();
                }}
                className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold"
              >
                {t('kifu.ai_cleaner.import_btn')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
