import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  KijuTrainingMeta,
  loadKijuTrainingMeta,
  loadTrainedNnueBytes,
  resetTrainedNnue,
  saveKijuTrainingMeta,
  saveTrainedNnueBytes,
} from '../../engine/kijuTrainingStore';
import { auth } from '../../services/firebase';
import { syncKijuTrainingWithCloud } from '../../services/firestoreKijuTrainingSync';

export interface KijuTrainingPanelProps {
  onApplyNnueWeights?: (buffer: ArrayBuffer) => void;
}

export const KijuTrainingPanel: React.FC<KijuTrainingPanelProps> = ({
  onApplyNnueWeights,
}) => {
  const { t } = useTranslation();
  const [meta, setMeta] = useState<KijuTrainingMeta>(() => loadKijuTrainingMeta());
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uid = auth?.currentUser?.uid ?? null;

  const handleCloudSync = async (silent = false) => {
    if (!uid) return;
    setIsSyncing(true);
    if (!silent) setSyncMessage(null);
    try {
      const res = await syncKijuTrainingWithCloud(uid);
      setMeta(loadKijuTrainingMeta());
      if (res.status === 'pulled' && res.nnueBuffer) {
        onApplyNnueWeights?.(res.nnueBuffer);
        setSyncMessage(t('kiju_training.sync_pulled'));
      } else if (res.status === 'pushed') {
        if (!silent) setSyncMessage(t('kiju_training.sync_pushed'));
      } else if (!silent) {
        setSyncMessage(t('kiju_training.sync_up_to_date'));
      }
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    setMeta(loadKijuTrainingMeta());
    if (uid) {
      void handleCloudSync(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const handleToggleEnabled = () => {
    const next: KijuTrainingMeta = { ...meta, enabled: !meta.enabled };
    setMeta(next);
    saveKijuTrainingMeta(next);
  };

  const handleExport = async () => {
    const bytes = await loadTrainedNnueBytes();
    if (!bytes) return;
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `denno-kiju-gen${meta.generation}.kiju-nnue`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    await saveTrainedNnueBytes(buffer);
    onApplyNnueWeights?.(buffer);
    e.target.value = '';
  };

  const handleReset = async () => {
    if (!window.confirm(t('kiju_training.reset_confirm'))) return;
    await resetTrainedNnue();
    setMeta(loadKijuTrainingMeta());
  };

  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/60 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-amber-300">
          {t('kiju_training.title')}
        </span>
        <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={meta.enabled}
            onChange={handleToggleEnabled}
            className="rounded border-slate-600 bg-slate-800 text-amber-500"
          />
          <span>{t('kiju_training.auto_learn_label')}</span>
        </label>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded bg-slate-800/80 px-2 py-1">
          <div className="text-[10px] text-slate-400">{t('kiju_training.generation')}</div>
          <div className="text-xs font-bold text-slate-100">Gen {meta.generation}</div>
        </div>
        <div className="rounded bg-slate-800/80 px-2 py-1">
          <div className="text-[10px] text-slate-400">{t('kiju_training.games_learned')}</div>
          <div className="text-xs font-bold text-slate-100">{meta.gamesLearned}</div>
        </div>
        <div className="rounded bg-slate-800/80 px-2 py-1">
          <div className="text-[10px] text-slate-400">{t('kiju_training.positions_learned')}</div>
          <div className="text-xs font-bold text-slate-100">{meta.positionsLearned}</div>
        </div>
      </div>

      {meta.lastTrainedAt && (
        <div className="text-[11px] text-slate-400">
          {t('kiju_training.last_trained')}:{' '}
          <span className="text-slate-300">
            {new Date(meta.lastTrainedAt).toLocaleString()}
          </span>
        </div>
      )}

      <div className="space-y-1">
        <div className="text-[11px] font-medium text-slate-300">
          {t('kiju_training.recent_history')}
        </div>
        {meta.history.length === 0 ? (
          <div className="text-[11px] text-slate-500">{t('kiju_training.no_history')}</div>
        ) : (
          <div className="space-y-1 max-h-28 overflow-y-auto">
            {meta.history
              .slice(-5)
              .reverse()
              .map((entry) => (
                <div
                  key={`${entry.generation}-${entry.trainedAt}`}
                  className="flex items-center justify-between rounded bg-slate-800/60 px-2 py-1 text-[11px]"
                >
                  <span className="font-mono text-amber-300">Gen {entry.generation}</span>
                  <span
                    className={
                      entry.outcome === 'win'
                        ? 'text-emerald-400 font-semibold'
                        : entry.outcome === 'loss'
                          ? 'text-rose-400 font-semibold'
                          : 'text-slate-400'
                    }
                  >
                    {entry.outcome === 'win'
                      ? t('kiju_training.outcome_win')
                      : entry.outcome === 'loss'
                        ? t('kiju_training.outcome_loss')
                        : t('kiju_training.outcome_draw')}
                  </span>
                  <span className="text-slate-300">+{entry.positionsLearned}</span>
                  <span className="text-slate-500 text-[10px]">
                    {new Date(entry.trainedAt).toLocaleDateString()}
                  </span>
                </div>
              ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={meta.generation === 0}
          className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40"
        >
          <span>{t('kiju_training.export_btn')}</span>
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
        >
          <span>{t('kiju_training.import_btn')}</span>
        </button>
        <button
          type="button"
          onClick={() => void handleReset()}
          className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-rose-300 hover:bg-slate-700"
        >
          <span>{t('kiju_training.reset_btn')}</span>
        </button>
        {uid && (
          <button
            type="button"
            onClick={() => void handleCloudSync(false)}
            disabled={isSyncing}
            className="inline-flex items-center gap-1 rounded bg-sky-900/60 border border-sky-700/60 px-2 py-1 text-[11px] text-sky-200 hover:bg-sky-800/70 disabled:opacity-40"
          >
            <span>{isSyncing ? t('kiju_training.syncing') : t('kiju_training.sync_btn')}</span>
          </button>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".kiju-nnue,.nnue"
          onChange={(e) => void handleImportFile(e)}
          className="hidden"
        />
      </div>
      {syncMessage && (
        <div className="text-[11px] text-sky-300">{syncMessage}</div>
      )}
    </div>
  );
};
