/**
 * Pro Style Similarity Diagnosis & Model Game Recommendations Section (Issue #118).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { ProStyleDiagnosisSummary } from '../../utils/proStyleMatcher';

export interface ProStyleMatchSectionProps {
  summary: ProStyleDiagnosisSummary;
}

export const ProStyleMatchSection: React.FC<ProStyleMatchSectionProps> = ({
  summary,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <section className="rounded-2xl bg-slate-900/80 border border-slate-800 p-4 space-y-3 shadow-xl">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
            <span>👑</span>
            <span>{t('pro_style_match.title')}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('pro_style_match.subtitle', {
              userGames: summary.userGamesCount,
              proCount: summary.proPlayersEvaluated,
            })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/players')}
          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 transition cursor-pointer"
        >
          {t('pro_style_match.view_players_btn')}
        </button>
      </div>

      {summary.matches.length === 0 ? (
        <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-400">
          {t('pro_style_match.empty')}
        </div>
      ) : (
        <div className="space-y-3">
          {summary.matches.map((match, idx) => (
            <div
              key={match.playerId}
              className={`p-3 rounded-xl border space-y-2.5 ${
                idx === 0
                  ? 'bg-indigo-950/30 border-indigo-500/40'
                  : 'bg-slate-950/60 border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-bold text-slate-100 truncate">
                    {match.playerName}
                  </span>
                  {match.playerTitle && (
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {match.playerTitle}
                    </span>
                  )}
                  {idx === 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-indigo-500/25 border border-indigo-400/40 text-[10px] font-bold text-indigo-200 shrink-0">
                      {t('pro_style_match.top_match_badge')}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-slate-400">
                    {t('pro_style_match.compared_games', {
                      count: match.comparedGamesCount,
                    })}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/35 text-xs font-mono font-bold text-emerald-300">
                    {t('pro_style_match.match_rate', {
                      rate: match.matchRatePct,
                    })}
                  </span>
                </div>
              </div>

              {match.sharedOpenings.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {match.sharedOpenings.map((op) => (
                    <span
                      key={op}
                      className="px-2 py-0.5 rounded bg-slate-800/80 border border-slate-700 text-[10px] text-slate-300"
                    >
                      {op}
                    </span>
                  ))}
                </div>
              )}

              {match.recommendedGames.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-bold text-slate-400">
                    {t('pro_style_match.recommended_games')}
                  </div>
                  <div className="space-y-1.5">
                    {match.recommendedGames.map((game) => (
                      <div
                        key={game.recordId}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-200 truncate">
                            {game.title}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {game.openingName} · {game.matchRatePct}% (
                            {game.matchedPlies}/{game.totalComparedPlies})
                          </div>
                          {game.matchedUserGame && (
                            <button
                              type="button"
                              onClick={() =>
                                navigate(
                                  `/studio?gameId=${encodeURIComponent(
                                    game.matchedUserGame!.recordId
                                  )}`
                                )
                              }
                              className="mt-0.5 text-[10px] text-amber-300/90 hover:text-amber-200 underline decoration-dotted truncate max-w-full text-left cursor-pointer"
                            >
                              {t('pro_style_match.matched_user_game', {
                                title: game.matchedUserGame.title,
                              })}
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `/studio?gameId=${encodeURIComponent(game.recordId)}`
                            )
                          }
                          className="px-2 py-1 rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 text-[11px] font-semibold shrink-0 cursor-pointer"
                        >
                          {t('pro_style_match.open_game_btn')}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
