// Extracted from SettingsModal.tsx (#250)

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSettings } from '../../../contexts/SettingsContext';
import {
  EngineProfile,
  getAllEngineProfiles,
  resolveEngineDisplayName,
  subscribeEngineRegistryChange,
} from '../../../engine/engineConfig';
import {
  PerfEntry,
  clearPerfEntries,
  formatPerfReport,
  getPerfEntries,
} from '../../../utils/perfMonitor';
import pkg from '../../../../package.json';


interface OssLibraryCredit {
  name: string;
  author: string;
  license: string;
  url?: string;
}

const OSS_LIBRARY_CREDITS: readonly OssLibraryCredit[] = [
  { name: 'shogi.js', author: 'na2hiro', license: 'MIT' },
  { name: 'json-kifu-format', author: 'na2hiro', license: 'MIT' },
  { name: '@multi-game-engines/adapter-fairy-stockfish-shogi', author: 'hdkz-dev', license: 'MIT' },
  { name: 'React / React DOM', author: 'Meta Platforms, Inc.', license: 'MIT' },
  { name: 'React Router', author: 'Remix Software Inc.', license: 'MIT' },
  { name: 'Chart.js / react-chartjs-2', author: 'Chart.js Contributors', license: 'MIT' },
  { name: 'i18next / react-i18next', author: 'i18next Contributors', license: 'MIT' },
  { name: 'Firebase JS SDK', author: 'Google LLC', license: 'Apache-2.0' },
  { name: 'Tauri', author: 'The Tauri Programme', license: 'MIT / Apache-2.0' },
];

const FAIRY_STOCKFISH_SOURCE_URL = 'https://github.com/fairy-stockfish/fairy-stockfish.wasm';
const SHOGI_IMAGES_URL = 'https://sunfish-shogi.github.io/shogi-images/';

export const SettingsAboutTab: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { closeSettings } = useSettings();
  const [engineList, setEngineList] = useState<EngineProfile[]>(() => getAllEngineProfiles());
  const [perfEntries, setPerfEntries] = useState<PerfEntry[]>(() => getPerfEntries());
  const [perfCopied, setPerfCopied] = useState<boolean>(false);

  useEffect(() => {
    setEngineList(getAllEngineProfiles());
    return subscribeEngineRegistryChange(() => {
      setEngineList(getAllEngineProfiles());
    });
  }, []);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-200">{t('settings.about.app_title')}</p>
            <p className="text-xs font-bold text-amber-300">{t('app.title')}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              closeSettings();
              navigate('/guide');
            }}
            className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 text-xs font-semibold transition shrink-0"
          >
            📘 {t('settings.about.open_guide_btn')}
          </button>
        </div>
        <p className="text-[11px] text-slate-300">{t('app.description')}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 pt-0.5">
          <span>{t('settings.about.version', { version: pkg.version })}</span>
          <span>·</span>
          <span>{t('settings.about.license_label', { license: 'GNU GPL-3.0' })}</span>
        </div>
      </div>

      <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-4 space-y-3">
        <p className="text-sm font-semibold text-slate-200">{t('settings.about.engine_credits')}</p>

        <div className="space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {t('settings.about.client_engines')}
          </p>
          {engineList.map((eng) => (
            <div key={eng.id} className="text-[11px] text-slate-400 space-y-0.5">
              <div>
                <span className="text-slate-300 font-medium">{resolveEngineDisplayName(eng, t)}</span>
                <span className="text-slate-500">
                  {' '}— {eng.author}
                  {eng.architecture ? ` (${eng.architecture})` : ''}
                </span>
              </div>
              {eng.id === 'fairy-stockfish' && (
                <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400 pl-2">
                  <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                    GPL-3.0
                  </span>
                  <a
                    href={FAIRY_STOCKFISH_SOURCE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-amber-300 hover:underline"
                  >
                    {t('settings.about.source_link_label')} ↗
                  </a>
                  <a
                    href={`${import.meta.env.BASE_URL}engine/Copying.txt`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-300 hover:underline"
                  >
                    {t('settings.about.license_text_label')} ↗
                  </a>
                  <a
                    href={`${import.meta.env.BASE_URL}engine/AUTHORS`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-300 hover:underline"
                  >
                    AUTHORS ↗
                  </a>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="space-y-1 pt-2 border-t border-slate-800/80">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {t('settings.about.asset_credits')}
          </p>
          <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <a
              href={SHOGI_IMAGES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-amber-300 hover:underline font-medium"
            >
              sunfish-shogi / shogi-images ↗
            </a>
            <span className="text-slate-500">— {t('settings.about.asset_shogi_images_note')}</span>
          </div>
        </div>

        <div className="space-y-1 pt-2 border-t border-slate-800/80">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {t('settings.about.oss_credits')}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1">
            {OSS_LIBRARY_CREDITS.map((lib) => (
              <div key={lib.name} className="text-[11px] text-slate-400 truncate">
                <span className="text-slate-300 font-medium">{lib.name}</span>
                <span className="text-slate-500"> — {lib.author} ({lib.license})</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-4 space-y-1.5">
        <p className="text-xs font-semibold text-slate-200">{t('settings.about.disclaimer_title')}</p>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          {t('settings.about.disclaimer_body')}
        </p>
      </div>

      <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-200">{t('settings.about.perf.title')}</p>
            <p className="text-[11px] text-slate-400">{t('settings.about.perf.description')}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPerfEntries(getPerfEntries())}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition"
            >
              {t('settings.about.perf.refresh')}
            </button>
            <button
              type="button"
              onClick={() => {
                const text = formatPerfReport(perfEntries);
                void navigator.clipboard?.writeText(text).then(() => {
                  setPerfCopied(true);
                  window.setTimeout(() => setPerfCopied(false), 1800);
                });
              }}
              className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-[11px] font-medium transition"
            >
              {perfCopied ? t('settings.about.perf.copied') : t('settings.about.perf.copy_report')}
            </button>
            <button
              type="button"
              onClick={() => {
                clearPerfEntries();
                setPerfEntries([]);
              }}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 text-[11px] transition"
            >
              {t('settings.about.perf.clear')}
            </button>
          </div>
        </div>

        {perfEntries.length === 0 ? (
          <p className="text-[11px] text-slate-500">{t('settings.about.perf.empty')}</p>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {(() => {
              const maxDur = Math.max(1, ...perfEntries.map((e) => e.durationMs));
              return perfEntries.map((entry) => {
                const pct = Math.max(2, Math.round((entry.durationMs / maxDur) * 100));
                return (
                  <div key={entry.id} className="text-[11px] space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px] shrink-0">
                          {entry.category}
                        </span>
                        <span className="text-slate-200 font-medium truncate">{entry.label}</span>
                        {entry.detail && (
                          <span className="text-slate-500 truncate">({entry.detail})</span>
                        )}
                      </div>
                      <span className="font-mono text-amber-300 shrink-0">{entry.durationMs} ms</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-amber-500/70"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        )}
      </div>
    </div>
  );
};

