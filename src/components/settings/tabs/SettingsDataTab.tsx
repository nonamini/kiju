// Extracted from SettingsModal.tsx (#250)
import {
  getFolderSyncOptions,
  saveFolderSyncOptions,
  isDirectoryPickerSupported,
  pickSyncDirectory,
  getSavedSyncDirectoryName,
  clearSyncDirectoryHandle,
  writeBackupToSyncDirectory,
  readBackupFromSyncDirectory,
  exportFullBackupBundle,
  mergeFullBackupBundle,
  FullBackupBundle,
} from '../../../utils/folderSyncBackup';

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  collectStorageUsage,
  downloadBackupFile,
  parseBackupJson,
  resetAllAppData,
  restoreBackupData,
  RestoreResult,
  StorageUsageEntry,
} from '../../../utils/appBackup';
import { loadKifuRecords } from '../../../utils/kifuRecordStorage';


const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

/** Maps a raw storage key to its i18n label key (settings.data.keys.*). */
function storageKeyLabelKey(key: string): string {
  switch (key) {
    case 'joseki_tree_kifu_records':
      return 'settings.data.keys.kifu_records';
    case 'joseki_tree_app_settings':
      return 'settings.data.keys.app_settings';
    case 'joseki_tree_custom_engines':
      return 'settings.data.keys.custom_engines';
    case 'joseki_tree_quiz_pool':
      return 'settings.data.keys.quiz_pool';
    case 'joseki_tree_quiz_progress':
      return 'settings.data.keys.quiz_progress';
    case 'joseki_tree_match_history':
      return 'settings.data.keys.match_history';
    case 'joseki_tree_players':
      return 'settings.data.keys.players';
    case 'joseki_tree_custom_tag_groups':
      return 'settings.data.keys.custom_tag_groups';
    case 'joseki_tree_tsumego_pool_v3':
      return 'settings.data.keys.tsumego_pool';
    case 'joseki_tree_tsumego_attempts':
      return 'settings.data.keys.tsumego_attempts';
    case 'joseki_tree_last_session':
      return 'settings.data.keys.last_session';
    case 'joseki_tree_guest_mode':
      return 'settings.data.keys.guest_mode';
    case 'joseki_tree_studio_saved_games':
    case 'joseki_tree_studio_games':
      return 'settings.data.keys.legacy_studio';
    case 'joseki_tree_ingested_games':
      return 'settings.data.keys.legacy_ingested';
    case 'joseki_tree_last_sync':
      return 'settings.data.keys.last_sync';
    default:
      if (key.startsWith('joseki_tree_srs_cards_')) {
        return 'settings.data.keys.srs_cards';
      }
      return '';
  }
}

export const SettingsDataTab: React.FC = () => {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [usageRefreshKey, setUsageRefreshKey] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [syncDirName, setSyncDirName] = useState<string | null>(null);
  const [syncOpts, setSyncOpts] = useState(() => getFolderSyncOptions());
  const [folderSyncMsg, setFolderSyncMsg] = useState<string | null>(null);

  useEffect(() => {
    void getSavedSyncDirectoryName().then(setSyncDirName);
  }, []);

  const usage: StorageUsageEntry[] = React.useMemo(
    () => collectStorageUsage(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [usageRefreshKey]
  );
  const totalBytes = usage.reduce((sum, e) => sum + e.bytes, 0);
  const kifuCount = React.useMemo(() => loadKifuRecords().length, [usageRefreshKey]);

  const handleExport = () => {
    downloadBackupFile();
    setIsError(false);
    setMessage(t('settings.data.export_done'));
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const backup = parseBackupJson(text);
      const result: RestoreResult = restoreBackupData(backup.data);
      setIsError(false);
      setMessage(
        t('settings.data.import_done', {
          keys: result.restoredKeys.length,
          added: result.addedKifuRecords,
          skipped: result.skippedKifuDuplicates,
        })
      );
      setUsageRefreshKey((k) => k + 1);
    } catch {
      setIsError(true);
      setMessage(t('settings.data.import_failed'));
    }
  };

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    resetAllAppData();
    setConfirmReset(false);
    setUsageRefreshKey((k) => k + 1);
    setIsError(false);
    setMessage(t('settings.data.reset_done'));
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-4">
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-semibold text-slate-200">{t('settings.data.usage_title')}</p>
          <span className="text-xs font-mono text-slate-400">{formatBytes(totalBytes)}</span>
        </div>
        {usage.length === 0 ? (
          <p className="text-[11px] text-slate-500">{t('settings.data.usage_empty')}</p>
        ) : (
          <div className="max-h-40 overflow-y-auto">
            <table className="w-full text-[11px]">
              <tbody>
                {usage.map((entry) => {
                  const labelKey = storageKeyLabelKey(entry.key);
                  return (
                    <tr key={entry.key} className="border-t border-slate-800/60">
                      <td className="py-1 pr-2 text-slate-300">
                        <span>{labelKey ? t(labelKey) : entry.key}</span>
                        <span className="block font-mono text-[9px] text-slate-600 truncate" title={entry.key}>
                          {entry.key}
                        </span>
                      </td>
                      <td className="py-1 text-right font-mono text-slate-300 whitespace-nowrap">
                        {formatBytes(entry.bytes)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-200">{t('settings.data.backup_title')}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">{t('settings.data.backup_desc')}</p>
          </div>
          <button
            type="button"
            onClick={handleExport}
            className="shrink-0 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 text-xs font-bold px-3 py-2 transition"
          >
            {t('settings.data.export')}
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-200">{t('settings.data.restore_title')}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">{t('settings.data.restore_desc')}</p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="shrink-0 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 text-xs font-bold px-3 py-2 transition"
          >
            {t('settings.data.import')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportFile(file);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Danger zone: full reset with two-step confirmation (#49) */}
      <div className="rounded-lg border border-rose-900/60 bg-rose-950/20 p-4 space-y-3">
        <div>
          <p className="text-sm font-semibold text-rose-300">{t('settings.data.reset_title')}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{t('settings.data.reset_desc')}</p>
        </div>
        {confirmReset ? (
          <div className="rounded-lg border border-rose-700/60 bg-rose-950/40 p-3 space-y-2">
            <p className="text-xs text-rose-200">
              {t('settings.data.reset_confirm', { keys: usage.length, kifu: kifuCount })}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleReset}
                className="rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold px-3 py-1.5 transition"
              >
                {t('settings.data.reset_yes')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-bold px-3 py-1.5 transition"
              >
                {t('settings.data.reset_cancel')}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleReset}
            className="rounded-lg border border-rose-700/60 bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 text-xs font-bold px-3 py-2 transition"
          >
            {t('settings.data.reset_button')}
          </button>
        )}
      </div>

      {/* Optional Folder Sync & Full JSON Backup */}
      <div className="pt-4 border-t border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-slate-200">
            {t('settings.folder_sync.title')}
          </h4>
          {syncDirName && (
            <span className="text-[11px] text-emerald-400 font-mono">
              📁 {syncDirName}
            </span>
          )}
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          {t('settings.folder_sync.desc')}
        </p>

        {isDirectoryPickerSupported() && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  const name = await pickSyncDirectory();
                  if (name) {
                    setSyncDirName(name);
                    setFolderSyncMsg(t('settings.folder_sync.folder_selected', { name }));
                  }
                } catch {
                  // user cancelled
                }
              }}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition"
            >
              📁 {t('settings.folder_sync.pick_folder')}
            </button>
            {syncDirName && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await writeBackupToSyncDirectory();
                    setFolderSyncMsg(
                      ok
                        ? t('settings.folder_sync.backup_done')
                        : t('settings.folder_sync.action_failed')
                    );
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-semibold transition"
                >
                  💾 {t('settings.folder_sync.backup_now')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await readBackupFromSyncDirectory();
                    setFolderSyncMsg(
                      res
                        ? t('settings.folder_sync.sync_done', {
                            added:
                              res.addedKifu +
                              res.addedTactics +
                              res.addedTsumego +
                              res.addedQuiz,
                            updated:
                              res.updatedKifu +
                              res.updatedTactics +
                              res.updatedTsumego +
                              res.updatedQuiz,
                          })
                        : t('settings.folder_sync.action_failed')
                    );
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 text-xs font-semibold transition"
                >
                  🔄 {t('settings.folder_sync.sync_now')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await clearSyncDirectoryHandle();
                    setSyncDirName(null);
                  }}
                  className="px-2 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800 text-xs transition"
                >
                  {t('settings.folder_sync.clear_folder')}
                </button>
              </>
            )}
          </div>
        )}

        <div className="space-y-1.5 text-xs text-slate-300">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={syncOpts.autoSyncOnStartup}
              onChange={(e) => {
                const next = { ...syncOpts, autoSyncOnStartup: e.target.checked };
                setSyncOpts(next);
                saveFolderSyncOptions(next);
              }}
              className="rounded border-slate-700 bg-slate-900 text-amber-500"
            />
            <span>{t('settings.folder_sync.auto_sync_startup')}</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={syncOpts.autoBackupOnExit}
              onChange={(e) => {
                const next = { ...syncOpts, autoBackupOnExit: e.target.checked };
                setSyncOpts(next);
                saveFolderSyncOptions(next);
              }}
              className="rounded border-slate-700 bg-slate-900 text-amber-500"
            />
            <span>{t('settings.folder_sync.auto_backup_exit')}</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              const bundle = exportFullBackupBundle();
              const blob = new Blob([JSON.stringify(bundle, null, 2)], {
                type: 'application/json',
              });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `joseki-tree-backup-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-semibold transition"
          >
            ⬇️ {t('settings.folder_sync.export_json')}
          </button>
          <label className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-semibold transition cursor-pointer">
            ⬆️ {t('settings.folder_sync.import_json')}
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const text = await file.text();
                  const parsed = JSON.parse(text) as FullBackupBundle;
                  if (parsed && parsed.version === 1 && parsed.appName === 'joseki-tree') {
                    const res = mergeFullBackupBundle(parsed);
                    setFolderSyncMsg(
                      t('settings.folder_sync.sync_done', {
                        added:
                          res.addedKifu +
                          res.addedTactics +
                          res.addedTsumego +
                          res.addedQuiz,
                        updated:
                          res.updatedKifu +
                          res.updatedTactics +
                          res.updatedTsumego +
                          res.updatedQuiz,
                      })
                    );
                  } else {
                    setFolderSyncMsg(t('settings.folder_sync.action_failed'));
                  }
                } catch {
                  setFolderSyncMsg(t('settings.folder_sync.action_failed'));
                }
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {folderSyncMsg && (
          <p className="text-[11px] text-emerald-400">{folderSyncMsg}</p>
        )}
      </div>

      {message && (
        <p className={`text-xs ${isError ? 'text-rose-400' : 'text-emerald-400'}`}>
          {message}
          {message === t('settings.data.reset_done') && (
            <span className="block mt-1 text-slate-400">{t('settings.data.reload_notice')}</span>
          )}
        </p>
      )}
    </div>
  );
};

