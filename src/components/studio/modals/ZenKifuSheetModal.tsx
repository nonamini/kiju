/**
 * ZenKifuSheetModal — extracted from SingleScreenStudioPage (#250).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React from 'react';
import { useTranslation } from 'react-i18next';

export interface ZenKifuSheetMoveItem {
  ply: number;
  moveText: string;
}

export interface ZenKifuSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  kifuSheetViewerSide: 0 | 1;
  isFlipped: boolean;
  senteName: string;
  goteName: string;
  matchMovesList: ZenKifuSheetMoveItem[];
}

export const ZenKifuSheetModal: React.FC<ZenKifuSheetModalProps> = ({
  isOpen,
  onClose,
  kifuSheetViewerSide,
  isFlipped,
  senteName,
  goteName,
  matchMovesList,
}) => {
  const { t } = useTranslation();
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className={`bg-amber-50/95 text-slate-900 border-2 border-amber-900/30 rounded-xl max-w-md w-full max-h-[85vh] flex flex-col shadow-2xl p-4 font-serif transition-transform duration-300 ${
          kifuSheetViewerSide === 1 && !isFlipped ? 'rotate-180' : ''
        }`}
      >
        <div className="flex items-center justify-between border-b-2 border-amber-900/20 pb-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="text-xl">📜</span>
            <h3 className="font-bold text-base tracking-wider text-amber-950">
              {t('studio.match.kifu_sheet_title')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 text-xs rounded bg-amber-200/60 hover:bg-amber-300 font-sans font-bold text-amber-950 transition"
          >
            {t('common.close')}
          </button>
        </div>

        <div className="text-xs text-amber-900/80 mb-2 font-sans flex justify-between">
          <span>
            {t('studio.match.sente_prefix', '▲ 先手:')} {senteName}
          </span>
          <span>
            {t('studio.match.gote_prefix', '△ 後手:')} {goteName}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1 font-mono text-xs pr-1 border border-amber-900/20 rounded p-2 bg-amber-50/60">
          {matchMovesList.map((m, idx) => (
            <div
              key={`sheet-m-${idx}`}
              className="flex justify-between py-0.5 border-b border-amber-900/10"
            >
              <span className="text-amber-800 font-bold">{m.ply}.</span>
              <span className="font-semibold text-slate-900">{m.moveText}</span>
            </div>
          ))}
          {matchMovesList.length === 0 && (
            <div className="text-center py-8 text-amber-800/60 font-sans italic">
              {t('studio.match.kifu_sheet_empty', 'まだ指し手はありません')}
            </div>
          )}
        </div>

        <div className="pt-3 text-right">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-amber-800 hover:bg-amber-900 text-amber-50 text-xs font-sans font-bold transition shadow"
          >
            {t('studio.match.return_to_match', '対局に戻る')}
          </button>
        </div>
      </div>
    </div>
  );
};
