// Extracted from SettingsModal.tsx (#250)

import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettings } from '../../../contexts/SettingsContext';
import {
  AppSettings,
  LibraryGameKindTabSetting,
  LibrarySortDirectionSetting,
  LibrarySortFieldSetting,
  TreeGameKindScopeSetting,
} from '../../../utils/appSettingsStorage';
import {
  exportStandardLocaleJson,
  saveCustomLocaleOverride,
  clearCustomLocaleOverride,
  loadCustomLocaleOverride,
  SupportedLanguage,
} from '../../../utils/customLocalesStorage';


const LANGUAGES: Array<{ id: AppSettings['language']; labelKey: string }> = [
  { id: 'ja', labelKey: 'common.ja' },
  { id: 'en', labelKey: 'common.en' },
];

export const SettingsGeneralTab: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { settings, updateSettings } = useSettings();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [customLocaleMsg, setCustomLocaleMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const activeLang = (settings.language === 'en' ? 'en' : 'ja') as SupportedLanguage;
  const hasCustomOverride = Boolean(loadCustomLocaleOverride(activeLang));

  const handleLanguageChange = (lang: AppSettings['language']) => {
    updateSettings({ language: lang });
    void i18n.changeLanguage(lang);
  };

  const handleDownloadStandardDictionary = () => {
    try {
      const jsonContent = exportStandardLocaleJson(activeLang);
      const blob = new Blob([jsonContent], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `joseki_tree_locale_${activeLang}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to export locale JSON:', err);
    }
  };

  const handleImportCustomDictionary = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Invalid JSON dictionary format');
        }
        saveCustomLocaleOverride(activeLang, parsed as Record<string, unknown>);
        setCustomLocaleMsg({ type: 'ok', text: t('settings.general.locale_import_success', 'カスタム言語辞書を適用しました！') });
        setTimeout(() => setCustomLocaleMsg(null), 3000);
      } catch (err) {
        console.error('Failed to import locale JSON:', err);
        setCustomLocaleMsg({ type: 'err', text: t('settings.general.locale_import_error', 'JSONファイルの読み込みに失敗しました') });
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const [isLocaleResetConfirming, setIsLocaleResetConfirming] = useState(false);

  const handleResetLocale = () => {
    clearCustomLocaleOverride(activeLang);
    setIsLocaleResetConfirming(false);
    setCustomLocaleMsg({ type: 'ok', text: t('settings.general.locale_reset_success', '標準辞書に戻しました') });
    setTimeout(() => setCustomLocaleMsg(null), 2500);
  };

  return (
    <div className="space-y-4">
      <div>
        <label className="block text-xs font-semibold text-slate-400 mb-2">
          {t('settings.general.language')}
        </label>
        <div className="flex gap-2">
          {LANGUAGES.map((lang) => (
            <button
              key={lang.id}
              type="button"
              onClick={() => handleLanguageChange(lang.id)}
              className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                settings.language === lang.id
                  ? 'border-amber-500/60 bg-amber-500/10 text-amber-300'
                  : 'border-slate-700 bg-slate-950/50 text-slate-300 hover:border-slate-600'
              }`}
            >
              {t(lang.labelKey)}
            </button>
          ))}
        </div>

        {/* Custom Locale Dictionary Override Panel */}
        <div className="mt-3 p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-bold text-slate-200">
              <span>📖</span>
              <span>{t('settings.general.locale_custom_title', '言語辞書・表記のカスタマイズ')}</span>
            </div>
            {hasCustomOverride && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold">
                {t('settings.general.locale_custom_active', 'カスタム適用中')}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {t(
              'settings.general.locale_custom_desc',
              'アプリ内の用語・ボタン表記・戦型名などを好みの言葉に自由に変更できます。標準辞書（JSON）をダウンロードして編集し、読み込んでください。'
            )}
          </p>

          {customLocaleMsg && (
            <div
              className={`p-2 rounded-lg text-xs font-semibold ${
                customLocaleMsg.type === 'ok'
                  ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800'
                  : 'bg-rose-950/60 text-rose-300 border border-rose-800'
              }`}
            >
              {customLocaleMsg.text}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleDownloadStandardDictionary}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold transition flex items-center gap-1"
            >
              <span>📥</span>
              <span>{t('settings.general.locale_download_btn', '辞書JSONを出力')}</span>
            </button>

            <label className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold cursor-pointer transition flex items-center gap-1 shadow">
              <span>📤</span>
              <span>{t('settings.general.locale_upload_btn', 'カスタム辞書を適用')}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportCustomDictionary}
                className="hidden"
              />
            </label>

            {hasCustomOverride && !isLocaleResetConfirming && (
              <button
                type="button"
                onClick={() => setIsLocaleResetConfirming(true)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-800 hover:border-rose-800 transition text-[11px]"
              >
                {t('settings.general.locale_reset_btn', '標準に戻す')}
              </button>
            )}
            {hasCustomOverride && isLocaleResetConfirming && (
              <div className="flex items-center gap-1.5 rounded-lg bg-rose-950/50 border border-rose-500/40 px-2 py-1 text-[11px]">
                <span className="text-rose-200">
                  {t('settings.general.locale_reset_confirm', '言語設定をアプリ標準のデフォルトに戻しますか？')}
                </span>
                <button
                  type="button"
                  onClick={handleResetLocale}
                  className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold"
                >
                  {t('common.yes')}
                </button>
                <button
                  type="button"
                  onClick={() => setIsLocaleResetConfirming(false)}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  {t('common.no')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-400 mb-2">
          {t('settings.general.library_default_tab')}
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {([
            { id: 'all', labelKey: 'library_page.tab_all' },
            { id: 'pro', labelKey: 'library_page.game_kind_pro' },
            { id: 'ladies', labelKey: 'library_page.game_kind_ladies' },
            { id: 'amateur', labelKey: 'library_page.game_kind_amateur' },
            { id: 'self', labelKey: 'library_page.game_kind_self' },
            { id: 'ai', labelKey: 'library_page.game_kind_ai' },
            { id: 'joseki', labelKey: 'library_page.game_kind_joseki' },
            { id: 'other', labelKey: 'library_page.game_kind_other' },
          ] as Array<{ id: LibraryGameKindTabSetting; labelKey: string }>).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => updateSettings({ libraryDefaultGameKindTab: tab.id })}
              className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                (settings.libraryDefaultGameKindTab ?? 'all') === tab.id
                  ? 'border-amber-500/60 bg-amber-500/10 text-amber-300'
                  : 'border-slate-700 bg-slate-950/50 text-slate-300 hover:border-slate-600'
              }`}
            >
              {t(tab.labelKey)}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-400 mb-2">
          {t('settings.general.tree_default_scope')}
        </label>
        <div className="grid grid-cols-3 gap-2">
          {([
            { id: 'pro', labelKey: 'settings.general.tree_scope_pro' },
            { id: 'self', labelKey: 'settings.general.tree_scope_self' },
            { id: 'all', labelKey: 'settings.general.tree_scope_all' },
          ] as Array<{ id: TreeGameKindScopeSetting; labelKey: string }>).map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => updateSettings({ treeDefaultGameKindScope: sc.id })}
              className={`rounded-lg border px-2 py-2 text-xs font-medium transition ${
                (settings.treeDefaultGameKindScope ?? 'pro') === sc.id
                  ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-700 bg-slate-950/50 text-slate-300 hover:border-slate-600'
              }`}
            >
              {t(sc.labelKey)}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-400 mb-2">
          {t('settings.general.library_default_sort')}
        </label>
        <div className="flex gap-2">
          <select
            value={settings.libraryDefaultSortField}
            onChange={(e) =>
              updateSettings({
                libraryDefaultSortField: e.target.value as LibrarySortFieldSetting,
              })
            }
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-amber-500/60"
          >
            <option value="updatedAt">{t('library_page.col_updated')}</option>
            <option value="matchDate">{t('library_page.col_date')}</option>
            <option value="title">{t('library_page.col_title')}</option>
            <option value="totalPlies">{t('library_page.col_plies')}</option>
          </select>
          <select
            value={settings.libraryDefaultSortDirection}
            onChange={(e) =>
              updateSettings({
                libraryDefaultSortDirection: e.target.value as LibrarySortDirectionSetting,
              })
            }
            className="rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-amber-500/60"
          >
            <option value="desc">{t('settings.general.sort_desc')}</option>
            <option value="asc">{t('settings.general.sort_asc')}</option>
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-400 mb-2">
          {t('settings.general.mobile_training_default')}
        </label>
        <select
          value={settings.mobileTrainingDefaultMode ?? 'menu'}
          onChange={(e) =>
            updateSettings({
              mobileTrainingDefaultMode: e.target.value as
                | 'menu'
                | 'AI_MATCH'
                | 'QUIZ'
                | 'TSUMEGO'
                | 'SHOGI_TRACE',
            })
          }
          className="w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-amber-500/60"
        >
          <option value="menu">{t('settings.general.mobile_training_menu')}</option>
          <option value="AI_MATCH">{t('studio.tabs.ai_match')}</option>
          <option value="QUIZ">{t('studio.tabs.quiz')}</option>
          <option value="TSUMEGO">{t('studio.tabs.tsumego')}</option>
          <option value="SHOGI_TRACE">{t('studio.tabs.trace')}</option>
        </select>
      </div>

      {/* Match Auto-Save Settings (Issue #161) */}
      <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2.5 text-xs">
        <div>
          <p className="text-sm font-semibold text-slate-200">
            {t('match_autosave.title')}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {t('match_autosave.desc')}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <select
            value={settings.matchAutoSaveMode ?? 'always'}
            onChange={(e) =>
              updateSettings({
                matchAutoSaveMode: e.target.value as 'always' | 'manual',
              })
            }
            className="w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-500/60"
          >
            <option value="always">{t('match_autosave.mode_always')}</option>
            <option value="manual">{t('match_autosave.mode_manual')}</option>
          </select>
          <select
            value={settings.matchAutoSaveMinPlies ?? 4}
            disabled={(settings.matchAutoSaveMode ?? 'always') === 'manual'}
            onChange={(e) =>
              updateSettings({
                matchAutoSaveMinPlies: Number(e.target.value),
              })
            }
            aria-label={t('match_autosave.min_plies_label')}
            className="w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 disabled:opacity-40 focus:outline-none focus:border-amber-500/60"
          >
            <option value={0}>{t('match_autosave.min_0')}</option>
            <option value={4}>{t('match_autosave.min_4')}</option>
            <option value={10}>{t('match_autosave.min_10')}</option>
            <option value={20}>{t('match_autosave.min_20')}</option>
          </select>
        </div>
      </div>

      {/* Configurable External Reference Links */}
      <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2.5 text-xs">
        <div>
          <p className="font-bold text-slate-200 flex items-center gap-1.5">
            <span>🌐</span>
            <span>{t('settings.general.external_links_title')}</span>
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
            {t('settings.general.external_links_desc')}
          </p>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-semibold text-slate-400">
            {t('settings.general.external_player_link1')}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={settings.externalPlayerLink1Label ?? ''}
              onChange={(e) => updateSettings({ externalPlayerLink1Label: e.target.value })}
              placeholder={t('settings.general.external_link_label_placeholder')}
              className="sm:col-span-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
            />
            <input
              type="url"
              value={settings.externalPlayerLink1BaseUrl ?? ''}
              onChange={(e) => updateSettings({ externalPlayerLink1BaseUrl: e.target.value })}
              placeholder="https://example.com/..."
              className="sm:col-span-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-semibold text-slate-400">
            {t('settings.general.external_player_link2')}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={settings.externalPlayerLink2Label ?? ''}
              onChange={(e) => updateSettings({ externalPlayerLink2Label: e.target.value })}
              placeholder={t('settings.general.external_link_label_placeholder')}
              className="sm:col-span-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
            />
            <input
              type="url"
              value={settings.externalPlayerLink2BaseUrl ?? ''}
              onChange={(e) => updateSettings({ externalPlayerLink2BaseUrl: e.target.value })}
              placeholder="https://example.com/..."
              className="sm:col-span-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-semibold text-slate-400">
            {t('settings.general.external_kifu_db_url')}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={settings.externalKifuDbLabel ?? ''}
              onChange={(e) => updateSettings({ externalKifuDbLabel: e.target.value })}
              placeholder={t('settings.general.external_link_label_placeholder')}
              className="sm:col-span-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
            />
            <input
              type="url"
              value={settings.externalKifuDbUrl ?? ''}
              onChange={(e) => updateSettings({ externalKifuDbUrl: e.target.value })}
              placeholder="https://example.com/..."
              className="sm:col-span-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

