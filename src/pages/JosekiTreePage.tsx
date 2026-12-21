/**
 * Dedicated Full-Page Joseki Tree (棋樹) Route (/tree).
 * Promotes JosekiTreeVisualizer from an overlay modal to a first-class page
 * with direct navigation back to Study Board, Library, Tactics, and the /guide/tree help page.
 * Follows Rule 1: strictly English code, comments, and identifiers; UI strings via t().
 * Follows Rule 2: strict TypeScript, zero any.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSmartBack } from '../hooks/useSmartBack';
import { useSettings } from '../contexts/SettingsContext';
import { usePageQuickPins } from '../hooks/usePageQuickPins';
import { PageHeaderShell } from '../components/layout/PageHeaderShell';
import {
  StudioMenuCategory,
  StudioQuickAccessMenu,
} from '../components/studio/StudioQuickAccessMenu';
import type { StudioQuickPinsByDevice } from '../utils/appSettingsStorage';
import { JosekiTreeVisualizer } from '../components/tree/JosekiTreeVisualizer';
import { RepertoireGapPanel } from '../components/tree/RepertoireGapPanel';
import { loadSavedStudioGames, SavedStudioGame } from '../utils/studioKifuStorage';
import { initKifuRecordStorage, loadKifuRecords } from '../utils/kifuRecordStorage';
import { detectWantedBranches } from '../utils/wantedBranches';
import { toCountBucket, trackEvent } from '../utils/analytics';

const TREE_DEFAULT_QUICK_PINS: StudioQuickPinsByDevice = {
  mobile: ['act:studio', 'act:library', 'act:guide', 'act:settings'],
  tablet: ['act:studio', 'act:library', 'act:tactics', 'act:guide', 'act:settings'],
  desktop: ['act:studio', 'act:library', 'act:tactics', 'act:guide', 'act:settings'],
};

export const JosekiTreePage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const goBack = useSmartBack('/');
  const { openSettings } = useSettings();
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const {
    pins: quickPins,
    maxPins: maxQuickPins,
    togglePin: handleToggleQuickPin,
    reorderPins: handleReorderQuickPins,
    resetPins: handleResetQuickPins,
  } = usePageQuickPins('tree', TREE_DEFAULT_QUICK_PINS);
  const [games, setGames] = useState<SavedStudioGame[]>(() => loadSavedStudioGames());
  const wantedBranches = useMemo(
    () => detectWantedBranches(loadKifuRecords()),
    [games]
  );

  useEffect(() => {
    let cancelled = false;
    void initKifuRecordStorage().then(() => {
      if (!cancelled) {
        const loaded = loadSavedStudioGames();
        setGames(loaded);
        trackEvent('tree_open', { gamesBucket: toCountBucket(loaded.length) });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleNavigateToStudio = (gameId?: string, ply?: number) => {
    if (gameId) {
      const targetPly = typeof ply === 'number' && ply > 0 ? ply : 0;
      navigate(`/studio?gameId=${encodeURIComponent(gameId)}&ply=${targetPly}`);
      return;
    }
    navigate('/studio');
  };

  return (
    <div className="h-screen pb-14 md:pb-0 bg-slate-950 text-slate-100 flex flex-col overflow-hidden font-sans">
      <PageHeaderShell
        onBack={goBack}
        icon="🌳"
        title={t('tree_page.title')}
        titleClassName="text-sm sm:text-base font-bold text-emerald-300"
        subtitle={t('tree_page.subtitle')}
        maxWidthClassName="max-w-[1600px]"
        className="z-20 px-3 sm:px-5 py-2.5 shrink-0"
        innerClassName="gap-2"
        actions={(() => {
          const treeMenuCategories: StudioMenuCategory[] = [
            {
              id: 'nav',
              icon: '🧭',
              label: t('page_menu.cat_nav'),
              actions: [
                {
                  id: 'studio',
                  icon: '✨',
                  label: t('nav.studio'),
                  onClick: () => navigate('/studio'),
                },
                {
                  id: 'library',
                  icon: '📚',
                  label: t('library_page.nav_label'),
                  onClick: () => navigate('/library'),
                },
                {
                  id: 'tactics',
                  icon: '📁',
                  label: t('studio.header.tactics_library'),
                  onClick: () => navigate('/tactics'),
                },
                {
                  id: 'guide',
                  icon: '❓',
                  label: t('guide.title'),
                  onClick: () => navigate('/guide/tree'),
                },
                {
                  id: 'settings',
                  icon: '⚙️',
                  label: t('settings.title'),
                  onClick: () => openSettings(),
                },
              ],
            },
          ];

          return (
            <StudioQuickAccessMenu
              categories={treeMenuCategories}
              pins={quickPins}
              maxPins={maxQuickPins}
              menuTitle={t('page_menu.title')}
              onTogglePin={handleToggleQuickPin}
              onReorderPins={handleReorderQuickPins}
              onResetPins={handleResetQuickPins}
              isOpen={isHeaderMenuOpen}
              onOpenChange={setIsHeaderMenuOpen}
            />
          );
        })()}
      />

      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {wantedBranches.length > 0 && (
          <div className="mx-3 sm:mx-5 mt-2 p-2.5 rounded-xl bg-amber-950/30 border border-amber-500/30 shrink-0">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-1.5">
              <div>
                <span className="text-xs font-bold text-amber-300">
                  🎯 {t('wanted_branches.title')}
                </span>
                <span className="text-[11px] text-slate-400 ml-2">
                  {t('wanted_branches.subtitle')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigate('/library')}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 text-[11px] font-semibold transition cursor-pointer"
              >
                {t('wanted_branches.import_btn')}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {wantedBranches.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-900/80 border border-slate-800 text-[11px]"
                >
                  <span className="font-bold text-slate-200">
                    {t('wanted_branches.ply_move', {
                      ply: item.ply,
                      move: item.moveJapanese,
                    })}
                  </span>
                  <span className="text-amber-300 font-mono text-[10px]">
                    {t('wanted_branches.self_count', { count: item.selfCount })}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleNavigateToStudio(item.sampleRecordId, item.ply)
                    }
                    className="px-1.5 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 text-[10px] font-semibold cursor-pointer"
                  >
                    {t('wanted_branches.open_sample_btn')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        <RepertoireGapPanel />
        <JosekiTreeVisualizer
          games={games}
          maxPlyLimit={30}
          onOpenGame={(game, ply) => handleNavigateToStudio(game.id, ply)}
          onSelectPosition={(_sfen, gameId, ply) => handleNavigateToStudio(gameId, ply)}
        />
      </main>
    </div>
  );
};
