/**
 * Tactical Quiz Mode Panel for Studio Right Pane.
 * Pure UI extraction from SingleScreenStudioPage with zero logic changes.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { TacticalQuizType } from '../../../types/quiz';
import { KifuMyFilterPreset } from '../../../utils/myFilterStorage';
import { QuizPoolFilterState } from '../../../utils/quizFilter';
import {
  StudioInlineQuizPanel,
  StudioInlineQuizPanelProps,
} from '../../quiz/StudioInlineQuizPanel';

export interface QuizModePanelProps {
  quizPoolLength: number;
  filteredQuizPoolLength: number;
  isQuizFilterOpen: boolean;
  hasActiveQuizFilter: boolean;
  quizFilter: QuizPoolFilterState;
  quizMyFilterPresets: KifuMyFilterPreset[];
  availableQuizTags: string[];
  onToggleQuizFilterOpen: () => void;
  onUpdateQuizFilter: (nextFilter: QuizPoolFilterState) => void;
  onResetQuizFilter: () => void;
  inlineQuizPanelProps: StudioInlineQuizPanelProps;
}

/** Right-pane filter bar and inline quiz player for Studio Quiz mode. */
export const QuizModePanel: React.FC<QuizModePanelProps> = ({
  quizPoolLength,
  filteredQuizPoolLength,
  isQuizFilterOpen,
  hasActiveQuizFilter,
  quizFilter,
  quizMyFilterPresets,
  availableQuizTags,
  onToggleQuizFilterOpen,
  onUpdateQuizFilter,
  onResetQuizFilter,
  inlineQuizPanelProps,
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-3">
      {/* Quiz Pool Filter Bar (#15: Virtual Folder, Tag, Category, Recency) */}
      {quizPoolLength > 0 && (
        <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-2.5 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onToggleQuizFilterOpen}
              className="flex items-center gap-1.5 font-bold text-slate-200 hover:text-amber-300 transition text-left"
            >
              <span>🔍</span>
              <span>{t('quiz.filter.title')}</span>
              <span
                className={`px-1.5 py-0.2 rounded font-mono text-[10px] border ${
                  hasActiveQuizFilter
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {t('quiz.filter.count_badge', {
                  matched: filteredQuizPoolLength,
                  total: quizPoolLength,
                })}
              </span>
              <span className="text-[10px] text-slate-500">
                {isQuizFilterOpen ? '▲' : '▼'}
              </span>
            </button>
            {hasActiveQuizFilter && (
              <button
                type="button"
                onClick={onResetQuizFilter}
                className="text-[11px] font-semibold text-amber-300 hover:underline shrink-0"
              >
                {t('quiz.filter.reset')}
              </button>
            )}
          </div>

          {isQuizFilterOpen && (
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
              <div>
                <label className="block text-[10px] font-semibold text-slate-400 mb-1">
                  {t('quiz.filter.my_folder')}
                </label>
                <select
                  value={quizFilter.myFilterId}
                  onChange={(e) =>
                    onUpdateQuizFilter({
                      ...quizFilter,
                      myFilterId: e.target.value,
                    })
                  }
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] text-slate-200 focus:border-amber-500/60 focus:outline-none"
                >
                  <option value="all">{t('quiz.filter.all')}</option>
                  {quizMyFilterPresets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-400 mb-1">
                  {t('quiz.filter.tag')}
                </label>
                <select
                  value={quizFilter.tag}
                  onChange={(e) =>
                    onUpdateQuizFilter({
                      ...quizFilter,
                      tag: e.target.value,
                    })
                  }
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] text-slate-200 focus:border-amber-500/60 focus:outline-none"
                >
                  <option value="all">{t('quiz.filter.all')}</option>
                  {availableQuizTags.map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-400 mb-1">
                  {t('quiz.filter.type')}
                </label>
                <select
                  value={quizFilter.quizType}
                  onChange={(e) =>
                    onUpdateQuizFilter({
                      ...quizFilter,
                      quizType: e.target.value as 'all' | TacticalQuizType,
                    })
                  }
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] text-slate-200 focus:border-amber-500/60 focus:outline-none"
                >
                  <option value="all">{t('quiz.filter.all')}</option>
                  <option value="attack">{t('quiz.filter.type_attack')}</option>
                  <option value="defense">{t('quiz.filter.type_defense')}</option>
                  <option value="race">{t('quiz.filter.type_race')}</option>
                  <option value="mate">{t('quiz.filter.type_mate')}</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-400 mb-1">
                  {t('quiz.filter.recent')}
                </label>
                <select
                  value={String(quizFilter.recentDays)}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const nextDays: 'all' | 7 | 30 =
                      raw === '7' ? 7 : raw === '30' ? 30 : 'all';
                    onUpdateQuizFilter({
                      ...quizFilter,
                      recentDays: nextDays,
                    });
                  }}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] text-slate-200 focus:border-amber-500/60 focus:outline-none"
                >
                  <option value="all">{t('quiz.filter.all')}</option>
                  <option value="7">{t('quiz.filter.recent_7d')}</option>
                  <option value="30">{t('quiz.filter.recent_30d')}</option>
                </select>
              </div>
            </div>
          )}
        </div>
      )}

      {quizPoolLength > 0 && filteredQuizPoolLength === 0 ? (
        <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 text-center space-y-2.5 text-xs">
          <p className="text-slate-300 leading-relaxed">
            {t('quiz.filter.empty_filtered')}
          </p>
          <button
            type="button"
            onClick={onResetQuizFilter}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-xs shadow transition"
          >
            {t('quiz.filter.reset')}
          </button>
        </div>
      ) : (
        <StudioInlineQuizPanel {...inlineQuizPanelProps} />
      )}
    </div>
  );
};
