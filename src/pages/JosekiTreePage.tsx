/**
 * Dedicated Full-Page Joseki Tree (棋樹) Route (/tree).
 * Promotes JosekiTreeVisualizer from an overlay modal to a first-class page
 * with direct navigation back to Study Board, Library, Tactics, and the /guide/tree help page.
 * Follows Rule 1: strictly English code, comments, and identifiers; UI strings via t().
 * Follows Rule 2: strict TypeScript, zero any.
 */

import React, { useEffect, useState } from 'react';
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
import { loadSavedStudioGames, SavedStudioGame } from '../utils/studioKifuStorage';
import { initKifuRecordStorage } from '../utils/kifuRecordStorage';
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
