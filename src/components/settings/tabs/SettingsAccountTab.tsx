// Extracted from SettingsModal.tsx (#250)

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../hooks/useAuth';
import { AuthStatusButton } from '../../auth/AuthStatusButton';
import {
  getLastSyncInfo,
  LastSyncInfo,
  syncKifuRecordsWithCloud,
  getFirestoreSyncDiagnostics,
  isQuotaExceededError,
} from '../../../services/firestoreKifuSync';
import {
  getActiveFirebaseConfig,
  getCustomFirebaseConfig,
  saveCustomFirebaseConfig,
  clearCustomFirebaseConfig,
} from '../../../services/firebase';
import { parseFirebaseConfigInput } from '../../../utils/firebaseConfigParser';


export const SettingsAccountTab: React.FC = () => {
  const { t } = useTranslation();
  const { user, isConfigured, isLoading, error: authError } = useAuth();
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [isSyncError, setIsSyncError] = useState(false);
  const [lastSync, setLastSync] = useState<LastSyncInfo | null>(() => getLastSyncInfo());

  // Custom Firebase configuration state (BYOF)
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [configInput, setConfigInput] = useState('');
  const [byofMessage, setByofMessage] = useState<string | null>(null);
  const [isByofError, setIsByofError] = useState(false);
  const [isRulesCopied, setIsRulesCopied] = useState(false);
  const [showUid, setShowUid] = useState(false);

  const activeConfig = getActiveFirebaseConfig();
  const hasCustomConfig = Boolean(getCustomFirebaseConfig());

  const canSync = isConfigured && Boolean(user?.uid) && !user?.uid?.startsWith('sandbox-');

  const handleSaveCustomFirebase = () => {
    setByofMessage(null);
    setIsByofError(false);
    const parsed = parseFirebaseConfigInput(configInput);
    if (!parsed) {
      setIsByofError(true);
      setByofMessage(t('settings.account.byof_invalid_config'));
      return;
    }
    saveCustomFirebaseConfig(parsed);
    setConfigInput('');
    setIsConfigOpen(false);
    setByofMessage(t('settings.account.byof_save_success'));
  };

  const handleClearCustomFirebase = () => {
    setByofMessage(null);
    setIsByofError(false);
    clearCustomFirebaseConfig();
    setConfigInput('');
    setIsConfigOpen(false);
    setByofMessage(t('settings.account.byof_clear_success'));
  };

  const handleSync = async () => {
    if (!user?.uid || isSyncing) return;
    setIsSyncing(true);
    setSyncMessage(null);
    setIsSyncError(false);
    try {
      const result = await syncKifuRecordsWithCloud(user.uid);
      setLastSync(getLastSyncInfo());
      setSyncMessage(
        t('settings.account.sync_done', {
          pulled: result.pulled,
          pushed: result.pushed,
          migrated: result.migrated,
        })
      );
    } catch (err) {
      setIsSyncError(true);
      setSyncMessage(
        isQuotaExceededError(err)
          ? t('settings.account.sync_quota_exceeded')
          : t('settings.account.sync_failed')
      );
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Account status */}
      <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-4 space-y-2">
        <p className="text-sm font-semibold text-slate-200">{t('settings.account.status_title')}</p>
        {isLoading ? (
          <p className="text-xs text-slate-400">{t('settings.account.loading')}</p>
        ) : !isConfigured ? (
          <p className="text-xs text-slate-400">{t('settings.account.not_configured')}</p>
        ) : user ? (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-slate-100 font-medium truncate">
                {user.displayName || user.email || user.uid}
              </p>
              {user.email && user.displayName && (
                <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
              )}
            </div>
            <AuthStatusButton />
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-400">{t('settings.account.signed_out')}</p>
            <AuthStatusButton />
          </div>
        )}
        {authError && (
          <div className="mt-2 rounded border border-rose-500/40 bg-rose-950/40 px-2.5 py-2 text-[11px] font-mono text-rose-200 break-all">
            {authError}
          </div>
        )}
      </div>

      {/* Cloud sync */}
      <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-4 space-y-3">
        <div>
          <p className="text-sm font-semibold text-slate-200">{t('settings.account.sync_title')}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{t('settings.account.sync_desc')}</p>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="text-[11px] text-slate-400">
            {lastSync ? (
              <span>
                {t('settings.account.last_sync', {
                  time: new Date(lastSync.syncedAt).toLocaleString(),
                })}
              </span>
            ) : (
              <span>{t('settings.account.never_synced')}</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleSync()}
            disabled={!canSync || isSyncing}
            className="shrink-0 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-bold px-3 py-2 transition"
          >
            {isSyncing ? t('settings.account.sync_running') : t('settings.account.sync_now')}
          </button>
        </div>

        {!canSync && isConfigured && !isLoading && (
          <p className="text-[11px] text-slate-500">{t('settings.account.sync_requires_login')}</p>
        )}
        {syncMessage && (
          <p className={`text-xs ${isSyncError ? 'text-rose-400' : 'text-emerald-400'}`}>
            {syncMessage}
          </p>
        )}

        {(() => {
          const diag = getFirestoreSyncDiagnostics();
          return (
            <div className="pt-2 border-t border-slate-800/80 space-y-1 text-[11px] text-slate-400">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {t('settings.account.sync_diag_reads', {
                    reads: diag.sessionReads,
                    budget: diag.sessionBudget,
                  })}
                </span>
                {diag.isBlocked && diag.retryAfterMs > 0 && (
                  <span className="text-amber-300 font-semibold">
                    {t('settings.account.sync_diag_backoff', {
                      seconds: Math.ceil(diag.retryAfterMs / 1000),
                    })}
                  </span>
                )}
              </div>
              {diag.recentErrors.length > 0 && (
                <div className="space-y-0.5 text-[10px] text-rose-300/90 font-mono">
                  <div className="text-slate-400 font-sans">
                    {t('settings.account.sync_diag_errors_title')}
                  </div>
                  {diag.recentErrors.slice(0, 3).map((e, idx) => (
                    <div key={`${e.collection}-${idx}`} className="truncate">
                      [{e.collection}] {e.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Custom Firebase configuration (BYOF: Bring Your Own Firebase) */}
      <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-slate-200">{t('settings.account.byof_title')}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">{t('settings.account.byof_desc')}</p>
          </div>
          <div className="shrink-0">
            {isConfigured && activeConfig.projectId ? (
              <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400 border border-emerald-500/30">
                {t('settings.account.byof_status_connected', { projectId: activeConfig.projectId })}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-400 border border-slate-700">
                {t('settings.account.byof_status_local')}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsConfigOpen((v) => !v)}
          className="text-xs text-amber-400 hover:text-amber-300 underline font-medium transition"
        >
          {isConfigOpen
            ? t('settings.account.byof_close_config')
            : t('settings.account.byof_open_config')}
        </button>

        {isConfigOpen && (
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                {t('settings.account.byof_input_label')}
              </label>
              <textarea
                value={configInput}
                onChange={(e) => setConfigInput(e.target.value)}
                placeholder={t('settings.account.byof_input_placeholder')}
                rows={5}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-amber-500/60 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSaveCustomFirebase}
                className="rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 text-xs font-bold px-3 py-1.5 transition"
              >
                {t('settings.account.byof_save_btn')}
              </button>
              {hasCustomConfig && (
                <button
                  type="button"
                  onClick={handleClearCustomFirebase}
                  className="rounded-lg border border-rose-700/60 bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 text-xs font-bold px-3 py-1.5 transition"
                >
                  {t('settings.account.byof_clear_btn')}
                </button>
              )}
            </div>
          </div>
        )}

        {byofMessage && (
          <p className={`text-xs ${isByofError ? 'text-rose-400' : 'text-emerald-400'}`}>
            {byofMessage}
          </p>
        )}

        {user?.uid && (
          <div className="mt-2 p-2.5 rounded-lg bg-slate-950/60 border border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-400 flex items-center gap-1.5">
                UID:{' '}
                <code className="text-slate-200 font-mono">
                  {showUid ? user.uid : '••••••••••••'}
                </code>
                <button
                  type="button"
                  onClick={() => setShowUid((v) => !v)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[10px]"
                  aria-label="Toggle UID visibility"
                >
                  {showUid ? '🙈' : '👁️'}
                </button>
              </span>
              <button
                type="button"
                onClick={() => {
                  const rules = [
                    "rules_version = '2';",
                    'service cloud.firestore {',
                    '  match /databases/{database}/documents {',
                    '    match /users/{userId}/{document=**} {',
                    '      allow read, write: if request.auth != null',
                    '        && request.auth.uid == userId',
                    `        && request.auth.uid == "${user.uid}";`,
                    '    }',
                    '  }',
                    '}',
                  ].join('\n');
                  void navigator.clipboard.writeText(rules);
                  setIsRulesCopied(true);
                  window.setTimeout(() => setIsRulesCopied(false), 2500);
                }}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-[11px] font-semibold transition shrink-0"
              >
                {isRulesCopied
                  ? t('settings.account.byof_copy_rules_done')
                  : t('settings.account.byof_copy_rules_btn')}
              </button>
            </div>
          </div>
        )}

        {/* Optional Folder Sync removed from Account tab (moved to Data Management tab) */}
      </div>
    </div>
  );
};

