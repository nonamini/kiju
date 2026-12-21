import { ByokLlmSettingsSection } from '../ByokLlmSettingsSection';
// Extracted from SettingsModal.tsx (#250)
import { CloudAssetSyncCard } from '.././CloudAssetSyncCard';
import {
  connectGoogleDrive,
  hasDriveAccessToken,
  uploadCloudAsset,
} from '../../../services/cloudAssetStorage';
import {
  formatAssetSizeMb,
  validateCloudAssetUpload,
} from '../../../utils/cloudAssetSyncPolicy';
import {
  BookProfile,
  loadBookProfiles,
  pickBookFileHandleOnly,
  saveRegisteredBookProfile,
  removeBookProfile,
  getBookFileByProfileId,
  isBookFilePickerSupported,
} from '../../../utils/yaneuraBookDb';

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettings } from '../../../contexts/SettingsContext';
import { AiSparringProfilePanel } from '../../sparring/AiSparringProfilePanel';
import {
  AiSparringProfile,
  deleteCustomAiSparringProfile,
  loadAiSparringProfiles,
  loadSelectedAiSparringProfileId,
  saveCustomAiSparringProfile,
  saveSelectedAiSparringProfileId,
  subscribeAiSparringProfilesChange,
} from '../../../utils/aiSparringPersonality';
import {
  CloudAnalysisLevelSetting,
} from '../../../utils/appSettingsStorage';
import {
  DEFAULT_ENGINE_ID,
  deleteCustomEngineProfile,
  EngineId,
  EngineProfile,
  formatEngineSizeBytes,
  getAllEngineProfiles,
  parseEngineTagJson,
  parseEvalOptionsTxt,
  probeWebSocketUsiEngine,
  resolveEngineDescription,
  resolveEngineDisplayName,
  saveCustomEngineProfile,
  subscribeEngineRegistryChange,
} from '../../../engine/engineConfig';
import {
  deleteCustomEngineModelBinary,
  saveCustomEngineModelBinary,
  loadCustomEngineModelBinary,
} from '../../../engine/customEngineModelStore';
import {
  pickLocalUsiExecutable,
  probeLocalUsiExecutable,
} from '../../../engine/localUsiRuntime';
import { getSharedEngineBridge } from '../../../engine/shogiEngineBridge';
import {
  auth,
  isFirebaseConfigured,
} from '../../../services/firebase';


const DEPTH_OPTIONS = [8, 10, 12, 16];

interface EngineMetadataFormValues {
  name: string;
  author: string;
  architecture: string;
  description: string;
}

interface EngineMetadataFieldsProps {
  values: EngineMetadataFormValues;
  onChange: (next: EngineMetadataFormValues) => void;
  onTagLoaded?: (tagFileName: string, rawTag: Record<string, unknown>) => void;
  onTagError?: () => void;
  loadedTagFileName?: string | null;
}

const EngineMetadataFields: React.FC<EngineMetadataFieldsProps> = ({
  values,
  onChange,
  onTagLoaded,
  onTagError,
  loadedTagFileName,
}) => {
  const { t } = useTranslation();
  const tagInputRef = useRef<HTMLInputElement>(null);

  const handleLoadTagFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseEngineTagJson(text);
      onChange({
        name: parsed.displayName ?? values.name,
        author: parsed.author ?? values.author,
        architecture: parsed.architecture ?? values.architecture,
        description: parsed.description ?? values.description,
      });
      onTagLoaded?.(file.name, parsed.raw);
    } catch {
      onTagError?.();
    } finally {
      if (tagInputRef.current) tagInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="px-3 py-1.5 rounded-lg bg-amber-950/50 hover:bg-amber-900/60 text-amber-200 border border-amber-700/60 text-xs font-semibold cursor-pointer transition inline-flex items-center gap-1.5">
          <span>🏷️</span>
          <span>{t('settings.ai.tag_json_load_btn')}</span>
          <input
            ref={tagInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleLoadTagFile(e)}
            className="hidden"
          />
        </label>
        {loadedTagFileName && (
          <span className="text-[11px] text-amber-300 font-mono truncate max-w-full">
            ✓ {t('settings.ai.tag_json_loaded', { name: loadedTagFileName })}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">
            {t('settings.ai.engine_name_label')}
          </label>
          <input
            type="text"
            value={values.name}
            onChange={(e) => onChange({ ...values, name: e.target.value })}
            placeholder={t('settings.ai.engine_name_placeholder')}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 focus:border-amber-500/60 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">
            {t('settings.ai.engine_author_label')}
          </label>
          <input
            type="text"
            value={values.author}
            onChange={(e) => onChange({ ...values, author: e.target.value })}
            placeholder={t('settings.ai.engine_author_placeholder')}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 focus:border-amber-500/60 focus:outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">
            {t('settings.ai.engine_arch_label')}
          </label>
          <input
            type="text"
            value={values.architecture}
            onChange={(e) => onChange({ ...values, architecture: e.target.value })}
            placeholder={t('settings.ai.engine_arch_placeholder')}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 focus:border-amber-500/60 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">
            {t('settings.ai.engine_desc_label')}
          </label>
          <input
            type="text"
            value={values.description}
            onChange={(e) => onChange({ ...values, description: e.target.value })}
            placeholder={t('settings.ai.engine_desc_placeholder')}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 focus:border-amber-500/60 focus:outline-none"
          />
        </div>
      </div>

      <div className="rounded-lg bg-slate-900/70 border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-400 truncate">
        <span className="text-slate-500 mr-1.5">{t('settings.ai.credit_preview_label')}</span>
        <span className="text-slate-200 font-medium">{values.name || '---'}</span>
        <span>
          {' '}
          — {values.author || 'Custom Author'} ({values.architecture || 'Custom USI'})
        </span>
      </div>
    </div>
  );
};

export const SettingsAiTab: React.FC = () => {
  const { t } = useTranslation();
  const { settings, updateSettings } = useSettings();
  const [engines, setEngines] = useState<EngineProfile[]>(() => getAllEngineProfiles());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [sparringProfiles, setSparringProfiles] = useState<AiSparringProfile[]>(() =>
    loadAiSparringProfiles()
  );
  const [selectedSparringProfileId, setSelectedSparringProfileId] = useState<string>(() =>
    loadSelectedAiSparringProfileId()
  );
  const [bookProfiles, setBookProfiles] = useState<BookProfile[]>(() => loadBookProfiles());
  const [newBookName, setNewBookName] = useState('');
  const [pendingBookHandle, setPendingBookHandle] =
    useState<Awaited<ReturnType<typeof pickBookFileHandleOnly>>>(null);

  // Existing custom engine inline tag/credit editor state
  const [editingEngineId, setEditingEngineId] = useState<string | null>(null);
  const [cloudSyncingId, setCloudSyncingId] = useState<string | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [cloudRefreshTrigger, setCloudRefreshTrigger] = useState<number>(0);

  const canCloudSync = isFirebaseConfigured() && Boolean(auth?.currentUser);

  const performInlineCloudUpload = async (
    itemId: string,
    kind: 'book' | 'engine',
    file: File,
    displayLabel?: string
  ) => {
    const validation = validateCloudAssetUpload(
      file.size,
      isFirebaseConfigured(),
      true
    );
    if (!validation.allowed) {
      setCloudSyncError(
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
    setCloudSyncingId(itemId);
    setCloudSyncError(null);
    try {
      if (!hasDriveAccessToken()) {
        await connectGoogleDrive();
      }
      await uploadCloudAsset(kind, file, displayLabel);
      setCloudRefreshTrigger((n) => n + 1);
    } catch (err) {
      setCloudSyncError(
        err instanceof Error ? err.message : t('cloud_asset_sync.error_upload')
      );
    } finally {
      setCloudSyncingId(null);
    }
  };

  const handleSyncBookToCloud = async (bp: BookProfile) => {
    setCloudSyncError(null);
    const file = await getBookFileByProfileId(bp.id);
    if (!file) {
      setCloudSyncError(t('cloud_asset_sync.error_file_not_found'));
      return;
    }
    await performInlineCloudUpload(bp.id, 'book', file, bp.name);
  };

  const handleSyncEngineToCloud = async (eng: EngineProfile) => {
    setCloudSyncError(null);
    const stored = await loadCustomEngineModelBinary(
      eng.customModelId || eng.id
    );
    if (!stored) {
      setCloudSyncError(t('cloud_asset_sync.error_file_not_found'));
      return;
    }
    const file = new File([stored.nnBuffer], stored.nnFileName);
    await performInlineCloudUpload(
      eng.id,
      'engine',
      file,
      resolveEngineDisplayName(eng, t)
    );
  };
  const [editMeta, setEditMeta] = useState<EngineMetadataFormValues>({
    name: '',
    author: '',
    architecture: '',
    description: '',
  });
  const [editTagFileName, setEditTagFileName] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  // Add custom engine form state (#141, #142, #143): decoupled binary/endpoint and tag/credit metadata
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<'local-exe' | 'custom-nnue' | 'websocket-usi'>(
    'local-exe'
  );
  const [exePath, setExePath] = useState('');
  const [wsUrl, setWsUrl] = useState('ws://localhost:9000');
  const [isProbing, setIsProbing] = useState(false);

  // Section 1: binary files
  const [selectedNnFile, setSelectedNnFile] = useState<File | null>(null);
  const [selectedProgressFile, setSelectedProgressFile] = useState<File | null>(null);
  const [fvScale, setFvScale] = useState<number | undefined>(undefined);
  const nnueInputRef = useRef<HTMLInputElement>(null);
  const auxInputRef = useRef<HTMLInputElement>(null);

  // Section 2: tag / credit metadata (independent from binary selection)
  const [metaValues, setMetaValues] = useState<EngineMetadataFormValues>({
    name: '',
    author: '',
    architecture: '',
    description: '',
  });
  const [loadedTagFileName, setLoadedTagFileName] = useState<string | null>(null);
  const [parsedTagJson, setParsedTagJson] = useState<Record<string, unknown> | undefined>(undefined);

  const [formMessage, setFormMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);

  useEffect(() => {
    setEngines(getAllEngineProfiles());
    return subscribeEngineRegistryChange(() => {
      setEngines(getAllEngineProfiles());
    });
  }, []);

  useEffect(() => {
    return subscribeAiSparringProfilesChange(() => {
      setSparringProfiles(loadAiSparringProfiles());
      setSelectedSparringProfileId(loadSelectedAiSparringProfileId());
    });
  }, []);

  const handleEngineChange = (engineId: EngineId) => {
    updateSettings({ defaultEngineId: engineId });
    // Apply immediately when the engine bridge is already running (#47).
    getSharedEngineBridge().setConfiguredEngine(engineId);
  };

  const handleDeleteCustomEngine = async (eng: EngineProfile) => {
    if (eng.customModelId) {
      await deleteCustomEngineModelBinary(eng.customModelId);
    }
    deleteCustomEngineProfile(eng.id);
    if (editingEngineId === eng.id) {
      setEditingEngineId(null);
    }
    if (settings.defaultEngineId === eng.id) {
      handleEngineChange(DEFAULT_ENGINE_ID);
    }
    setConfirmDeleteId(null);
  };

  const handleStartEditMeta = (eng: EngineProfile) => {
    setConfirmDeleteId(null);
    if (editingEngineId === eng.id) {
      setEditingEngineId(null);
      return;
    }
    setEditingEngineId(eng.id);
    setEditMeta({
      name: eng.displayName ?? resolveEngineDisplayName(eng, t),
      author: eng.author,
      architecture: eng.architecture,
      description: eng.description ?? '',
    });
    setEditTagFileName(null);
    setEditError(null);
  };

  const handleSaveEditedMeta = (eng: EngineProfile) => {
    const trimmedName = editMeta.name.trim();
    if (!trimmedName) {
      setEditError(t('settings.ai.engine_name_required'));
      return;
    }
    saveCustomEngineProfile({
      ...eng,
      displayName: trimmedName,
      author: editMeta.author.trim() || eng.author,
      architecture: editMeta.architecture.trim() || eng.architecture,
      description: editMeta.description.trim() || undefined,
    });
    setEditingEngineId(null);
    setEditError(null);
  };

  const handleProbeWebSocket = async () => {
    setIsProbing(true);
    setFormMessage(null);
    try {
      const info = await probeWebSocketUsiEngine(wsUrl);
      setMetaValues((prev) => ({
        ...prev,
        name: info.name || prev.name,
        author: info.author || prev.author,
        architecture: prev.architecture || 'External USI (WebSocket)',
      }));
      setFormMessage({ type: 'ok', text: t('settings.ai.ws_probe_ok') });
    } catch {
      setFormMessage({ type: 'err', text: t('settings.ai.ws_probe_fail') });
    } finally {
      setIsProbing(false);
    }
  };

  const handleBrowseLocalExe = async () => {
    setFormMessage(null);
    try {
      const picked = await pickLocalUsiExecutable();
      if (picked) {
        setExePath(picked);
        const fileName = picked.split(/[\\/]/).pop() ?? picked;
        setMetaValues((prev) =>
          prev.name.trim().length > 0
            ? prev
            : { ...prev, name: fileName.replace(/\.(exe|bin)$/i, '') }
        );
      }
    } catch (err) {
      setFormMessage({
        type: 'err',
        text: err instanceof Error ? err.message : t('settings.ai.exe_probe_fail'),
      });
    }
  };

  const handleProbeLocalExe = async () => {
    const trimmed = exePath.trim();
    if (!trimmed) {
      setFormMessage({ type: 'err', text: t('settings.ai.exe_path_required') });
      return;
    }
    setIsProbing(true);
    setFormMessage(null);
    try {
      const info = await probeLocalUsiExecutable(trimmed);
      setMetaValues((prev) => ({
        ...prev,
        name: info.name || prev.name,
        author: info.author || prev.author,
        architecture: prev.architecture || 'Local USI Executable (.exe)',
      }));
      setFormMessage({ type: 'ok', text: t('settings.ai.exe_probe_ok') });
    } catch (err) {
      setFormMessage({
        type: 'err',
        text: err instanceof Error ? err.message : t('settings.ai.exe_probe_fail'),
      });
    } finally {
      setIsProbing(false);
    }
  };

  const handleSelectNnFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedNnFile(file);
    // Only fill display name from filename if user hasn't entered one or loaded tag.json
    setMetaValues((prev) =>
      prev.name.trim().length > 0
        ? prev
        : { ...prev, name: file.name.replace(/\.(bin|nnue)$/i, '') }
    );
    setFormMessage(null);
    if (nnueInputRef.current) nnueInputRef.current.value = '';
  };

  const handleSelectAuxFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    for (const file of files) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.txt')) {
        try {
          const parsedOpts = parseEvalOptionsTxt(await file.text());
          if (parsedOpts.fvScale !== undefined) {
            setFvScale(parsedOpts.fvScale);
          }
        } catch (err) {
          console.warn('[SettingsAiTab] Failed to parse eval options:', err);
        }
      } else if (lower.endsWith('.bin')) {
        setSelectedProgressFile(file);
      }
    }
    setFormMessage(null);
    if (auxInputRef.current) auxInputRef.current.value = '';
  };

  const handleRegisterCustomEngine = async () => {
    const trimmedName = metaValues.name.trim();
    if (!trimmedName) {
      setFormMessage({ type: 'err', text: t('settings.ai.engine_name_required') });
      return;
    }

    setIsRegistering(true);
    setFormMessage(null);
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();

    try {
      if (addMode === 'local-exe') {
        const trimmedExe = exePath.trim();
        if (!trimmedExe) {
          setFormMessage({ type: 'err', text: t('settings.ai.exe_path_required') });
          return;
        }
        saveCustomEngineProfile({
          id,
          displayName: trimmedName,
          author: metaValues.author.trim() || 'Custom USI Engine',
          architecture: metaValues.architecture.trim() || 'Local USI Executable (.exe)',
          description: metaValues.description.trim() || trimmedExe,
          isBuiltin: false,
          transportType: 'local-exe',
          exePath: trimmedExe,
          sizeBytes: 0,
          sizeFormatted: 'Local .exe',
          createdAt: now,
        });
      } else if (addMode === 'websocket-usi') {
        const trimmedUrl = wsUrl.trim();
        if (!trimmedUrl.startsWith('ws://') && !trimmedUrl.startsWith('wss://')) {
          setFormMessage({ type: 'err', text: t('settings.ai.ws_probe_fail') });
          return;
        }
        saveCustomEngineProfile({
          id,
          displayName: trimmedName,
          author: metaValues.author.trim() || 'Custom USI Engine',
          architecture: metaValues.architecture.trim() || 'External USI (WebSocket)',
          description: metaValues.description.trim() || trimmedUrl,
          isBuiltin: false,
          transportType: 'websocket-usi',
          wsUrl: trimmedUrl,
          sizeBytes: 0,
          sizeFormatted: 'WebSocket',
          createdAt: now,
        });
      } else {
        if (!selectedNnFile) {
          setFormMessage({ type: 'err', text: t('settings.ai.nnue_missing_error') });
          return;
        }
        const nnBuffer = await selectedNnFile.arrayBuffer();
        const progressBuffer = selectedProgressFile
          ? await selectedProgressFile.arrayBuffer()
          : undefined;
        const totalSize = nnBuffer.byteLength + (progressBuffer?.byteLength ?? 0);

        await saveCustomEngineModelBinary({
          id,
          nnFileName: selectedNnFile.name,
          nnBuffer,
          progressFileName: selectedProgressFile?.name,
          progressBuffer,
          tagJson: parsedTagJson,
          sizeBytes: totalSize,
          createdAt: now,
        });

        saveCustomEngineProfile({
          id,
          displayName: trimmedName,
          author: metaValues.author.trim() || 'Custom NNUE Author',
          architecture: metaValues.architecture.trim() || 'User NNUE Model (IndexedDB)',
          description: metaValues.description.trim() || selectedNnFile.name,
          isBuiltin: false,
          transportType: 'custom-nnue',
          customModelId: id,
          fvScale,
          sizeBytes: totalSize,
          sizeFormatted: formatEngineSizeBytes(totalSize),
          createdAt: now,
        });
      }

      setFormMessage({
        type: 'ok',
        text: t('settings.ai.engine_registered', { name: trimmedName }),
      });
      setMetaValues({ name: '', author: '', architecture: '', description: '' });
      setLoadedTagFileName(null);
      setParsedTagJson(undefined);
      setExePath('');
      setSelectedNnFile(null);
      setSelectedProgressFile(null);
      setFvScale(undefined);
    } catch (err) {
      console.error('[SettingsAiTab] Failed to register engine:', err);
      setFormMessage({ type: 'err', text: t('settings.ai.nnue_missing_error') });
    } finally {
      setIsRegistering(false);
    }
  };

  const renderTransportBadge = (eng: EngineProfile) => {
    if (eng.transportType === 'local-exe') {
      return (
        <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 text-[10px] font-semibold">
          {t('settings.ai.badge_local_exe')}
        </span>
      );
    }
    if (eng.transportType === 'websocket-usi') {
      return (
        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[10px] font-semibold">
          {t('settings.ai.badge_websocket_usi')}
        </span>
      );
    }
    if (eng.transportType === 'custom-nnue') {
      return (
        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
          {t('settings.ai.badge_custom_nnue')}
        </span>
      );
    }
    return (
      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 text-[10px] font-semibold">
        {t('settings.ai.badge_builtin_wasm')}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Opening Book (.db) Registry */}
      <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2.5">
        <h4 className="text-xs font-bold text-slate-200">{t('settings.ai.book_title')}</h4>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          {t('settings.ai.book_desc')}
        </p>
        {isBookFilePickerSupported() && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                readOnly
                value={pendingBookHandle?.name ?? ''}
                placeholder="user_book1.db"
                className="flex-1 min-w-[160px] rounded-lg border border-slate-700 bg-slate-900/80 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    const h = await pickBookFileHandleOnly();
                    if (h) {
                      setPendingBookHandle(h);
                      if (!newBookName.trim()) {
                        setNewBookName(h.name.replace(/\.(db|txt)$/i, ''));
                      }
                    }
                  } catch {
                    // user cancelled
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition"
              >
                📁 {t('settings.ai.browse_btn', '参照...')}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={newBookName}
                onChange={(e) => setNewBookName(e.target.value)}
                placeholder={t('settings.ai.book_name_placeholder', '定跡DB名（任意）')}
                className="flex-1 min-w-[160px] rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:border-amber-500/60 focus:outline-none"
              />
              <button
                type="button"
                disabled={!pendingBookHandle}
                onClick={async () => {
                  if (!pendingBookHandle) return;
                  await saveRegisteredBookProfile(pendingBookHandle, newBookName);
                  setBookProfiles(loadBookProfiles());
                  setPendingBookHandle(null);
                  setNewBookName('');
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-bold transition"
              >
                + {t('settings.ai.book_register_btn', '定跡DBを登録')}
              </button>
            </div>
          </div>
        )}
        {bookProfiles.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {bookProfiles.map((bp) => (
              <div
                key={bp.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/70 border border-slate-800 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-slate-200">{bp.name}</span>
                  <span className="ml-2 text-[11px] text-slate-400 font-mono">
                    ({bp.fileName})
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {canCloudSync && (
                    <button
                      type="button"
                      disabled={cloudSyncingId !== null}
                      onClick={() => void handleSyncBookToCloud(bp)}
                      className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                      title={t('cloud_asset_sync.sync_btn')}
                    >
                      {cloudSyncingId === bp.id ? '...' : '☁️'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await removeBookProfile(bp.id);
                      setBookProfiles(loadBookProfiles());
                    }}
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-rose-900/50 text-slate-300 hover:text-rose-300 text-[11px]"
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div>
        <label className="block text-xs font-semibold text-slate-400 mb-2">
          {t('settings.ai.default_engine')}
        </label>
        <div className="space-y-2">
          {engines.map((eng) => {
            const isSelected = settings.defaultEngineId === eng.id;
            const isEditing = editingEngineId === eng.id;
            return (
              <div
                key={eng.id}
                className={`w-full rounded-lg border transition ${
                  isSelected
                    ? 'border-amber-500/60 bg-amber-500/10'
                    : 'border-slate-700 bg-slate-950/50 hover:border-slate-600'
                }`}
              >
                <div className="flex items-stretch gap-2">
                  <button
                    type="button"
                    onClick={() => handleEngineChange(eng.id)}
                    className="flex-1 text-left px-3 py-2.5 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-semibold text-slate-100 truncate">
                          {resolveEngineDisplayName(eng, t)}
                        </span>
                        {renderTransportBadge(eng)}
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono shrink-0">
                        {eng.author} · {eng.sizeFormatted}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {resolveEngineDescription(eng, t)}
                    </p>
                  </button>

                  {!eng.isBuiltin && (
                    <div className="flex items-center gap-1.5 pr-2.5 shrink-0">
                      {canCloudSync && eng.transportType === 'custom-nnue' && (
                        <button
                          type="button"
                          disabled={cloudSyncingId !== null}
                          onClick={() => void handleSyncEngineToCloud(eng)}
                          className="px-2 py-1 rounded border bg-indigo-500/20 hover:bg-indigo-500/30 border-indigo-500/40 text-indigo-200 text-[10px] font-bold disabled:opacity-50 cursor-pointer"
                          title={t('cloud_asset_sync.sync_btn')}
                        >
                          {cloudSyncingId === eng.id ? '...' : '☁️'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleStartEditMeta(eng)}
                        className={`px-2 py-1 rounded border text-[10px] transition ${
                          isEditing
                            ? 'bg-amber-600/20 border-amber-500/60 text-amber-300'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                        }`}
                        title={t('settings.ai.edit_meta_title')}
                      >
                        ✏️
                      </button>

                      {confirmDeleteId === eng.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteCustomEngine(eng)}
                            className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold"
                          >
                            {t('settings.ai.delete_engine_confirm')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-200 text-[10px]"
                          >
                            {t('settings.ai.delete_engine_cancel')}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(eng.id)}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-700 hover:border-rose-800 text-[10px] transition"
                          title={t('settings.ai.delete_engine')}
                        >
                          🗑️
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {isEditing && !eng.isBuiltin && (
                  <div className="border-t border-slate-800 px-3 py-3 space-y-2.5 bg-slate-950/60 rounded-b-lg">
                    <p className="text-[11px] font-bold text-amber-300">
                      {t('settings.ai.edit_meta_title')}
                    </p>
                    <EngineMetadataFields
                      values={editMeta}
                      onChange={setEditMeta}
                      loadedTagFileName={editTagFileName}
                      onTagLoaded={(fname) => {
                        setEditTagFileName(fname);
                        setEditError(null);
                      }}
                      onTagError={() => setEditError(t('settings.ai.tag_json_parse_error'))}
                    />
                    {editError && <p className="text-xs text-rose-400">{editError}</p>}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingEngineId(null)}
                        className="rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs px-3 py-1.5 transition"
                      >
                        {t('settings.ai.edit_meta_cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEditedMeta(eng)}
                        className="rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 text-xs font-bold px-3 py-1.5 transition"
                      >
                        {t('settings.ai.edit_meta_save')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Add Custom USI Engine / NNUE Evaluation Panel */}
        <div className="mt-3">
          <button
            type="button"
            onClick={() => {
              setIsAddOpen((v) => !v);
              setFormMessage(null);
            }}
            className="text-xs font-semibold text-amber-400 hover:text-amber-300 underline transition"
          >
            {isAddOpen ? t('settings.ai.add_engine_close') : t('settings.ai.add_engine_toggle')}
          </button>

          {isAddOpen && (
            <div className="mt-2.5 rounded-xl border border-slate-700 bg-slate-950/70 p-3.5 space-y-4">
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {t('settings.ai.add_engine_desc')}
              </p>

              {/* Section 1: Engine Body / Connection */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3 space-y-3">
                <p className="text-xs font-bold text-slate-200">{t('settings.ai.step1_body_title')}</p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAddMode('local-exe');
                      setFormMessage(null);
                    }}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition ${
                      addMode === 'local-exe'
                        ? 'border-violet-500/60 bg-violet-500/15 text-violet-300'
                        : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    🖥️ {t('settings.ai.mode_local_exe')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddMode('custom-nnue');
                      setFormMessage(null);
                    }}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition ${
                      addMode === 'custom-nnue'
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    📂 {t('settings.ai.mode_nnue')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddMode('websocket-usi');
                      setFormMessage(null);
                    }}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition ${
                      addMode === 'websocket-usi'
                        ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                        : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    🔌 {t('settings.ai.mode_websocket')}
                  </button>
                </div>

                {addMode === 'local-exe' ? (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        {t('settings.ai.exe_path_label')}
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={exePath}
                          onChange={(e) => setExePath(e.target.value)}
                          placeholder={t('settings.ai.exe_path_placeholder')}
                          className="flex-1 min-w-[200px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-200 focus:border-violet-500/60 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleBrowseLocalExe()}
                          className="shrink-0 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold px-3 py-1.5 transition"
                        >
                          {t('settings.ai.exe_browse_btn')}
                        </button>
                        <button
                          type="button"
                          disabled={isProbing}
                          onClick={() => void handleProbeLocalExe()}
                          className="shrink-0 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-bold px-3 py-1.5 transition"
                        >
                          {isProbing ? t('settings.ai.ws_probing') : t('settings.ai.exe_probe_btn')}
                        </button>
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      {t('settings.ai.exe_hint')}
                    </p>
                  </div>
                ) : addMode === 'websocket-usi' ? (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        {t('settings.ai.ws_url_label')}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={wsUrl}
                          onChange={(e) => setWsUrl(e.target.value)}
                          placeholder={t('settings.ai.ws_url_placeholder')}
                          className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-200 focus:border-sky-500/60 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={isProbing}
                          onClick={() => void handleProbeWebSocket()}
                          className="shrink-0 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold px-3 py-1.5 transition"
                        >
                          {isProbing ? t('settings.ai.ws_probing') : t('settings.ai.ws_probe_btn')}
                        </button>
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2 text-[10px] text-slate-400 space-y-1">
                      <p>{t('settings.ai.ws_bridge_hint')}</p>
                      <code className="block font-mono text-amber-300/90 break-all">
                        node tools/usi-bridge/usi-websocket-bridge.mjs &quot;path/to/engine.exe&quot; --port 9000
                      </code>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {/* Primary binary picker (nn.bin / .nnue) */}
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="px-3 py-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-200 border border-emerald-700/60 text-xs font-semibold cursor-pointer transition">
                        <span>📂 {t('settings.ai.nnue_file_pick')}</span>
                        <input
                          ref={nnueInputRef}
                          type="file"
                          accept=".bin,.nnue"
                          onChange={handleSelectNnFile}
                          className="hidden"
                        />
                      </label>
                      {selectedNnFile && (
                        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-[11px] text-emerald-300 font-mono">
                          <span>
                            ✓ {selectedNnFile.name} ({formatEngineSizeBytes(selectedNnFile.size)})
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedNnFile(null)}
                            className="text-emerald-200 hover:text-white leading-none"
                          >
                            ✕
                          </button>
                        </span>
                      )}
                    </div>

                    {/* Optional auxiliary files (progress.bin / eval_options.txt) */}
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] font-medium cursor-pointer transition">
                        <span>➕ {t('settings.ai.nnue_aux_pick')}</span>
                        <input
                          ref={auxInputRef}
                          type="file"
                          accept=".bin,.txt"
                          multiple
                          onChange={(e) => void handleSelectAuxFiles(e)}
                          className="hidden"
                        />
                      </label>
                      {selectedProgressFile && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] text-slate-300 font-mono">
                          <span>✓ {selectedProgressFile.name}</span>
                          <button
                            type="button"
                            onClick={() => setSelectedProgressFile(null)}
                            className="text-slate-400 hover:text-white"
                          >
                            ✕
                          </button>
                        </span>
                      )}
                      {fvScale !== undefined && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] text-amber-300 font-mono">
                          <span>{t('settings.ai.fv_scale_badge', { value: fvScale })}</span>
                          <button
                            type="button"
                            onClick={() => setFvScale(undefined)}
                            className="text-slate-400 hover:text-white"
                          >
                            ✕
                          </button>
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Section 2: Display Name, Credits & Tag Metadata (independent from binary selection) */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3 space-y-2.5">
                <p className="text-xs font-bold text-slate-200">{t('settings.ai.step2_meta_title')}</p>
                <EngineMetadataFields
                  values={metaValues}
                  onChange={setMetaValues}
                  loadedTagFileName={loadedTagFileName}
                  onTagLoaded={(fname, raw) => {
                    setLoadedTagFileName(fname);
                    setParsedTagJson(raw);
                    setFormMessage(null);
                  }}
                  onTagError={() =>
                    setFormMessage({ type: 'err', text: t('settings.ai.tag_json_parse_error') })
                  }
                />
              </div>

              {formMessage && (
                <p
                  className={`text-xs font-medium ${
                    formMessage.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {formMessage.text}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isRegistering}
                  onClick={() => void handleRegisterCustomEngine()}
                  className="rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-slate-950 text-xs font-bold px-3.5 py-1.5 transition"
                >
                  {t('settings.ai.engine_register_btn')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-400 mb-2">
          {t('settings.ai.default_depth')}
        </label>
        <div className="flex gap-2">
          {DEPTH_OPTIONS.map((depth) => (
            <button
              key={depth}
              type="button"
              onClick={() => updateSettings({ defaultAnalysisDepth: depth })}
              className={`flex-1 rounded-lg border px-2 py-2 text-sm font-mono font-semibold transition ${
                settings.defaultAnalysisDepth === depth
                  ? 'border-amber-500/60 bg-amber-500/10 text-amber-300'
                  : 'border-slate-700 bg-slate-950/50 text-slate-300 hover:border-slate-600'
              }`}
            >
              {t('settings.ai.depth_option', { depth })}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-400 mb-2">
          {t('settings.ai.default_cloud_level')}
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {([
            { id: 'light', labelKey: 'settings.ai.cloud_level_light_desc' },
            { id: 'standard', labelKey: 'settings.ai.cloud_level_standard_desc' },
            { id: 'deep', labelKey: 'settings.ai.cloud_level_deep_desc' },
          ] as Array<{ id: CloudAnalysisLevelSetting; labelKey: string }>).map((lvl) => (
            <button
              key={lvl.id}
              type="button"
              onClick={() => updateSettings({ defaultCloudAnalysisLevel: lvl.id })}
              className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition ${
                (settings.defaultCloudAnalysisLevel ?? 'standard') === lvl.id
                  ? 'border-sky-500/60 bg-sky-500/10 text-sky-300'
                  : 'border-slate-700 bg-slate-950/50 text-slate-300 hover:border-slate-600'
              }`}
            >
              {t(lvl.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {/* AI Sparring Personality, MultiPV Tuning & Opening Book Presets (Issue #24) */}
      <div className="pt-4 border-t border-slate-800 space-y-2">
        <div>
          <h3 className="text-xs font-bold text-slate-200">{t('ai_sparring.section_title')}</h3>
          <p className="text-[11px] text-slate-400 mt-0.5">{t('ai_sparring.settings_section_desc')}</p>
        </div>
        <AiSparringProfilePanel
          profiles={sparringProfiles}
          selectedProfileId={
            (sparringProfiles.find((p) => p.id === selectedSparringProfileId) ?? sparringProfiles[0]!).id
          }
          onSelectProfile={(nextId) => {
            setSelectedSparringProfileId(nextId);
            saveSelectedAiSparringProfileId(nextId);
          }}
          onSaveCustomProfile={(nextProfile) => {
            const updated = saveCustomAiSparringProfile(nextProfile);
            setSparringProfiles(updated);
            setSelectedSparringProfileId(nextProfile.id);
            saveSelectedAiSparringProfileId(nextProfile.id);
          }}
          onDeleteCustomProfile={(targetId) => {
            const updated = deleteCustomAiSparringProfile(targetId);
            setSparringProfiles(updated);
            const fallbackId = updated[0]?.id ?? 'full_strength';
            setSelectedSparringProfileId(fallbackId);
            saveSelectedAiSparringProfileId(fallbackId);
          }}
        />
      </div>

      {cloudSyncError && (
        <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
          {cloudSyncError}
        </div>
      )}

      <CloudAssetSyncCard
        refreshTrigger={cloudRefreshTrigger}
        onAssetInstalled={() => {
          setBookProfiles(loadBookProfiles());
          setEngines(getAllEngineProfiles());
        }}
      />
          <ByokLlmSettingsSection />
</div>
  );
};

