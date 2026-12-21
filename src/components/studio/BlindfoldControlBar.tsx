/**
 * BlindfoldControlBar — 4-level progressive blindfold drill selector + 3s Peek (#239).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import type { BlindfoldLevel } from '../../utils/appSettingsStorage';

export interface BlindfoldControlBarProps {
  level: BlindfoldLevel;
  isPeeking: boolean;
  onChangeLevel: (level: BlindfoldLevel) => void;
  onPeek: () => void;
}

const LEVELS: Array<{ lv: BlindfoldLevel; key: string }> = [
  { lv: 0, key: 'studio.blindfold.lv0' },
  { lv: 1, key: 'studio.blindfold.lv1' },
  { lv: 2, key: 'studio.blindfold.lv2' },
  { lv: 3, key: 'studio.blindfold.lv3' },
];

export const BlindfoldControlBar: React.FC<BlindfoldControlBarProps> = ({
  level,
  isPeeking,
  onChangeLevel,
  onPeek,
}) => {
  const { t } = useTranslation();

  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-1.5 px-2.5 py-1 rounded-xl border border-indigo-500/30 bg-indigo-950/30 text-[11px] mb-1">
      <div className="flex items-center gap-1 flex-wrap">
        <span className="text-indigo-300 font-bold mr-1">
          🙈 {t('studio.blindfold.label')}
        </span>
        {LEVELS.map((item) => (
          <button
            key={`bf-lv-${item.lv}`}
            type="button"
            onClick={() => onChangeLevel(item.lv)}
            className={`px-2 py-0.5 rounded-md font-semibold transition ${
              level === item.lv
                ? 'bg-indigo-500 text-white'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {t(item.key)}
          </button>
        ))}
      </div>
      {level > 0 && (
        <button
          type="button"
          onClick={onPeek}
          disabled={isPeeking}
          className="px-2.5 py-0.5 rounded-md bg-amber-500/20 hover:bg-amber-500/35 disabled:opacity-60 border border-amber-500/40 text-amber-200 font-bold transition"
        >
          👁️ {isPeeking ? t('studio.blindfold.peeking') : t('studio.blindfold.peek_btn')}
        </button>
      )}
    </div>
  );
};
