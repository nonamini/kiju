/**
 * Tsumego (Checkmate Drill) Mode Panel for Studio Right Pane.
 * Pure UI extraction from SingleScreenStudioPage with zero logic changes.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { TsumegoProblem } from '../../../types/tsumego';
import {
  TSUMEGO_PLY_FILTER_OPTIONS,
  TsumegoPlyFilter,
  filterTsumegoByPly,
  pickNextTsumegoProblem,
} from '../../../utils/tsumegoSelection';

export interface TsumegoModePanelProps {
  tsumegoList: TsumegoProblem[];
  filteredTsumegoList: TsumegoProblem[];
  activeTsumego: TsumegoProblem | null;
  selectedTsumegoId: string;
  tsumegoFilterPly: TsumegoPlyFilter;
  isTsumegoRandom: boolean;
  isTsumegoMasked: boolean;
  onFilterPlyChange: (filter: TsumegoPlyFilter) => void;
  onSelectedTsumegoIdChange: (id: string) => void;
  onToggleRandom: () => void;
  onToggleMasked: () => void;
  onSelectNextTsumego: () => void;
  onSelectTsumego: (id: string) => void;
}

/** Right-pane configuration and problem selector for Studio Tsumego mode. */
export const TsumegoModePanel: React.FC<TsumegoModePanelProps> = ({
  tsumegoList,
  filteredTsumegoList,
  activeTsumego,
  selectedTsumegoId,
  tsumegoFilterPly,
  isTsumegoRandom,
  isTsumegoMasked,
  onFilterPlyChange,
  onSelectedTsumegoIdChange,
  onToggleRandom,
  onToggleMasked,
  onSelectNextTsumego,
  onSelectTsumego,
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-xs font-bold text-slate-300">{t('studio.tsumego.title')}</h3>
        <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
          {t('studio.tsumego.subtitle')}
        </p>
      </div>

      {/* Ply count filter tabs (All, 1..11, 13+) */}
      <div className="flex flex-wrap gap-1 p-1.5 bg-slate-950 rounded-lg border border-slate-800 text-[11px]">
        {TSUMEGO_PLY_FILTER_OPTIONS.map((opt) => (
          <button
            key={String(opt)}
            type="button"
            onClick={() => {
              onFilterPlyChange(opt);
              const nextFiltered = filterTsumegoByPly(tsumegoList, opt);
              if (
                nextFiltered.length > 0 &&
                !nextFiltered.some((p) => p.id === (activeTsumego?.id ?? selectedTsumegoId))
              ) {
                const picked = pickNextTsumegoProblem(
                  nextFiltered,
                  null,
                  isTsumegoRandom
                );
                if (picked) {
                  onSelectedTsumegoIdChange(picked.id);
                }
              }
            }}
            className={`px-2 py-1 rounded font-bold transition ${
              tsumegoFilterPly === opt
                ? 'bg-amber-500 text-slate-950 shadow'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
            }`}
          >
            {opt === 'all'
              ? t('studio.tsumego.filter_all')
              : opt === '13+'
                ? t('studio.tsumego.ply_13plus')
                : t('position_editor.move_limit_fmt', { count: opt })}
          </button>
        ))}
      </div>

      {/* Random & Masked Mode Controls */}
      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        <button
          type="button"
          onClick={onToggleRandom}
          className={`px-2.5 py-1.5 rounded-lg border font-bold transition flex items-center justify-center gap-1 ${
            isTsumegoRandom
              ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-200'
              : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
          }`}
        >
          <span>🎲</span>
          <span>{t('studio.tsumego.random_mode')}</span>
        </button>
        <button
          type="button"
          onClick={onToggleMasked}
          className={`px-2.5 py-1.5 rounded-lg border font-bold transition flex items-center justify-center gap-1 ${
            isTsumegoMasked
              ? 'bg-violet-500/20 border-violet-500/60 text-violet-200'
              : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
          }`}
        >
          <span>🎭</span>
          <span>{t('studio.tsumego.masked_mode')}</span>
        </button>
      </div>

      <button
        type="button"
        disabled={filteredTsumegoList.length === 0}
        onClick={onSelectNextTsumego}
        className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-bold shadow transition flex items-center justify-center gap-1.5"
      >
        <span>🎲</span>
        <span>{t('studio.tsumego.next_random_btn')}</span>
      </button>

      {/* Problem list (hidden in Masked mode to prevent spoiling title / ply count / tags) */}
      {isTsumegoMasked ? (
        <div className="rounded-xl border border-violet-500/30 bg-violet-950/20 p-3 text-[11px] text-violet-200 leading-relaxed">
          🎭 {t('studio.tsumego.masked_list_hidden_hint')}
        </div>
      ) : filteredTsumegoList.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-center text-xs text-slate-400">
          {t('studio.tsumego.empty_pool')}
        </div>
      ) : (
        <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
          {filteredTsumegoList.map((p) => {
            const isSelected = p.id === (activeTsumego?.id || selectedTsumegoId);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectTsumego(p.id)}
                className={`w-full text-left p-2.5 rounded-lg border transition flex items-center justify-between gap-2 ${
                  isSelected
                    ? 'bg-amber-500/15 border-amber-500/60 text-white'
                    : 'bg-slate-800/40 border-slate-800 text-slate-300 hover:bg-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      {t('studio.tsumego.ply_badge', '{{count}}手詰', { count: p.moveLimit })}
                    </span>
                    <span className="text-xs font-bold truncate">
                      {p.title || t('studio.tsumego.problem_number', '問題 #{{id}}', { id: p.id })}
                    </span>
                  </div>
                  {p.tags.length > 0 && (
                    <p className="text-[10px] text-slate-400 truncate mt-0.5">
                      {p.tags.join(' ・ ')}
                    </p>
                  )}
                </div>
                {p.lastReviewedAt && (
                  <span className="text-emerald-400 text-xs shrink-0" title="Solved">
                    ✓
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
