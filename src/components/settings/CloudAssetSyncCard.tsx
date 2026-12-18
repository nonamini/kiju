/**
 * Optional Google Drive Cloud Sync Card for Engine & Opening Book files (Issue #207).
 * Downloads from Google Drive and automatically registers into IndexedDB + app profiles.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { auth, isFirebaseConfigured } from '../../services/firebase';
import {
  connectGoogleDrive,
  deleteCloudAsset,
  downloadCloudAssetBytes,
  hasDriveAccessToken,
  listCloudAssets,
  type CloudSyncedAsset,
} from '../../services/cloudAssetStorage';
import { formatAssetSizeMb } from '../../utils/cloudAssetSyncPolicy';
import { saveBookBlobProfile } from '../../utils/yaneuraBookDb';
import {
  formatEngineSizeBytes,
  saveCustomEngineProfile,
} from '../../engine/engineConfig';
import { saveCustomEngineModelBinary } from '../../engine/customEngineModelStore';

export interface CloudAssetSyncCardProps {
  refreshTrigger?: number;
  onAssetInstalled?: () => void;
}

export const CloudAssetSyncCard: React.FC<CloudAssetSyncCardProps> = ({
  refreshTrigger = 0,
  onAssetInstalled,
}) => {
  const { t } = useTranslation();
  const [assets, setAssets] = useState<CloudSyncedAsset[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [installingPath, setInstallingPath] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(() => hasDriveAccessToken());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const hasFirebase = isFirebaseConfigured();
  const isSignedIn = Boolean(auth?.currentUser);
  const canUseSync = hasFirebase && isSignedIn;

  const missingNotice = !hasFirebase
    ? t('cloud_asset_sync.byok_required_notice')
    : !isSignedIn
      ? t('cloud_asset_sync.login_required_notice')
      : null;

  const refreshList = useCallback(async () => {
    const connected = hasDriveAccessToken();
    setIsConnected(connected);
    if (!canUseSync || !connected) {
      setAssets([]);
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const list = await listCloudAssets();
      setAssets(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  }, [canUseSync]);

  useEffect(() => {
    void refreshList();
  }, [refreshList, refreshTrigger]);

  const handleConnectDrive = async () => {
    setErrorMsg(null);
    try {
      await connectGoogleDrive();
      setIsConnected(true);
      await refreshList();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInstallAsset = async (asset: CloudSyncedAsset) => {
    setInstallingPath(asset.fullPath);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const bytes = await downloadCloudAssetBytes(asset.fullPath);
      const label = asset.displayLabel || asset.name;
      if (asset.kind === 'engine') {
        const modelId = `cloud_nnue_${Date.now()}`;
        await saveCustomEngineModelBinary({
          id: modelId,
          nnFileName: asset.name,
          nnBuffer: bytes,
          sizeBytes: bytes.byteLength,
          createdAt: new Date().toISOString(),
        });
        saveCustomEngineProfile({
          id: modelId,
          displayName: label,
          author: 'Cloud Sync',
          architecture: 'NNUE',
          transportType: 'custom-nnue',
          customModelId: modelId,
          sizeBytes: bytes.byteLength,
          sizeFormatted: formatEngineSizeBytes(bytes.byteLength),
          createdAt: new Date().toISOString(),
        });
      } else {
        await saveBookBlobProfile(asset.name, bytes, asset.displayLabel);
      }
      onAssetInstalled?.();
      setSuccessMsg(t('cloud_asset_sync.installed_success', { name: label }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setInstallingPath(null);
    }
  };

  const handleDelete = async (asset: CloudSyncedAsset) => {
    try {
      await deleteCloudAsset(asset.fullPath);
      await refreshList();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
            <span>☁️</span>
            <span>{t('cloud_asset_sync.cloud_files_title')}</span>
          </h4>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {t('cloud_asset_sync.subtitle')}
          </p>
        </div>
        {canUseSync && (
          <div className="flex items-center gap-1.5 shrink-0">
            {!isConnected ? (
              <button
                type="button"
                onClick={() => void handleConnectDrive()}
                className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-[11px] font-bold text-sky-200 transition cursor-pointer"
              >
                {t('cloud_asset_sync.connect_drive')}
              </button>
            ) : (
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void refreshList()}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-300 transition cursor-pointer"
              >
                {t('cloud_asset_sync.refresh')}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
        ⚠️ {t('cloud_asset_sync.quota_warning')}
      </div>

      {!canUseSync ? (
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-[11px] text-slate-400">
          {missingNotice}
        </div>
      ) : (
        <div className="space-y-2">
          {errorMsg && (
            <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-1.5">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-1.5">
              ✓ {successMsg}
            </div>
          )}

          {!isConnected ? (
            <div className="text-[11px] text-slate-400 py-1">
              {t('cloud_asset_sync.drive_not_connected_hint')}
            </div>
          ) : assets.length === 0 ? (
            <div className="text-[11px] text-slate-500 py-1">
              {t('cloud_asset_sync.empty')}
            </div>
          ) : (
            <div className="space-y-1.5">
              {assets.map((asset) => (
                <div
                  key={asset.fullPath}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-xs"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-300">
                      {asset.kind}
                    </span>
                    <span className="text-slate-200 truncate">
                      {asset.displayLabel
                        ? `${asset.displayLabel} (${asset.name})`
                        : asset.name}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {formatAssetSizeMb(asset.sizeBytes)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={installingPath !== null}
                      onClick={() => void handleInstallAsset(asset)}
                      className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-[11px] font-bold text-sky-200 cursor-pointer disabled:opacity-50"
                    >
                      {installingPath === asset.fullPath
                        ? t('cloud_asset_sync.installing')
                        : t('cloud_asset_sync.download')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(asset)}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-900/50 text-[11px] text-rose-300 cursor-pointer"
                    >
                      {t('cloud_asset_sync.delete')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
