/**
 * Portal / Welcome Home Screen for 棋樹 (joseki-tree).
 * Clean landing screen with:
 *  1. One-click "Resume last session" banner
 *  2. 4 Primary action cards (Study, Sparring, Quiz, Library)
 *  3. Recent games & studies quick list
 * Follows Rule 1: strictly English code, comments, identifiers; UI strings via t().
 * Follows Rule 2: strict TypeScript, zero any.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { TreeGrowthBanner } from '../components/home/TreeGrowthBanner';
import {
  computeTreeGrowthSummary,
  loadBranchMasteryMap,
} from '../utils/branchMastery';
import { loadTacticsItems } from '../utils/tacticsStorage';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  loadLastStudioSession,
  loadRecentlyOpenedGames,
  loadSavedStudioGames,
  SavedStudioGame,
  StudioLastSession,
} from '../utils/studioKifuStorage';
import { loadQuizPool } from '../utils/quizPoolStorage';
import { pickDailyOneDrill } from '../utils/dailyOneDrill';
import { ShogiRulebookModal } from '../components/common/ShogiRulebookModal';
import { useSettings } from '../contexts/SettingsContext';
import { PageHeaderShell } from '../components/layout/PageHeaderShell';
import {
  buildMainlineTreeFromGames,
  compressTreeToBranchPoints,
  layoutOrganicTree,
  VisualTreeNode,
} from '../components/tree/JosekiTreeVisualizer';
import { aggregateMotivationActivity } from '../utils/activityAggregator';
import { buildMaintenanceSummary } from '../utils/maintenanceTasks';
import {
  initKifuRecordStorage,
  loadKifuRecords,
} from '../utils/kifuRecordStorage';
import { getSafeStorage, loadMatchRecords } from '../utils/matchHistoryStorage';
import { loadSrsCards } from '../utils/srsStorage';
import { loadPlayerProfiles } from '../utils/playerStorage';
import type { KifuRecord } from '../types/kifuRecord';
import type { MatchRecord } from '../types/match';
import type { ShogiPlayerProfile } from '../types/player';
import type { SRSReviewCard } from '../types/srs';
import { usePwaInstallPrompt } from '../hooks/usePwaInstallPrompt';
import { useDeviceLayout } from '../hooks/useDeviceLayout';
import {
  StudioMenuCategory,
  StudioQuickAccessMenu,
} from '../components/studio/StudioQuickAccessMenu';
import { usePageQuickPins } from '../hooks/usePageQuickPins';
import type { StudioQuickPinsByDevice } from '../utils/appSettingsStorage';

const HOME_ONBOARDING_DISMISSED_KEY = 'joseki_tree_home_onboarding_dismissed';

const HOME_DEFAULT_QUICK_PINS: StudioQuickPinsByDevice = {
  mobile: ['act:guide', 'act:lang', 'act:settings'],
  tablet: ['act:tactics', 'act:rulebook', 'act:guide', 'act:lang', 'act:settings'],
  desktop: ['act:tactics', 'act:rulebook', 'act:guide', 'act:lang', 'act:settings'],
};

function layoutMiniVerticalTree(
  root: VisualTreeNode,
  viewWidth: number,
  viewHeight: number
): { nodes: VisualTreeNode[]; links: Array<{ source: VisualTreeNode; target: VisualTreeNode }> } {
  const allNodes: VisualTreeNode[] = [];
  const allLinks: Array<{ source: VisualTreeNode; target: VisualTreeNode }> = [];
  const leftMargin = 36;
  const rightMargin = 36;
  const topMargin = 26;
  const bottomMargin = 28;
  const usableWidth = Math.max(120, viewWidth - leftMargin - rightMargin);
  const usableHeight = Math.max(80, viewHeight - topMargin - bottomMargin);

  let maxPlyFound = 0;
  const countLeaves = (node: VisualTreeNode): number => {
    if (node.ply > maxPlyFound) maxPlyFound = node.ply;
    if (node.children.length === 0) return 1;
    return node.children.reduce((sum, child) => sum + countLeaves(child), 0);
  };
  const leafCount = Math.max(1, countLeaves(root));

  const getY = (ply: number): number => {
    if (maxPlyFound === 0) return viewHeight - bottomMargin;
    return viewHeight - bottomMargin - (ply / maxPlyFound) * usableHeight;
  };

  const stepX = leafCount > 1 ? usableWidth / (leafCount - 1) : 0;
  let leafIndex = 0;

  const assignCoords = (node: VisualTreeNode) => {
    node.y = getY(node.ply);
    allNodes.push(node);

    if (node.children.length === 0) {
      node.x = leafCount === 1 ? viewWidth / 2 : leftMargin + leafIndex * stepX;
      leafIndex += 1;
      return;
    }

    node.children.forEach((child) => {
      allLinks.push({ source: node, target: child });
      assignCoords(child);
    });

    const firstChild = node.children[0];
    const lastChild = node.children[node.children.length - 1];
    if (firstChild?.x !== undefined && lastChild?.x !== undefined) {
      node.x = (firstChild.x + lastChild.x) / 2;
    } else {
      node.x = viewWidth / 2;
    }
  };

  assignCoords(root);
  return { nodes: allNodes, links: allLinks };
}

export const HomePage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { openSettings, updateSettings } = useSettings();
  const { device, orientation } = useDeviceLayout();
  const isMobile = device === 'mobile';
  const isCockpitTwoCol =
    device === 'desktop' || (device === 'tablet' && orientation === 'landscape');
  const { canInstall, isIosManualInstall, promptInstall } = usePwaInstallPrompt();
  const [showIosInstallGuide, setShowIosInstallGuide] = useState(false);
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const {
    pins: quickPins,
    maxPins: maxQuickPins,
    togglePin: handleToggleQuickPin,
    reorderPins: handleReorderQuickPins,
    resetPins: handleResetQuickPins,
  } = usePageQuickPins('home', HOME_DEFAULT_QUICK_PINS);

  const [lastSession, setLastSession] = useState<StudioLastSession | null>(null);
  const [allGames, setAllGames] = useState<SavedStudioGame[]>([]);
  const [recentGames, setRecentGames] = useState<SavedStudioGame[]>([]);
  const [openedAtById, setOpenedAtById] = useState<Map<string, string>>(() => new Map());
  const [quizPoolCount, setQuizPoolCount] = useState<number>(0);
  const [kifuRecords, setKifuRecords] = useState<KifuRecord[]>(() =>
    loadKifuRecords()
  );
  const [matchRecords, setMatchRecords] = useState<MatchRecord[]>(() =>
    loadMatchRecords()
  );
  const [srsCards, setSrsCards] = useState<SRSReviewCard[]>(() =>
    loadSrsCards()
  );
  const dailyDrill = useMemo(
    () => pickDailyOneDrill(loadQuizPool(), srsCards),
    [srsCards]
  );
  const [playerProfiles, setPlayerProfiles] = useState<ShogiPlayerProfile[]>(() =>
    loadPlayerProfiles()
  );
  const [isRulebookOpen, setIsRulebookOpen] = useState(false);
  const [isOnboardingDismissed, setIsOnboardingDismissed] = useState<boolean>(() => {
    try {
      return getSafeStorage().getItem(HOME_ONBOARDING_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  const handleDismissOnboarding = () => {
    setIsOnboardingDismissed(true);
    try {
      getSafeStorage().setItem(HOME_ONBOARDING_DISMISSED_KEY, '1');
    } catch {
      // ignore storage failure
    }
  };

  useEffect(() => {
    const refreshFromLocal = () => {
      const session = loadLastStudioSession();
      // Ignore legacy hardcoded demo game (第36期竜王戦七番勝負 第1局) if lingering in localStorage
      if (session && session.gameTitle?.includes('第36期竜王戦七番勝負')) {
        // Clear out the demo game residue
        try {
          localStorage.removeItem('joseki_tree_last_session');
        } catch {
          // ignore
        }
        setLastSession(null);
      } else {
        setLastSession(session);
      }

      const games = loadSavedStudioGames();
      setAllGames(games);
      const openedMap = new Map(
        loadRecentlyOpenedGames().map((entry) => [entry.id, entry.openedAt])
      );
      setOpenedAtById(openedMap);
      // Prioritize recently opened games, then fall back to updatedAt descending
      const sorted = [...games].sort((a, b) => {
        const aOpened = openedMap.get(a.id);
        const bOpened = openedMap.get(b.id);
        if (aOpened && bOpened) {
          return new Date(bOpened).getTime() - new Date(aOpened).getTime();
        }
        if (aOpened) return -1;
        if (bOpened) return 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
      setRecentGames(sorted.slice(0, 5));
      setQuizPoolCount(loadQuizPool().length);
      setKifuRecords(loadKifuRecords());
      setMatchRecords(loadMatchRecords());
      setSrsCards(loadSrsCards());
      setPlayerProfiles(loadPlayerProfiles());
    };

    refreshFromLocal();
    let cancelled = false;
    void initKifuRecordStorage().then(() => {
      if (!cancelled) {
        refreshFromLocal();
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const activityStats = useMemo(
    () =>
      aggregateMotivationActivity({
        kifuRecords,
        matchRecords,
        srsCards,
        playerProfiles,
      }),
    [kifuRecords, matchRecords, srsCards, playerProfiles]
  );

  const maintenanceSummary = useMemo(
    () => buildMaintenanceSummary(kifuRecords, playerProfiles),
    [kifuRecords, playerProfiles]
  );

  const treePreview = useMemo(() => {
    const proCount = allGames.filter((g) => (g.gameKind ?? 'other') === 'pro').length;
    const selfCount = allGames.filter((g) => (g.gameKind ?? 'other') === 'self').length;
    const fullStatsTree = buildMainlineTreeFromGames(allGames, 30);
    const compressedStats = compressTreeToBranchPoints(fullStatsTree);
    const statsLayout = layoutOrganicTree(compressedStats, 600, 360);
    const branchCount = statsLayout.nodes.filter((n) => n.isBranchPoint).length;
    const maxPly = statsLayout.nodes.reduce((m, n) => Math.max(m, n.ply), 0);

    // Zoomed-in 5-ply opening tree for the HomePage preview (bottom-to-top vertical layout)
    const miniTree = buildMainlineTreeFromGames(allGames, 5);
    const miniCompressed = compressTreeToBranchPoints(miniTree);
    const miniLayout = layoutMiniVerticalTree(miniCompressed, 720, 260);

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of miniLayout.nodes) {
      const nx = n.x ?? 0;
      const ny = n.y ?? 0;
      if (nx < minX) minX = nx;
      if (nx > maxX) maxX = nx;
      if (ny < minY) minY = ny;
      if (ny > maxY) maxY = ny;
    }
    const padX = 42;
    const padTop = 20;
    const padBottom = 24;
    const viewBox =
      miniLayout.nodes.length > 0 && Number.isFinite(minX)
        ? `${minX - padX} ${minY - padTop} ${Math.max(120, maxX - minX + padX * 2)} ${Math.max(120, maxY - minY + padTop + padBottom)}`
        : '0 0 720 420';

    return {
      proCount,
      selfCount,
      branchCount,
      maxPly,
      viewBox,
      nodes: miniLayout.nodes,
      links: miniLayout.links,
    };
  }, [allGames]);

  const toggleLanguage = () => {
    const nextLang = i18n.language === 'ja' ? 'en' : 'ja';
    updateSettings({ language: nextLang });
    void i18n.changeLanguage(nextLang);
  };

  const getRelativeTime = (isoString: string): string => {
    try {
      const diffMs = Date.now() - new Date(isoString).getTime();
      const diffMin = Math.floor(diffMs / (1000 * 60));
      if (diffMin < 1) return i18n.language === 'ja' ? 'たった今' : 'just now';
      if (diffMin < 60) return i18n.language === 'ja' ? `${diffMin}分前` : `${diffMin}m ago`;
      const diffHours = Math.floor(diffMin / 60);
      if (diffHours < 24) return i18n.language === 'ja' ? `${diffHours}時間前` : `${diffHours}h ago`;
      const diffDays = Math.floor(diffHours / 24);
      return i18n.language === 'ja' ? `${diffDays}日前` : `${diffDays}d ago`;
    } catch {
      return '';
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-amber-500/30">
      <PageHeaderShell
        className="border-amber-950/40 bg-slate-900/80 px-3 sm:px-6 py-2.5 sm:py-3.5 shadow-lg"
        innerClassName="flex-nowrap gap-2"
        leading={
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-amber-500 to-amber-700 flex items-center justify-center text-slate-950 font-black text-lg sm:text-xl shadow-md shadow-amber-900/30 shrink-0">
            {t('app.logo_char')}
          </div>
        }
        title={t('app.title')}
        titleClassName="text-base sm:text-lg font-black bg-gradient-to-r from-amber-200 via-amber-400 to-amber-500 bg-clip-text text-transparent tracking-wide whitespace-nowrap shrink-0"
        titleBadge={
          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20 whitespace-nowrap shrink-0">
            v{__APP_VERSION__}
          </span>
        }
        subtitle={t('home.badge')}
        actions={
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {canInstall && (
              <button
                type="button"
                onClick={() => {
                  void promptInstall();
                }}
                className="px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white font-bold transition flex items-center gap-1.5 shadow shrink-0 whitespace-nowrap"
                title={t('home.install_pwa_btn')}
              >
                <span>📲</span>
                <span className="hidden sm:inline">{t('home.install_pwa_btn')}</span>
              </button>
            )}
            {isIosManualInstall && (
              <button
                type="button"
                onClick={() => setShowIosInstallGuide((v) => !v)}
                aria-expanded={showIosInstallGuide}
                className="px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white font-bold transition flex items-center gap-1.5 shadow shrink-0 whitespace-nowrap"
                title={t('home.install_pwa_btn')}
              >
                <span>📲</span>
                <span className="hidden sm:inline">{t('home.install_pwa_btn')}</span>
              </button>
            )}
            {(() => {
              const homeMenuCategories: StudioMenuCategory[] = [
                {
                  id: 'actions',
                  icon: '⚡',
                  label: t('page_menu.cat_actions'),
                  actions: [
                    {
                      id: 'tactics',
                      icon: '📚',
                      label: t('home.tactics_notebook_btn', '定跡ノート'),
                      onClick: () => navigate('/tactics'),
                    },
                    {
                      id: 'rulebook',
                      icon: '📖',
                      label: t('home.open_rulebook'),
                      onClick: () => navigate('/rulebook'),
                    },
                    {
                      id: 'lang',
                      icon: '🌐',
                      label: t('page_menu.toggle_lang'),
                      keepOpenOnClick: true,
                      onClick: toggleLanguage,
                    },
                    {
                      id: 'settings',
                      icon: '⚙️',
                      label: t('settings.title'),
                      onClick: () => openSettings(),
                    },
                  ],
                },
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
                      id: 'dual-studio',
                      icon: '🪞',
                      label: t('dual_studio.title'),
                      onClick: () => navigate('/dual-studio'),
                    },
                    {
                      id: 'library',
                      icon: '📚',
                      label: t('library_page.nav_label'),
                      onClick: () => navigate('/library'),
                    },
                    {
                      id: 'tree',
                      icon: '🌳',
                      label: t('studio.header.view_tree'),
                      onClick: () => navigate('/tree'),
                    },
                    {
                      id: 'players',
                      icon: '🏯',
                      label: t('players_page.nav_label'),
                      onClick: () => navigate('/players'),
                    },
                    {
                      id: 'stats',
                      icon: '📊',
                      label: t('stats_page.nav_label'),
                      onClick: () => navigate('/stats'),
                    },
                    {
                      id: 'guide',
                      icon: '❓',
                      label: t('guide.title'),
                      onClick: () => navigate('/guide'),
                    },
                  ],
                },
              ];

              return (
                <StudioQuickAccessMenu
                  categories={homeMenuCategories}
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
          </div>
        }
      />

      {/* Cockpit Main Content */}
      <main
        className={
          isCockpitTwoCol
            ? 'flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-4 sm:py-5 flex flex-col gap-4'
            : 'flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 flex flex-col gap-3.5'
        }
      >
        {isIosManualInstall && showIosInstallGuide && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/60 px-4 py-3 text-xs text-emerald-100 flex items-start justify-between gap-3 shadow-lg">
            <div className="space-y-1">
              <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                <span>📲</span>
                <span>{t('pwa.ios_install_title')}</span>
              </div>
              <p className="text-emerald-100/90 leading-relaxed">
                {t('pwa.ios_install_steps')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowIosInstallGuide(false)}
              aria-label={t('pwa.ios_install_close')}
              className="px-2 py-1 rounded bg-slate-900/60 hover:bg-slate-800 text-slate-300 text-xs shrink-0 transition"
            >
              ×
            </button>
          </div>
        )}

        {(() => {
          const visibleRecentGames = isMobile ? recentGames.slice(0, 3) : recentGames;

          const resumeBanner = lastSession ? (
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-amber-950/60 via-slate-900 to-slate-900 border border-amber-500/40 p-4 sm:p-5 shadow-xl shadow-amber-950/20 transition hover:border-amber-500/60 group">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 relative z-10">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="flex h-2 w-2 relative">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
                    </span>
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                      {t('home.resume_card_title')}
                    </span>
                    <span className="text-[11px] text-slate-400 font-mono">
                      ({getRelativeTime(lastSession.updatedAt)})
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-100 group-hover:text-amber-200 transition">
                    {lastSession.gameTitle}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-amber-300 font-mono font-semibold border border-slate-700">
                      {t('home.ply_count', { ply: lastSession.currentPly })} / {lastSession.totalPlies}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      {t(`home.mode_label.${lastSession.activeMode}`)}
                    </span>
                    {lastSession.isDualStudio && (
                      <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                        🪞 {t('dual_studio.title')}
                      </span>
                    )}
                    {lastSession.senteName && lastSession.goteName && (
                      <span className="text-slate-400">
                        ☗ {lastSession.senteName} vs ☖ {lastSession.goteName}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      lastSession.isDualStudio
                        ? '/dual-studio?resume=true'
                        : '/studio?resume=true'
                    )
                  }
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs sm:text-sm shadow-lg shadow-amber-900/30 transition active:scale-95 flex items-center justify-center gap-2 shrink-0"
                >
                  <span>⚡</span>
                  <span>{t('home.resume_btn')}</span>
                  <span>▶</span>
                </button>
              </div>
              <div className="absolute -right-10 -bottom-10 w-48 h-48 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
            </div>
          ) : null;

          const onboardingCard =
            !isOnboardingDismissed &&
            !lastSession &&
            allGames.length === 0 &&
            kifuRecords.length === 0 &&
            matchRecords.length === 0 ? (
              <section className="rounded-2xl bg-gradient-to-br from-amber-950/40 via-slate-900 to-slate-900 border border-amber-500/40 p-4 sm:p-5 shadow-xl space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      {t('home.onboarding.badge')}
                    </span>
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-100">
                      {t('home.onboarding.title')}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {t('home.onboarding.subtitle')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDismissOnboarding}
                    aria-label={t('home.onboarding_dismiss')}
                    title={t('home.onboarding_dismiss')}
                    className="px-2 py-1 rounded-lg bg-slate-900/70 hover:bg-slate-800 border border-slate-700/80 text-slate-400 hover:text-slate-200 text-xs transition shrink-0"
                  >
                    ✕
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-amber-500/30 bg-slate-950/60 p-3 flex flex-col justify-between gap-2">
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-amber-300">
                        📥 {t('home.onboarding.step1_title')}
                      </p>
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {t('home.onboarding.step1_desc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/studio?modal=import')}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition"
                    >
                      {t('home.onboarding.step1_cta')} →
                    </button>
                  </div>

                  <div className="rounded-xl border border-emerald-500/30 bg-slate-950/60 p-3 flex flex-col justify-between gap-2">
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-emerald-300">
                        ♟️ {t('home.onboarding.step2_title')}
                      </p>
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {t('home.onboarding.step2_desc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/studio')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white font-bold text-xs transition"
                    >
                      {t('home.onboarding.step2_cta')} →
                    </button>
                  </div>

                  <div className="rounded-xl border border-sky-500/30 bg-slate-950/60 p-3 flex flex-col justify-between gap-2">
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-sky-300">
                        📘 {t('home.onboarding.step3_title')}
                      </p>
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {t('home.onboarding.step3_desc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/guide/quickstart')}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 font-bold text-xs transition"
                    >
                      {t('home.onboarding.step3_cta')} →
                    </button>
                  </div>
                </div>
              </section>
            ) : null;

          const launcherGrid = (
            <div
              className={`grid ${
                isCockpitTwoCol ? 'grid-cols-4 gap-3' : 'grid-cols-2 gap-2.5 sm:gap-3'
              }`}
            >
              {/* Card 1: Tree Study */}
              <div className="group rounded-2xl bg-slate-900/90 border border-slate-800 hover:border-amber-500/50 p-3 sm:p-4 flex flex-col justify-between gap-2.5 transition-all duration-200 hover:shadow-lg hover:shadow-amber-950/20">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-lg shrink-0">
                      🌲
                    </span>
                    <h3 className="text-sm font-bold text-slate-100 group-hover:text-amber-300 transition truncate">
                      {t('home.cards.study_title')}
                    </h3>
                  </div>
                  {isCockpitTwoCol && (
                    <p className="text-[11px] leading-snug text-slate-400 line-clamp-2">
                      {t('home.cards.study_desc')}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => navigate('/studio?new=true')}
                    className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-amber-600 hover:text-slate-950 text-slate-200 text-xs font-bold transition flex items-center justify-center gap-1.5 border border-slate-700 hover:border-amber-500"
                  >
                    <span>➕</span>
                    <span className="truncate">{t('home.cards.study_btn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/dual-studio')}
                    className="w-full py-1.5 px-3 rounded-xl bg-slate-900 hover:bg-indigo-600/20 text-indigo-300 text-[11px] font-bold transition flex items-center justify-center gap-1.5 border border-indigo-500/30 hover:border-indigo-400/60"
                  >
                    <span>🪞</span>
                    <span className="truncate">{t('dual_studio.title')}</span>
                  </button>
                </div>
              </div>

              {/* Card 2: AI Sparring Match */}
              <div className="group rounded-2xl bg-slate-900/90 border border-slate-800 hover:border-rose-500/50 p-3 sm:p-4 flex flex-col justify-between gap-2.5 transition-all duration-200 hover:shadow-lg hover:shadow-rose-950/20">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-lg shrink-0">
                      ⚔️
                    </span>
                    <h3 className="text-sm font-bold text-slate-100 group-hover:text-rose-300 transition truncate">
                      {t('home.cards.match_title')}
                    </h3>
                  </div>
                  {isCockpitTwoCol && (
                    <p className="text-[11px] leading-snug text-slate-400 line-clamp-2">
                      {t('home.cards.match_desc')}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/studio?mode=match')}
                  className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-rose-600 hover:text-white text-slate-200 text-xs font-bold transition flex items-center justify-center gap-1.5 border border-slate-700 hover:border-rose-500"
                >
                  <span>⚔️</span>
                  <span className="truncate">{t('home.cards.match_btn')}</span>
                </button>
              </div>

              {/* Card 3: Tactical Quizzes */}
              <div className="group rounded-2xl bg-slate-900/90 border border-slate-800 hover:border-indigo-500/50 p-3 sm:p-4 flex flex-col justify-between gap-2.5 transition-all duration-200 hover:shadow-lg hover:shadow-indigo-950/20">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-lg shrink-0">
                        🎯
                      </span>
                      <h3 className="text-sm font-bold text-slate-100 group-hover:text-indigo-300 transition truncate">
                        {t('home.cards.quiz_title')}
                      </h3>
                    </div>
                    {quizPoolCount > 0 && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-semibold font-mono shrink-0">
                        {t('home.daily_drill_badge')}
                      </span>
                    )}
                  </div>
                  {isCockpitTwoCol && (
                    <p className="text-[11px] leading-snug text-slate-400 line-clamp-2">
                      {t('home.cards.quiz_desc')}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  {dailyDrill && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          `/studio?quiz=true&quizId=${encodeURIComponent(dailyDrill.card.id)}`
                        )
                      }
                      className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:brightness-110 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 shadow"
                    >
                      <span>⚡</span>
                      <span className="truncate">{t('home.daily_drill_start_btn')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => navigate('/studio?quiz=true')}
                    className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-indigo-600 hover:text-white text-slate-200 text-xs font-bold transition flex items-center justify-center gap-1.5 border border-slate-700 hover:border-indigo-500"
                  >
                    <span>🎯</span>
                    <span className="truncate">{t('home.cards.quiz_btn')}</span>
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => navigate('/studio?mode=tsumego')}
                      className="py-1 px-2 bg-slate-800/80 hover:bg-slate-700 text-amber-300 text-[11px] font-bold rounded-lg border border-amber-500/30 transition flex items-center justify-center gap-1 truncate"
                    >
                      <span>👑</span>
                      <span className="truncate">{t('home.cards.tsumego_btn')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/studio?mode=trace')}
                      className="py-1 px-2 bg-slate-800/80 hover:bg-slate-700 text-indigo-300 text-[11px] font-bold rounded-lg border border-indigo-500/30 transition flex items-center justify-center gap-1 truncate"
                    >
                      <span>✍️</span>
                      <span className="truncate">{t('home.cards.trace_btn')}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Card 4: Kifu Library & Management */}
              <div className="group rounded-2xl bg-slate-900/90 border border-slate-800 hover:border-amber-500/50 p-3 sm:p-4 flex flex-col justify-between gap-2.5 transition-all duration-200 hover:shadow-lg hover:shadow-amber-950/20">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-lg shrink-0">
                      📚
                    </span>
                    <h3 className="text-sm font-bold text-slate-100 group-hover:text-amber-300 transition truncate">
                      {t('home.cards.library_title')}
                    </h3>
                  </div>
                  {isCockpitTwoCol && (
                    <p className="text-[11px] leading-snug text-slate-400 line-clamp-2">
                      {t('home.cards.library_desc')}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => navigate('/library')}
                    className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-amber-600 hover:text-slate-950 text-slate-200 text-xs font-bold transition flex items-center justify-center gap-1.5 border border-slate-700 hover:border-amber-500"
                  >
                    <span>📚</span>
                    <span className="truncate">{t('library_page.open_page_btn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/players')}
                    className="w-full py-1 px-2 bg-slate-800/80 hover:bg-slate-700 text-amber-300 text-[11px] font-bold rounded-lg border border-amber-500/30 transition flex items-center justify-center gap-1 truncate"
                    title={t('players_page.subtitle')}
                  >
                    <span>🏯</span>
                    <span className="truncate">{t('players_page.nav_label')}</span>
                  </button>
                </div>
              </div>
            </div>
          );

          const summaryStrip = (
            <>
              <TreeGrowthBanner
                summary={computeTreeGrowthSummary(loadTacticsItems(), loadBranchMasteryMap())}
              />
              <section
                className="rounded-2xl bg-slate-900/80 border border-slate-800 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xl"
              aria-label={t('stats_page.title')}
            >
              <div className="grid grid-cols-3 gap-2 flex-1">
                <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-2.5 py-2 flex items-center gap-2 min-w-0">
                  <span className="text-base shrink-0">🔥</span>
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400 truncate flex items-center gap-1">
                      <span>{t('home.summary_streak')}</span>
                      {activityStats.activeToday && (
                        <span
                          className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <div className="text-sm font-extrabold text-amber-300 font-mono truncate">
                      {t('home.summary_streak_days', { days: activityStats.currentStreakDays })}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-2.5 py-2 flex items-center gap-2 min-w-0">
                  <span className="text-base shrink-0">📈</span>
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400 truncate">
                      {t('home.summary_weekly')}
                    </div>
                    <div className="text-sm font-extrabold text-sky-300 font-mono truncate">
                      {t('home.summary_weekly_count', { count: activityStats.weeklyTotalActions })}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-2.5 py-2 flex items-center gap-2 min-w-0">
                  <span className="text-base shrink-0">🧹</span>
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400 truncate">
                      {t('home.summary_maintenance')}
                    </div>
                    <div
                      className={`text-sm font-extrabold font-mono truncate ${
                        maintenanceSummary.pendingTasks.length > 0
                          ? 'text-emerald-300'
                          : 'text-slate-300'
                      }`}
                    >
                      {t('home.summary_maintenance_count', {
                        count: maintenanceSummary.pendingTasks.length,
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigate('/stats')}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-amber-500/50 text-xs font-bold text-amber-300 transition flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap"
              >
                <span>📊</span>
                <span>{t('home.open_stats_btn')}</span>
                <span>→</span>
              </button>
            </section>
            </>
          );

          const recentGamesCard = (
            <section className="rounded-2xl bg-slate-900/70 border border-slate-800 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <span>🕒</span>
                  <span>{t('home.recent_games_title')}</span>
                </h3>
                {recentGames.length > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate('/library')}
                    className="text-xs text-amber-400 hover:text-amber-300 transition shrink-0"
                  >
                    {t('library_page.open_page_btn')}
                  </button>
                )}
              </div>

              {visibleRecentGames.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  {t('home.no_recent_games')}
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {visibleRecentGames.map((game) => (
                    <div
                      key={game.id}
                      className="py-2.5 flex items-center justify-between gap-3 hover:bg-slate-800/40 px-2 rounded-lg transition"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-xs text-slate-200 truncate">
                            {game.title}
                          </span>
                          {game.tags && game.tags.length > 0 && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-amber-300 border border-slate-700 shrink-0">
                              {game.tags[0]}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 text-[11px] text-slate-400 font-mono truncate">
                          <span>
                            {t('library_page.plies_count', {
                              count: game.totalPlies,
                              defaultValue: `${game.totalPlies}手`,
                            })}
                          </span>
                          <span>•</span>
                          <span className="truncate">
                            {game.openingName || t('kifu.hirate', '平手')}
                          </span>
                          <span>•</span>
                          <span>
                            {getRelativeTime(openedAtById.get(game.id) ?? game.updatedAt)}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          navigate(`/studio?gameId=${encodeURIComponent(game.id)}`)
                        }
                        className="px-3 py-1 rounded bg-slate-800 hover:bg-amber-600 hover:text-slate-950 text-slate-300 text-xs font-semibold border border-slate-700 transition shrink-0"
                      >
                        {t('home.open_game')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );

          const treePreviewCard = (
            <section className="rounded-2xl bg-gradient-to-br from-slate-900/95 via-slate-900/90 to-emerald-950/30 border border-emerald-500/30 p-4 sm:p-5 shadow-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold shrink-0">
                    <span>🌳</span>
                    <span>{t('home.tree_preview.badge')}</span>
                  </span>
                  <h3 className="text-sm sm:text-base font-bold text-slate-100 truncate">
                    {t('home.tree_preview.title')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/tree')}
                  className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold text-xs shadow transition active:scale-95 inline-flex items-center gap-1.5 shrink-0"
                >
                  <span>🌳</span>
                  <span>{t('home.tree_preview.open_btn')}</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-2 py-1.5">
                  <div className="text-sm font-extrabold font-mono text-amber-300">
                    {allGames.length}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {t('home.tree_preview.stat_games')}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-2 py-1.5">
                  <div className="text-sm font-extrabold font-mono text-emerald-300">
                    {treePreview.branchCount}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {t('home.tree_preview.stat_branches')}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-2 py-1.5">
                  <div className="text-sm font-extrabold font-mono text-sky-300">
                    {treePreview.maxPly}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {t('home.tree_preview.stat_depth')}
                  </div>
                </div>
              </div>

              <div
                onClick={() => navigate('/tree')}
                className="rounded-xl bg-slate-950/80 border border-slate-800/90 p-2 cursor-pointer hover:border-emerald-500/40 transition overflow-hidden"
                title={t('home.tree_preview.open_btn')}
              >
                <svg
                  viewBox={treePreview.viewBox}
                  preserveAspectRatio="xMidYMid meet"
                  className="w-full h-40 sm:h-44 block"
                >
                  {treePreview.links.map((link, idx) => {
                    const sx = link.source.x ?? 0;
                    const sy = link.source.y ?? 0;
                    const tx = link.target.x ?? 0;
                    const ty = link.target.y ?? 0;
                    const midY = (sy + ty) / 2;
                    const d = `M ${sx} ${sy} C ${sx} ${midY}, ${tx} ${midY}, ${tx} ${ty}`;
                    const hasPro = link.target.proCount > 0;
                    const hasSelf = link.target.selfCount > 0;
                    const stroke =
                      hasPro && hasSelf
                        ? '#10b981'
                        : hasPro
                          ? '#38bdf8'
                          : hasSelf
                            ? '#f59e0b'
                            : '#475569';
                    return (
                      <path
                        key={`mini-link-${idx}`}
                        d={d}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={Math.max(
                          1.5,
                          Math.min(6, (link.target.gameCount / Math.max(1, allGames.length)) * 10)
                        )}
                        strokeLinecap="round"
                        opacity={0.85}
                      />
                    );
                  })}
                  {treePreview.nodes.map((node) => {
                    const nx = node.x ?? 0;
                    const ny = node.y ?? 0;
                    const isRoot = node.ply === 0;
                    const ratio = node.gameCount / Math.max(1, allGames.length);
                    const pct = Math.round(ratio * 100);
                    const hasPro = node.proCount > 0;
                    const hasSelf = node.selfCount > 0;
                    const fill = isRoot
                      ? '#d97706'
                      : hasPro && hasSelf
                        ? '#10b981'
                        : hasPro
                          ? '#38bdf8'
                          : hasSelf
                            ? '#f59e0b'
                            : '#64748b';
                    const r = isRoot ? 10.5 : Math.max(5.5, Math.min(13, 5 + ratio * 12));
                    const showLabel =
                      isRoot ||
                      (node.ply === 1 && ratio >= 0.1) ||
                      (node.ply === 2 && ratio >= 0.1);
                    return (
                      <g key={`mini-node-${node.id}`} transform={`translate(${nx}, ${ny})`}>
                        <circle r={r} fill={fill} stroke="#0f172a" strokeWidth={1.5} />
                        {showLabel && (
                          <text
                            y={isRoot ? 22 : -r - 6}
                            textAnchor="middle"
                            className="text-[13px] font-bold fill-slate-100 select-none"
                          >
                            {isRoot ? '◇ 平手' : `${node.japaneseMove} (${pct}%)`}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </section>
          );

          if (isCockpitTwoCol) {
            return (
              <>
                {onboardingCard}
                {resumeBanner}
                {launcherGrid}
                <div className="grid grid-cols-12 gap-4 items-start">
                  <div className="col-span-6">{recentGamesCard}</div>
                  <div className="col-span-6 space-y-4">
                    {treePreviewCard}
                    {summaryStrip}
                  </div>
                </div>
              </>
            );
          }

          if (isMobile) {
            return (
              <>
                {onboardingCard}
                {resumeBanner}
                {launcherGrid}
                {summaryStrip}
                {recentGamesCard}
              </>
            );
          }

          return (
            <>
              {onboardingCard}
              {resumeBanner}
              {launcherGrid}
              {summaryStrip}
              {recentGamesCard}
              {treePreviewCard}
            </>
          );
        })()}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-900 bg-slate-950 py-4 px-6 text-center text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-2 max-w-6xl w-full mx-auto">
        <div>{t('app.copyright')}</div>
        <div className="flex items-center gap-4 text-[11px]">
          <span>{t('app.powered_by')}</span>
        </div>
      </footer>

      {/* Shogi Rulebook Modal */}
      {isRulebookOpen && (
        <ShogiRulebookModal
          isOpen={isRulebookOpen}
          initialTopic="sanyata"
          onClose={() => setIsRulebookOpen(false)}
        />
      )}
    </div>
  );
};
export default HomePage;
