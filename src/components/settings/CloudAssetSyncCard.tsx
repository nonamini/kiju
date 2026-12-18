/**
 * Optional BYOK Cloud Sync Card for Engine & Opening Book files (Issue #207).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  auth,
  getActiveFirebaseConfig,
  isFirebaseConfigured,
} from '../../services/firebase';
import {
  deleteCloudAsset,
  downloadCloudAssetBytes,
  listCloudAssets,
  uploadCloudAsset,
  type CloudSyncedAsset,
} from '../../services/cloudAssetStorage';
import {
  formatAssetSizeMb,
  validateCloudAssetUpload,
  type CloudAssetKind,
} from '../../utils/cloudAssetSyncPolicy';

export const CloudAssetSyncCard: React.FC = () => {
  const { t } = useTranslation();
  const [assets, setAssets] = useState<CloudSyncedAsset[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const engineInputRef = useRef<HTMLInputElement | null>(null);
  const bookInputRef = useRef<HTMLInputElement | null>(null);

  const hasByokConfig = isFirebaseConfigured();
  const hasStorageBucket = Boolean(getActiveFirebaseConfig().storageBucket);
  const isSignedIn = Boolean(auth?.currentUser);
  const canUseSync = hasByokConfig && hasStorageBucket && isSignedIn;

  const missingNotice = !hasByokConfig
    ? t('cloud_asset_sync.byok_required_notice')
    : !isSignedIn
      ? t('cloud_asset_sync.login_required_notice')
      : !hasStorageBucket
        ? t('cloud_asset_sync.bucket_missing_notice')
        : null;

  const refreshList = useCallback(async () => {
    if (!canUseSync) {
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
  }, [refreshList]);

  const handleFileSelected = async (
    kind: CloudAssetKind,
    file: File | undefined
  ) => {
    if (!file) return;
    setErrorMsg(null);
    const validation = validateCloudAssetUpload(
      file.size,
      hasByokConfig,
      hasStorageBucket
    );
    if (!validation.allowed) {
      setErrorMsg(
        validation.reason === 'too_large'
          ? t('cloud_asset_sync.error_too_large')
          : t('cloud_asset_sync.byok_required_notice')
      );
      return;
    }
    if (validation.requiresWarningConfirm) {
      const ok = window.confirm(
        t('cloud_asset_sync.size_warn_confirm', {
          size: formatAssetSizeMb(file.size),
        })
      );
      if (!ok) return;
    }

    setIsUploading(true);
    try {
      await uploadCloudAsset(kind, file);
      await refreshList();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('cloud_asset_sync.error_upload')
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleDownload = async (asset: CloudSyncedAsset) => {
    try {
      const bytes = await downloadCloudAssetBytes(asset.fullPath);
      const blob = new Blob([bytes]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = asset.name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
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
      <div>
        <h4 className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
          <span>☁️</span>
          <span>{t('cloud_asset_sync.title')}</span>
        </h4>
        <p className="text-[11px] text-slate-400 mt-0.5">
          {t('cloud_asset_sync.subtitle')}
        </p>
      </div>

      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
        ⚠️ {t('cloud_asset_sync.quota_warning')}
      </div>

      {!canUseSync ? (
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-[11px] text-slate-400">
          {missingNotice}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={engineInputRef}
              type="file"
              accept=".nnue,.bin"
              className="hidden"
              onChange={(e) => {
                void handleFileSelected('engine', e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <input
              ref={bookInputRef}
              type="file"
              accept=".db,.sbk"
              className="hidden"
              onChange={(e) => {
                void handleFileSelected('book', e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={isUploading}
              onClick={() => engineInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-xs font-bold text-indigo-200 transition cursor-pointer disabled:opacity-50"
            >
              {isUploading
                ? t('cloud_asset_sync.uploading')
                : t('cloud_asset_sync.upload_engine')}
            </button>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => bookInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-bold text-emerald-200 transition cursor-pointer disabled:opacity-50"
            >
              {isUploading
                ? t('cloud_asset_sync.uploading')
                : t('cloud_asset_sync.upload_book')}
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void refreshList()}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-300 transition cursor-pointer"
            >
              {t('cloud_asset_sync.refresh')}
            </button>
          </div>

          {errorMsg && (
            <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-1.5">
              {errorMsg}
            </div>
          )}

          {assets.length === 0 ? (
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
                    <span className="text-slate-200 truncate">{asset.name}</span>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {formatAssetSizeMb(asset.sizeBytes)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleDownload(asset)}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-sky-300 cursor-pointer"
                    >
                      {t('cloud_asset_sync.download')}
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
        </>
      )}
    </div>
  );
};
