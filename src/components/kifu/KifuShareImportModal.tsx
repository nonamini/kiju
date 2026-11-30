/**
 * Serverless Kifu Share Import Confirmation Modal (Issue #32).
 * Listens globally to `#import=...` URL hashes, decodes shared payloads,
 * confirms before saving directly into local KifuRecord storage, and optionally
 * opens the imported kifu in Studio.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  decodeKifuSharePayload,
  extractImportTokenFromHash,
  KifuSharePayload,
  sharePayloadToKifuRecord,
} from '../../utils/kifuShareLink';
import { saveKifuRecord } from '../../utils/kifuRecordStorage';

function clearImportHashFromUrl(): void {
  if (typeof window === 'undefined') return;
  const cleanUrl = `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(null, '', cleanUrl);
}

export const KifuShareImportModal: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [pendingPayload, setPendingPayload] = useState<KifuSharePayload | null>(null);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);

  useEffect(() => {
    const inspectHash = () => {
      const token = extractImportTokenFromHash(window.location.hash);
      if (!token) return;
      void decodeKifuSharePayload(token).then((decoded) => {
        if (decoded) {
          setPendingPayload(decoded);
          setSavedNotice(false);
        }
      });
    };

    inspectHash();
    window.addEventListener('hashchange', inspectHash);
    return () => {
      window.removeEventListener('hashchange', inspectHash);
    };
  }, []);

  if (!pendingPayload && !savedNotice) return null;

  if (savedNotice) {
    return (
      <div className="fixed bottom-16 md:bottom-6 right-4 z-[85] rounded-xl bg-emerald-600 text-white px-4 py-2.5 shadow-2xl border border-emerald-400 text-xs font-bold flex items-center gap-2">
        <span>✅</span>
        <span>{t('kifu_share.import_saved_toast')}</span>
      </div>
    );
  }

  if (!pendingPayload) return null;

  const moveCount = pendingPayload.m.trim()
    ? pendingPayload.m.trim().split(/\s+/).length
    : 0;

  const handleImport = (openInStudio: boolean) => {
    const record = sharePayloadToKifuRecord(pendingPayload, {
      importTag: t('kifu_share.import_tag'),
      fallbackSente: t('kifu_share.default_sente'),
      fallbackGote: t('kifu_share.default_gote'),
    });
    saveKifuRecord(record);
    clearImportHashFromUrl();
    setPendingPayload(null);

    if (openInStudio) {
      navigate(`/studio?gameId=${encodeURIComponent(record.id)}`);
    } else {
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    }
  };

  const handleCancel = () => {
    clearImportHashFromUrl();
    setPendingPayload(null);
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-amber-500/40 shadow-2xl overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-amber-300 flex items-center gap-2">
            <span>📥</span>
            <span>{t('kifu_share.import_title')}</span>
          </h2>
          <button
            type="button"
            onClick={handleCancel}
            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition"
            aria-label={t('common.close')}
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <p className="text-slate-300 leading-relaxed">
            {t('kifu_share.import_confirm_desc')}
          </p>

          <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3.5 space-y-1.5">
            <div className="text-sm font-bold text-slate-100">
              {pendingPayload.t ||
                `${pendingPayload.s || t('kifu_share.default_sente')} vs ${pendingPayload.g || t('kifu_share.default_gote')}`}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
              <span>
                ▲ {pendingPayload.s || t('kifu_share.default_sente')} vs △{' '}
                {pendingPayload.g || t('kifu_share.default_gote')}
              </span>
              <span className="font-mono text-amber-300">
                {t('kifu_share.move_count', { count: moveCount })}
              </span>
            </div>
            {pendingPayload.d && (
              <div className="text-[10px] text-slate-500 font-mono">
                {pendingPayload.d}
              </div>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => handleImport(true)}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-lg transition"
            >
              ♟️ {t('kifu_share.import_and_open_btn')}
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleImport(false)}
                className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs transition"
              >
                💾 {t('kifu_share.import_only_btn')}
              </button>
              <button
                type="button"
                onClick={handleCancel}
                className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 font-semibold text-xs transition"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
