/**
 * Home Page Tree Growth Visual Banner (Issue #113).
 * Renders a real-data-driven SVG tree whose branches and blossoms grow
 * based on tested and mastered tactic branches.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TreeGrowthSummary } from '../../utils/branchMastery';

export interface TreeGrowthBannerProps {
  summary: TreeGrowthSummary;
}

export const TreeGrowthBanner: React.FC<TreeGrowthBannerProps> = ({ summary }) => {
  const { t } = useTranslation();
  const { totalBranches, testedCount, masteredCount, growthStage } = summary;
  const leafCount = Math.min(8, testedCount + masteredCount);
  const blossomCount = Math.min(5, masteredCount);

  return (
    <div className="rounded-xl bg-slate-900/70 border border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <svg
          width="44"
          height="44"
          viewBox="0 0 44 44"
          className="shrink-0"
          aria-hidden="true"
        >
          <path
            d="M22 40 L22 20"
            stroke="#92400e"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {leafCount >= 1 && (
            <path
              d="M22 28 L12 20"
              stroke="#92400e"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          )}
          {leafCount >= 2 && (
            <path
              d="M22 25 L32 17"
              stroke="#92400e"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          )}
          <circle cx="22" cy="15" r={leafCount > 0 ? 7 : 4} fill="#10b981" opacity="0.85" />
          {leafCount >= 1 && <circle cx="12" cy="19" r="5" fill="#34d399" opacity="0.8" />}
          {leafCount >= 2 && <circle cx="32" cy="16" r="5" fill="#34d399" opacity="0.8" />}
          {blossomCount >= 1 && <circle cx="22" cy="11" r="2.2" fill="#fbbf24" />}
          {blossomCount >= 2 && <circle cx="11" cy="17" r="2" fill="#f472b6" />}
          {blossomCount >= 3 && <circle cx="33" cy="14" r="2" fill="#fbbf24" />}
          {blossomCount >= 4 && <circle cx="17" cy="14" r="1.8" fill="#f472b6" />}
          {blossomCount >= 5 && <circle cx="27" cy="12" r="1.8" fill="#fbbf24" />}
        </svg>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-200">
              {t('branch_mastery.title')}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
              {t(`branch_mastery.stage_${growthStage}`)}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 truncate mt-0.5">
            {t('branch_mastery.summary_counts', {
              mastered: masteredCount,
              tested: testedCount,
              total: totalBranches,
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
