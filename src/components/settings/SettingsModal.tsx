/**
 * SettingsModal — unified settings screen shell.
 * Tab implementations live under ./tabs/ (#250).
 * Follows Rule 1: strictly English code, comments, identifiers.
 * Follows Rule 2: strict TypeScript, zero any.
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsTabId, useSettings } from '../../contexts/SettingsContext';
import { SettingsGeneralTab } from './tabs/SettingsGeneralTab';
import { SettingsAppearanceTab } from './tabs/SettingsAppearanceTab';
import { SettingsAiTab } from './tabs/SettingsAiTab';
import { KijuTrainingPanel } from './KijuTrainingPanel';
import { SettingsDataTab } from './tabs/SettingsDataTab';
import { SettingsAccountTab } from './tabs/SettingsAccountTab';
import { SettingsAboutTab } from './tabs/SettingsAboutTab';

type SettingsTab = SettingsTabId;

const TABS: Array<{ id: SettingsTab; labelKey: string }> = [
  { id: 'general', labelKey: 'settings.tab_general' },
  { id: 'appearance', labelKey: 'settings.tab_appearance' },
  { id: 'ai', labelKey: 'settings.tab_ai' },
  { id: 'data', labelKey: 'settings.tab_data' },
  { id: 'account', labelKey: 'settings.tab_account' },
  { id: 'about', labelKey: 'settings.tab_about' },
];

export const SettingsModal: React.FC = () => {
  const { t } = useTranslation();
  const { isSettingsOpen, closeSettings } = useSettings();
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  useEffect(() => {
    if (!isSettingsOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeSettings();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isSettingsOpen, closeSettings]);

  if (!isSettingsOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={t('settings.title')}
    >
      <div
        className={`w-full ${
          activeTab === 'appearance' || activeTab === 'ai'
            ? 'max-w-3xl'
            : activeTab === 'data' || activeTab === 'account'
              ? 'max-w-3xl'
              : activeTab === 'about'
                ? 'max-w-3xl'
                : 'max-w-2xl'
        } max-h-[90vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden transition-all`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <span className="text-lg">⚙️</span>
            <h2 className="text-base font-bold text-slate-100">{t('settings.title')}</h2>
          </div>
          <button
            type="button"
            onClick={closeSettings}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition"
            aria-label={t('common.close')}
          >
            ✕
          </button>
        </div>

        {/* Tab bar */}
        <div className="flex items-center gap-1 px-5 pt-2 border-b border-slate-800 overflow-x-auto">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-2 text-xs font-medium rounded-t-lg whitespace-nowrap transition ${
                activeTab === tab.id
                  ? 'bg-slate-800 text-amber-300 border-b-2 border-amber-500'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t(tab.labelKey)}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'general' ? (
            <SettingsGeneralTab />
          ) : activeTab === 'appearance' ? (
            <SettingsAppearanceTab />
          ) : activeTab === 'ai' ? (
            <div className="space-y-4">
              <SettingsAiTab />
              <KijuTrainingPanel />
            </div>
          ) : activeTab === 'data' ? (
            <SettingsDataTab />
          ) : activeTab === 'account' ? (
            <SettingsAccountTab />
          ) : activeTab === 'about' ? (
            <SettingsAboutTab />
          ) : null}
        </div>
      </div>
    </div>
  );
};
