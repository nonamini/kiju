import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  deleteTrainedModel,
  KijuEvalMode,
  KijuTrainedModelEntry,
  KijuTrainingMeta,
  listTrainedModels,
  loadKijuTrainingMeta,
  loadTrainedModelBytes,
  loadTrainedNnueBytes,
  resetTrainedNnue,
  saveKijuTrainingMeta,
  saveTrainedNnueBytes,
  setActiveTrainedModelId,
  upsertTrainedModel,
} from '../../engine/kijuTrainingStore';
import { auth } from '../../services/firebase';
import {
  deleteNamedTrainedModelFromCloud,
  pushNamedTrainedModelToCloud,
  syncKijuTrainingWithCloud,
} from '../../services/firestoreKijuTrainingSync';
import { loadKifuRecords } from '../../utils/kifuRecordStorage';
import { loadPlayerProfiles } from '../../utils/playerStorage';
import {
  extractKijuTrainingLines,
  runKijuBatchTrainingInWorker,
} from '../../utils/kijuBatchTrainer';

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

  const [savedModels, setSavedModels] = useState<KijuTrainedModelEntry[]>(() => listTrainedModels());
  const [batchMode, setBatchMode] = useState<'library' | 'player'>('library');
  const [players] = useState(() => loadPlayerProfiles());
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(() => loadPlayerProfiles()[0]?.id ?? '');
  const [customModelName, setCustomModelName] = useState<string>('');
  const [isBatchTraining, setIsBatchTraining] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; pos: number } | null>(null);
  const [batchMessage, setBatchMessage] = useState<string | null>(null);

  const selectedPlayer = players.find((p) => p.id === selectedPlayerId) ?? null;
  const extracted = React.useMemo(() => {
    const records = loadKifuRecords();
    if (batchMode === 'player' && selectedPlayer) {
      return extractKijuTrainingLines(records, {
        playerId: selectedPlayer.id,
        playerName: selectedPlayer.name,
      });
    }
    return extractKijuTrainingLines(records);
  }, [batchMode, selectedPlayer]);

  const handleCloudSync = async (silent = false) => {
    if (!uid) return;
    setIsSyncing(true);
    if (!silent) setSyncMessage(null);
    try {
      const res = await syncKijuTrainingWithCloud(uid);
      setMeta(loadKijuTrainingMeta());
      setSavedModels(listTrainedModels());
      if (res.status === 'pulled') {
        if (res.nnueBuffer) {
          onApplyNnueWeights?.(res.nnueBuffer);
        }
        window.dispatchEvent(new CustomEvent('kiju-trained-model-updated'));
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

  const handleChangeEvalMode = (mode: KijuEvalMode) => {
    const next: KijuTrainingMeta = { ...meta, evalMode: mode };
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
    const bytes = new Uint8Array(buffer);
    const magic =
      bytes.length >= 12
        ? String.fromCharCode(
            bytes[0] ?? 0,
            bytes[1] ?? 0,
            bytes[2] ?? 0,
            bytes[3] ?? 0,
            bytes[4] ?? 0,
            bytes[5] ?? 0,
            bytes[6] ?? 0,
            bytes[7] ?? 0
          )
        : '';
    const version =
      bytes.length >= 12
        ? (bytes[8] ?? 0) |
          ((bytes[9] ?? 0) << 8) |
          ((bytes[10] ?? 0) << 16) |
          ((bytes[11] ?? 0) << 24)
        : 0;
    const isValidHeader = magic === 'KIJUNNUE' && (version === 1 || version === 2);
    if (!isValidHeader) {
      setSyncMessage(t('kiju_training.import_invalid'));
      e.target.value = '';
      return;
    }
    await saveTrainedNnueBytes(buffer);
    onApplyNnueWeights?.(buffer);
    const next: KijuTrainingMeta = {
      ...meta,
      lastTrainedAt: new Date().toISOString(),
    };
    saveKijuTrainingMeta(next);
    setMeta(next);
    setSyncMessage(
      t('kiju_training.import_success', {
        name: file.name,
        kb: Math.round(buffer.byteLength / 1024),
        version,
      })
    );
    e.target.value = '';
  };

  const handleReset = async () => {
    if (!window.confirm(t('kiju_training.reset_confirm'))) return;
    await resetTrainedNnue();
    setActiveTrainedModelId('base');
    setMeta(loadKijuTrainingMeta());
  };

  const handleStartBatchTraining = async () => {
    if (extracted.lines.length === 0) {
      setBatchMessage(t('kiju_training.batch_no_games'));
      return;
    }
    setIsBatchTraining(true);
    setBatchMessage(null);
    setBatchProgress({ done: 0, total: extracted.lines.length, pos: 0 });
    try {
      const isPlayer = batchMode === 'player' && selectedPlayer;
      const modelId = isPlayer ? `player-${selectedPlayer.id}` : 'library-master';
      const modelName =
        customModelName.trim() ||
        (isPlayer
          ? t('kiju_training.player_model_default', { name: selectedPlayer.name })
          : t('kiju_training.library_model_name'));

      const existingBytes = await loadTrainedModelBytes(modelId);
      const res = await runKijuBatchTrainingInWorker(extracted.lines, {
        initialNnue: existingBytes,
        resetToDefault: Boolean(isPlayer) || !existingBytes,
        baseLr: 0.008,
        endgameBoost: isPlayer ? 1.8 : 2.5,
        onProgress: (done, total, pos) => {
          setBatchProgress({ done, total, pos });
        },
      });

      const prevEntry = savedModels.find((m) => m.id === modelId);
      const entry: KijuTrainedModelEntry = {
        id: modelId,
        name: modelName,
        kind: isPlayer ? 'player' : 'library',
        playerId: isPlayer ? selectedPlayer.id : undefined,
        playerName: isPlayer ? selectedPlayer.name : undefined,
        gamesLearned: extracted.gameCount,
        positionsLearned: res.positionsLearned,
        generation: (prevEntry?.generation ?? 0) + 1,
        updatedAt: new Date().toISOString(),
      };
      await upsertTrainedModel(entry, res.nnueBuffer);
      if (uid) {
        void pushNamedTrainedModelToCloud(uid, entry, res.nnueBuffer);
      }
      setActiveTrainedModelId(modelId);
      onApplyNnueWeights?.(res.nnueBuffer);
      setSavedModels(listTrainedModels());
      setMeta(loadKijuTrainingMeta());
      setBatchMessage(t('kiju_training.batch_done', { pos: res.positionsLearned }));
    } catch (err) {
      setBatchMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBatchTraining(false);
    }
  };

  const handleActivateModel = async (modelId: string) => {
    setActiveTrainedModelId(modelId);
    setMeta(loadKijuTrainingMeta());
    const buf = await loadTrainedModelBytes(modelId);
    if (buf) {
      onApplyNnueWeights?.(buf);
    }
  };

  const handleExportModel = async (modelId: string, label: string) => {
    const bytes = await loadTrainedModelBytes(modelId);
    if (!bytes) return;
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${label}.kiju-nnue`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteModel = async (modelId: string) => {
    await deleteTrainedModel(modelId);
    if (uid) {
      void deleteNamedTrainedModelFromCloud(uid, modelId);
    }
    setSavedModels(listTrainedModels());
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

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-slate-400">{t('kiju_training.eval_mode_label')}:</span>
        {(['Hybrid', 'Nnue', 'Classical'] as const).map((mode) => {
          const active = (meta.evalMode ?? 'Hybrid') === mode;
          const labelKey =
            mode === 'Hybrid'
              ? 'kiju_training.eval_mode_hybrid'
              : mode === 'Nnue'
                ? 'kiju_training.eval_mode_nnue'
                : 'kiju_training.eval_mode_classical';
          return (
            <button
              key={mode}
              type="button"
              onClick={() => handleChangeEvalMode(mode)}
              className={`px-2 py-1 rounded text-[11px] border transition ${
                active
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-200 font-semibold'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {t(labelKey)}
            </button>
          );
        })}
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

      {/* Batch Kifu Training (Library / Player-Specific) */}
      <div className="border-t border-slate-700/70 pt-2.5 space-y-2">
        <div className="text-[11px] font-semibold text-amber-200">
          {t('kiju_training.batch_title')}
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setBatchMode('library')}
            className={`px-2 py-1 rounded text-[11px] ${
              batchMode === 'library'
                ? 'bg-amber-600/80 text-white font-semibold'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {t('kiju_training.mode_library')}
          </button>
          <button
            type="button"
            onClick={() => setBatchMode('player')}
            className={`px-2 py-1 rounded text-[11px] ${
              batchMode === 'player'
                ? 'bg-amber-600/80 text-white font-semibold'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {t('kiju_training.mode_player')}
          </button>
        </div>

        {batchMode === 'player' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <select
              aria-label={t('kiju_training.select_player')}
              value={selectedPlayerId}
              onChange={(e) => setSelectedPlayerId(e.target.value)}
              className="rounded bg-slate-800 border border-slate-700 px-2 py-1 text-[11px] text-slate-200"
            >
              {players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={customModelName}
              onChange={(e) => setCustomModelName(e.target.value)}
              placeholder={
                selectedPlayer
                  ? t('kiju_training.player_model_default', { name: selectedPlayer.name })
                  : t('kiju_training.model_name_label')
              }
              className="rounded bg-slate-800 border border-slate-700 px-2 py-1 text-[11px] text-slate-200"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400">
            {t('kiju_training.target_games_summary', {
              games: extracted.gameCount,
              analyzed: extracted.analyzedGameCount,
            })}
          </span>
          <button
            type="button"
            onClick={() => void handleStartBatchTraining()}
            disabled={isBatchTraining || extracted.gameCount === 0}
            className="rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 px-2.5 py-1 text-[11px] font-semibold text-white"
          >
            {t('kiju_training.start_batch_btn')}
          </button>
        </div>

        {isBatchTraining && batchProgress && (
          <div className="space-y-1">
            <div className="text-[11px] text-amber-300">
              {t('kiju_training.batch_running', {
                done: batchProgress.done,
                total: batchProgress.total,
                pos: batchProgress.pos,
              })}
            </div>
            <div className="h-1.5 w-full rounded bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-amber-500 transition-all"
                style={{
                  width: `${Math.round((batchProgress.done / Math.max(1, batchProgress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}
        {batchMessage && (
          <div className="text-[11px] text-emerald-300">{batchMessage}</div>
        )}
      </div>

      {/* Saved Trained Models List */}
      {(meta.generation > 0 || savedModels.length > 0) && (
        <div className="border-t border-slate-700/70 pt-2.5 space-y-1.5">
          <div className="text-[11px] font-semibold text-slate-300">
            {t('kiju_training.saved_models_title')}
          </div>
          <div className="space-y-1 max-h-36 overflow-y-auto">
            {meta.generation > 0 && (
              <div className="flex items-center justify-between gap-2 rounded bg-slate-800/70 px-2 py-1 text-[11px]">
                <span className="truncate text-slate-200">
                  {t('kiju_training.base_model_name')} (Gen {meta.generation})
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {(meta.activeModelId ?? 'base') === 'base' ? (
                    <span className="rounded bg-emerald-900/70 px-1.5 py-0.5 text-[10px] text-emerald-300">
                      {t('kiju_training.active_badge')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleActivateModel('base')}
                      className="rounded bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-slate-600"
                    >
                      {t('kiju_training.activate_btn')}
                    </button>
                  )}
                </div>
              </div>
            )}
            {savedModels.map((m) => {
              const isActive = (meta.activeModelId ?? 'base') === m.id;
              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded bg-slate-800/70 px-2 py-1 text-[11px]"
                >
                  <span className="truncate text-slate-200">
                    {m.name} (Gen {m.generation} / {m.gamesLearned}G)
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {isActive ? (
                      <span className="rounded bg-emerald-900/70 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        {t('kiju_training.active_badge')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleActivateModel(m.id)}
                        className="rounded bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-slate-600"
                      >
                        {t('kiju_training.activate_btn')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleExportModel(m.id, m.id)}
                      className="rounded bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-slate-600"
                    >
                      .kiju-nnue
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteModel(m.id)}
                      className="rounded bg-slate-700 px-1.5 py-0.5 text-[10px] text-rose-300 hover:bg-slate-600"
                    >
                      {t('kiju_training.delete_btn')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
