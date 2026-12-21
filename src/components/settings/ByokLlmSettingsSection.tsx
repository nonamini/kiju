/**
 * ByokLlmSettingsSection — BYOK Gemini / OpenAI API key settings (#244).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  clearByokLlmConfig,
  DEFAULT_MODELS,
  loadByokLlmConfig,
  saveByokLlmConfig,
  type ByokLlmProvider,
} from '../../services/byokLlmClient';

export const ByokLlmSettingsSection: React.FC = () => {
  const { t } = useTranslation();
  const initial = loadByokLlmConfig();
  const [provider, setProvider] = useState<ByokLlmProvider>(initial.provider);
  const [apiKey, setApiKey] = useState<string>(initial.apiKey);
  const [model, setModel] = useState<string>(initial.model);
  const [notice, setNotice] = useState<string | null>(null);

  const handleProviderChange = (next: ByokLlmProvider) => {
    setProvider(next);
    setModel(DEFAULT_MODELS[next]);
  };

  return (
    <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-4 space-y-3 text-xs">
      <div>
        <h4 className="text-sm font-bold text-indigo-200">
          🔑 {t('settings.byok.title')}
        </h4>
        <p className="text-[11px] text-slate-400 mt-0.5">{t('settings.byok.desc')}</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] text-slate-400">
            {t('settings.byok.provider_label')}
          </label>
          <select
            value={provider}
            onChange={(e) => handleProviderChange(e.target.value as ByokLlmProvider)}
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
          >
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] text-slate-400">
            {t('settings.byok.model_label')}
          </label>
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
          />
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-[11px] text-slate-400">
          {t('settings.byok.api_key_label')}
        </label>
        <input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={t('settings.byok.api_key_placeholder')}
          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
        />
      </div>

      {notice && <div className="text-emerald-300 font-semibold">{notice}</div>}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            clearByokLlmConfig();
            setApiKey('');
            setNotice(t('settings.byok.cleared_msg'));
          }}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold"
        >
          {t('settings.byok.clear_btn')}
        </button>
        <button
          type="button"
          onClick={() => {
            saveByokLlmConfig({ provider, apiKey: apiKey.trim(), model: model.trim() });
            setNotice(t('settings.byok.saved_msg'));
          }}
          className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-bold"
        >
          {t('settings.byok.save_btn')}
        </button>
      </div>
    </div>
  );
};
