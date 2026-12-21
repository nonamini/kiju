/**
 * RepertoireGapPanel — UI for scanning and jumping to repertoire blind spots (#238).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { loadKifuRecords } from '../../utils/kifuRecordStorage';
import {
  scanRepertoireGapsAsync,
  type RepertoireGapItem,
} from '../../utils/repertoireGapScanner';

export const RepertoireGapPanel: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [gaps, setGaps] = useState<RepertoireGapItem[] | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleStartScan = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsScanning(true);
    const records = loadKifuRecords();
    setProgress({ done: 0, total: records.length });
    const found = await scanRepertoireGapsAsync(records, {
      signal: controller.signal,
      onProgress: (done, total) => setProgress({ done, total }),
    });
    if (!controller.signal.aborted) {
      setGaps(found.slice(0, 30));
    }
    setIsScanning(false);
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    setIsScanning(false);
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-slate-200 flex items-center gap-1.5">
          <span>🔍</span>
          <span>{t('tree.gap_scan_title')}</span>
        </span>
        <div className="flex items-center gap-2">
          {isScanning ? (
            <button
              type="button"
              onClick={handleCancel}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-rose-200 font-bold text-[11px] transition"
            >
              {t('tree.gap_scan_cancel')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStartScan()}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/40 text-amber-200 font-bold text-[11px] transition"
            >
              {t('tree.gap_scan_btn')}
            </button>
          )}
        </div>
      </div>

      {isScanning && progress.total > 0 && (
        <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-amber-400 transition-all"
            style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
          />
        </div>
      )}

      {gaps !== null && (
        gaps.length === 0 ? (
          <p className="text-[11px] text-slate-400 italic">{t('tree.gap_empty')}</p>
        ) : (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {gaps.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/60 border border-slate-800 px-2.5 py-1.5"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                      item.kind === 'losing_line'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-sky-500/20 text-sky-300'
                    }`}
                  >
                    {item.kind === 'losing_line'
                      ? t('tree.gap_kind_losing')
                      : t('tree.gap_kind_unresearched')}
                  </span>
                  <span className="text-slate-200 truncate">
                    {item.gameTitle} ({item.ply}手目 {item.moveLabel})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/studio?gameId=${encodeURIComponent(item.gameId)}&ply=${item.ply}`
                    )
                  }
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 font-semibold text-[10px] shrink-0 transition"
                >
                  {t('tree.gap_open_btn')}
                </button>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
};
