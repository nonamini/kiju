// Extracted from SettingsModal.tsx (#250)

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettings } from '../../../contexts/SettingsContext';
import {
  clearCustomAsset,
  CustomAssetKind,
  CustomAssetsState,
  getCachedCustomAssets,
  initCustomAssetsCache,
  saveCustomAsset,
  subscribeCustomAssets,
} from '../../../utils/customAssetsStorage';
import { playPieceMoveSound } from '../../../utils/shogiSound';


export const SettingsAppearanceTab: React.FC = () => {
  const { t } = useTranslation();
  const { settings, updateSettings } = useSettings();
  const [customAssets, setCustomAssets] = useState<CustomAssetsState>(() =>
    getCachedCustomAssets()
  );

  useEffect(() => {
    let active = true;
    void initCustomAssetsCache().then((loaded) => {
      if (active) setCustomAssets(loaded);
    });
    const unsubscribe = subscribeCustomAssets(() => {
      setCustomAssets(getCachedCustomAssets());
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleAssetUpload = (kind: CustomAssetKind, file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      void saveCustomAsset(kind, result).then((next) => {
        setCustomAssets(next);
        if (kind === 'board') {
          updateSettings({ boardTheme: 'custom' });
        } else if (kind === 'pieces') {
          updateSettings({ pieceStyle: 'custom' });
        } else {
          updateSettings({ soundEnabled: true });
        }
      });
    };
    reader.readAsDataURL(file);
  };

  const handleAssetReset = (kind: CustomAssetKind) => {
    void clearCustomAsset(kind).then((next) => {
      setCustomAssets(next);
      if (kind === 'board' && settings.boardTheme === 'custom') {
        updateSettings({ boardTheme: 'kaya' });
      } else if (kind === 'pieces' && settings.pieceStyle === 'custom') {
        updateSettings({ pieceStyle: 'single' });
      }
    });
  };

  const assetRows: Array<{
    kind: CustomAssetKind;
    icon: string;
    labelKey: string;
    hintKey: string;
    accept: string;
    isConfigured: boolean;
  }> = [
    {
      kind: 'board',
      icon: '🪵',
      labelKey: 'settings.custom_assets.board_label',
      hintKey: 'settings.custom_assets.board_hint',
      accept: '.svg,image/svg+xml,image/png,image/jpeg,image/webp',
      isConfigured: Boolean(customAssets.boardDataUrl),
    },
    {
      kind: 'pieces',
      icon: '♟️',
      labelKey: 'settings.custom_assets.pieces_label',
      hintKey: 'settings.custom_assets.pieces_hint',
      accept: '.svg,image/svg+xml,image/png,image/jpeg,image/webp',
      isConfigured: Boolean(customAssets.pieceSpriteDataUrl),
    },
    {
      kind: 'sound',
      icon: '🔊',
      labelKey: 'settings.custom_assets.sound_label',
      hintKey: 'settings.custom_assets.sound_hint',
      accept: 'audio/*,.mp3,.wav,.ogg,.m4a',
      isConfigured: Boolean(customAssets.soundDataUrl),
    },
  ];

  return (
    <div className="space-y-4">
      <h4 className="text-xs font-bold text-slate-200">
        {t('settings.general.appearance_title')}
      </h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">
            {t('settings.general.board_theme')}
          </label>
          <select
            value={settings.boardTheme ?? 'kaya'}
            onChange={(e) =>
              updateSettings({
                boardTheme: e.target.value as 'kaya' | 'wood' | 'dark' | 'slate' | 'custom',
              })
            }
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500/60 focus:outline-none"
          >
            <option value="kaya">{t('settings.general.board_theme_kaya')}</option>
            <option value="wood">{t('settings.general.board_theme_wood')}</option>
            <option value="dark">{t('settings.general.board_theme_dark')}</option>
            <option value="slate">{t('settings.general.board_theme_slate')}</option>
            <option value="custom">{t('settings.general.board_theme_custom')}</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">
            {t('settings.general.piece_style')}
          </label>
          <select
            value={settings.pieceStyle ?? 'single'}
            onChange={(e) =>
              updateSettings({
                pieceStyle: e.target.value as 'single' | 'kanji' | 'custom',
              })
            }
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500/60 focus:outline-none"
          >
            <option value="single">{t('settings.general.piece_style_single')}</option>
            <option value="kanji">{t('settings.general.piece_style_kanji')}</option>
            <option value="custom">{t('settings.general.piece_style_custom')}</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">
            {t('settings.general.layout_density')}
          </label>
          <select
            value={settings.studioLayoutDensity ?? 'comfortable'}
            onChange={(e) =>
              updateSettings({
                studioLayoutDensity: e.target.value as 'comfortable' | 'compact',
              })
            }
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500/60 focus:outline-none"
          >
            <option value="comfortable">{t('settings.general.layout_comfortable')}</option>
            <option value="compact">{t('settings.general.layout_compact')}</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs text-slate-300">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.showCoordinates ?? true}
            onChange={(e) => updateSettings({ showCoordinates: e.target.checked })}
            className="rounded border-slate-700 bg-slate-900 text-amber-500"
          />
          <span>{t('settings.general.show_coordinates')}</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.showEvalBar ?? true}
            onChange={(e) => updateSettings({ showEvalBar: e.target.checked })}
            className="rounded border-slate-700 bg-slate-900 text-amber-500"
          />
          <span>{t('settings.general.show_eval_bar')}</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.soundEnabled ?? true}
            onChange={(e) => updateSettings({ soundEnabled: e.target.checked })}
            className="rounded border-slate-700 bg-slate-900 text-amber-500"
          />
          <span>{t('settings.general.sound_enabled')}</span>
        </label>
      </div>

      {/* Default Studio View Tier & Study Visibility Toggles */}
      <div className="pt-3 border-t border-slate-800 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              {t('settings.general.default_studio_view_tier')}
            </label>
            <select
              value={settings.defaultStudioViewTier ?? 3}
              onChange={(e) =>
                updateSettings({
                  defaultStudioViewTier: Number(e.target.value) as 1 | 2 | 3,
                })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500/60 focus:outline-none"
            >
              <option value={1}>{t('settings.general.default_studio_view_tier_1')}</option>
              <option value={2}>{t('settings.general.default_studio_view_tier_2')}</option>
              <option value={3}>{t('settings.general.default_studio_view_tier_3')}</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <div>
            <div className="text-[11px] font-semibold text-slate-300">
              {t('settings.general.default_study_visibility_title')}
            </div>
            <p className="text-[11px] text-slate-500">
              {t('settings.general.default_study_visibility_desc')}
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-slate-300">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.defaultShowStudyFutureMoves ?? true}
                onChange={(e) =>
                  updateSettings({ defaultShowStudyFutureMoves: e.target.checked })
                }
                className="rounded border-slate-700 bg-slate-900 text-amber-500"
              />
              <span>{t('studio.visibility.future_moves')}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.defaultShowStudyEval ?? true}
                onChange={(e) => updateSettings({ defaultShowStudyEval: e.target.checked })}
                className="rounded border-slate-700 bg-slate-900 text-amber-500"
              />
              <span>{t('studio.visibility.eval_score')}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.defaultShowStudyBestMove ?? true}
                onChange={(e) =>
                  updateSettings({ defaultShowStudyBestMove: e.target.checked })
                }
                className="rounded border-slate-700 bg-slate-900 text-amber-500"
              />
              <span>{t('studio.visibility.best_move')}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.defaultShowStudyCandidates ?? true}
                onChange={(e) =>
                  updateSettings({ defaultShowStudyCandidates: e.target.checked })
                }
                className="rounded border-slate-700 bg-slate-900 text-amber-500"
              />
              <span>{t('studio.visibility.candidates')}</span>
            </label>
          </div>
        </div>
      </div>

      {/* Custom Assets Upload Section */}
      <div className="pt-3 border-t border-slate-800 space-y-2.5">
        <h5 className="text-xs font-bold text-slate-200">
          {t('settings.custom_assets.title')}
        </h5>
        <div className="space-y-2">
          {assetRows.map((row) => (
            <div
              key={row.kind}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <span>{row.icon}</span>
                  <span className="truncate">{t(row.labelKey)}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium border shrink-0 ${
                      row.isConfigured
                        ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
                        : 'bg-slate-900 text-slate-400 border-slate-700'
                    }`}
                  >
                    {row.isConfigured
                      ? t('settings.custom_assets.status_configured')
                      : t('settings.custom_assets.status_default')}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">{t(row.hintKey)}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {row.kind === 'sound' && (
                  <button
                    type="button"
                    onClick={() => playPieceMoveSound()}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-semibold transition"
                  >
                    🔊 {t('settings.custom_assets.test_sound_btn')}
                  </button>
                )}
                <label className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-[11px] font-semibold cursor-pointer transition">
                  <span>{t('settings.custom_assets.upload_btn')}</span>
                  <input
                    type="file"
                    accept={row.accept}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      handleAssetUpload(row.kind, file);
                      e.target.value = '';
                    }}
                  />
                </label>
                {row.isConfigured && (
                  <button
                    type="button"
                    onClick={() => handleAssetReset(row.kind)}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-700/60 text-slate-300 hover:text-rose-200 text-[11px] font-semibold transition"
                    title={t('settings.custom_assets.reset_btn')}
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

