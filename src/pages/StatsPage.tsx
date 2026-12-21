/**
 * Dedicated Stats & Analytics Sub-Page (/stats, Issue #89).
 * Houses the full MotivationDashboardSection (streaks, weekly series, win-rate
 * trend, opening/opponent breakdowns, coverage) and Daily Maintenance Tasks
 * separated from the cleaner HomePage portal.
 * Follows Rule 1: strictly English code, comments, identifiers; UI text via t().
 * Follows Rule 2: strict TypeScript, zero any.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PageHeaderShell } from '../components/layout/PageHeaderShell';
import { MotivationDashboardSection } from '../components/dashboard/MotivationDashboardSection';
import { AiCoachReportSection } from '../components/dashboard/AiCoachReportSection';
import { SelfDiagnosisReportSection } from '../components/dashboard/SelfDiagnosisReportSection';
import { buildSelfDiagnosisReport } from '../utils/selfDiagnosisReport';
import { ProStyleMatchSection } from '../components/dashboard/ProStyleMatchSection';
import { buildProStyleDiagnosis } from '../utils/proStyleMatcher';
import {
  StudioMenuCategory,
  StudioQuickAccessMenu,
} from '../components/studio/StudioQuickAccessMenu';
import { useSettings } from '../contexts/SettingsContext';
import { usePageQuickPins } from '../hooks/usePageQuickPins';
import { useSmartBack } from '../hooks/useSmartBack';
import { RevengeSimulatorCard } from '../components/stats/RevengeSimulatorCard';
import type { StudioQuickPinsByDevice } from '../utils/appSettingsStorage';
import { aggregateMotivationActivity } from '../utils/activityAggregator';
import {
  buildMaintenanceSummary,
  pickRandomMaintenanceTasks,
} from '../utils/maintenanceTasks';
import {
  initKifuRecordStorage,
  loadKifuRecords,
} from '../utils/kifuRecordStorage';

import { loadMatchRecords } from '../utils/matchHistoryStorage';
import { loadSrsCards } from '../utils/srsStorage';
import { loadPlayerProfiles } from '../utils/playerStorage';
import { loadTacticsItems } from '../utils/tacticsStorage';
import {
  aggregateResearchDivergences,
  collectResearchMoveSources,
} from '../utils/researchDivergenceDetector';
import type { KifuRecord } from '../types/kifuRecord';
import type { MatchRecord } from '../types/match';
import type { ShogiPlayerProfile } from '../types/player';
import type { SRSReviewCard } from '../types/srs';

const STATS_DEFAULT_QUICK_PINS: StudioQuickPinsByDevice = {
  mobile: ['act:studio', 'act:library', 'act:guide', 'act:settings'],
  tablet: ['act:studio', 'act:library', 'act:tree', 'act:players', 'act:guide', 'act:settings'],
  desktop: ['act:studio', 'act:library', 'act:tree', 'act:players', 'act:guide', 'act:settings'],
};

export const StatsPage: React.FC = () => {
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
  } = usePageQuickPins('stats', STATS_DEFAULT_QUICK_PINS);

  const [kifuRecords, setKifuRecords] = useState<KifuRecord[]>(() => loadKifuRecords());
  const hydratedAttemptedRef = useRef<Set<string>>(new Set());
  const [hydratedSelfMap, setHydratedSelfMap] = useState<Record<string, KifuRecord>>({});
  const [authUid, setAuthUid] = useState<string | undefined>(undefined);
  const [matchRecords, setMatchRecords] = useState<MatchRecord[]>(() => loadMatchRecords());
  const [srsCards, setSrsCards] = useState<SRSReviewCard[]>(() => loadSrsCards());
  const [playerProfiles, setPlayerProfiles] = useState<ShogiPlayerProfile[]>(() =>
    loadPlayerProfiles()
  );
  const [maintenanceSeed, setMaintenanceSeed] = useState(0);
  const tacticsItems = useMemo(() => loadTacticsItems(), []);
  const proStyleDiagnosis = useMemo(
    () => buildProStyleDiagnosis(kifuRecords, playerProfiles),
    [kifuRecords, playerProfiles]
  );
  const divergencePoints = useMemo(
    () =>
      aggregateResearchDivergences(
        kifuRecords,
        collectResearchMoveSources(tacticsItems, kifuRecords)
      ),
    [kifuRecords, tacticsItems]
  );

  useEffect(() => {
    const refreshFromLocal = () => {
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

  const dailyTasks = useMemo(
    () => pickRandomMaintenanceTasks(maintenanceSummary.pendingTasks, 3),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [maintenanceSummary.pendingTasks, maintenanceSeed]
  );

  const statsMenuCategories: StudioMenuCategory[] = [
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
          id: 'tree',
          icon: '🌳',
          label: t('studio.header.view_tree'),
          onClick: () => navigate('/tree'),
        },
        {
          id: 'tactics',
          icon: '📁',
          label: t('studio.header.tactics_library'),
          onClick: () => navigate('/tactics'),
        },
        {
          id: 'players',
          icon: '🏯',
          label: t('players_page.nav_label'),
          onClick: () => navigate('/players'),
        },
        {
          id: 'guide',
          icon: '❓',
          label: t('guide.title'),
          onClick: () => navigate('/guide'),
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

  const maintenanceMeters = [
    {
      key: 'player_links',
      icon: '🏯',
      label: t('stats_page.maintenance_player_links'),
      progress: maintenanceSummary.playerLinks,
    },
    {
      key: 'kifu_tags',
      icon: '🏷️',
      label: t('stats_page.maintenance_kifu_tags'),
      progress: maintenanceSummary.kifuTags,
    },
    {
      key: 'kifu_review',
      icon: '👀',
      label: t('stats_page.maintenance_kifu_review'),
      progress: maintenanceSummary.kifuReview,
    },
  ];

  useEffect(() => {
    let unsub: (() => void) | undefined;
    let cancelled = false;
    void Promise.all([
      import('../services/firebase'),
      import('firebase/auth'),
    ])
      .then(([{ auth }, { onAuthStateChanged }]) => {
        if (cancelled || !auth) return;
        setAuthUid(auth.currentUser?.uid);
        unsub = onAuthStateChanged(auth, (u) => {
          setAuthUid(u?.uid);
        });
      })
      .catch(() => {
        // Ignore auth subscription errors in non-browser/test environments.
      });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  useEffect(() => {
    const missing = kifuRecords
      .filter(
        (r) =>
          !r.deletedAt &&
          r.gameKind === 'self' &&
          (r.analysisStatus === 'completed' ||
            (r.analyzedPliesCount ?? 0) >= 2 ||
            Boolean(r.evaluationSummary)) &&
          (!r.evaluations || Object.keys(r.evaluations).length < 2) &&
          !hydratedAttemptedRef.current.has(r.id)
      )
      .slice(0, 20);
    if (missing.length === 0) return;

    if (authUid) {
      missing.forEach((r) => hydratedAttemptedRef.current.add(r.id));
    }

    let cancelled = false;
    void import('../services/firestoreKifuSync').then(({ ensureKifuRecordPayload }) =>
      Promise.all(
        missing.map((r) => ensureKifuRecordPayload(authUid, r.id))
      ).then((results) => {
        if (cancelled) return;
        const updates: Record<string, KifuRecord> = {};
        for (const rec of results) {
          if (rec?.evaluations && Object.keys(rec.evaluations).length >= 2) {
            hydratedAttemptedRef.current.add(rec.id);
            updates[rec.id] = rec;
          }
        }
        if (Object.keys(updates).length > 0) {
          setHydratedSelfMap((prev) => ({ ...prev, ...updates }));
        }
      })
    );
    return () => {
      cancelled = true;
    };
  }, [kifuRecords, authUid]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans pb-16 md:pb-8">
      <PageHeaderShell
        onBack={goBack}
        icon="📊"
        title={t('stats_page.title')}
        titleClassName="text-base sm:text-lg font-bold text-slate-100"
        subtitle={t('stats_page.subtitle')}
        maxWidthClassName="max-w-6xl"
        className="z-20 px-4 sm:px-6 py-3"
        actions={
          <StudioQuickAccessMenu
            categories={statsMenuCategories}
            pins={quickPins}
            maxPins={maxQuickPins}
            menuTitle={t('page_menu.title')}
            onTogglePin={handleToggleQuickPin}
            onReorderPins={handleReorderQuickPins}
            onResetPins={handleResetQuickPins}
            isOpen={isHeaderMenuOpen}
            onOpenChange={setIsHeaderMenuOpen}
          />
        }
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        <MotivationDashboardSection stats={activityStats} />
        <AiCoachReportSection
          kifuRecords={kifuRecords}
          matchRecords={matchRecords}
          srsCards={srsCards}
        />

        <SelfDiagnosisReportSection
          report={buildSelfDiagnosisReport(
            kifuRecords.map((r) => hydratedSelfMap[r.id] ?? r)
          )}
        />
        <ProStyleMatchSection summary={proStyleDiagnosis} />

        {divergencePoints.length > 0 && (
          <section className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-3">
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-indigo-300 flex items-center gap-2">
                <span>🧭</span>
                <span>{t('divergence.stats_title')}</span>
              </h3>
              <p className="text-[11px] text-slate-400">
                {t('divergence.stats_subtitle')}
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {divergencePoints.map((pt) => (
                <div
                  key={pt.key}
                  className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 text-[10px] font-bold">
                        {t('divergence.stats_count', { count: pt.count })}
                      </span>
                      <span className="text-xs font-bold text-slate-200 truncate">
                        {t('divergence.ply_badge', { ply: pt.ply })}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300 truncate">
                      {t('divergence.played_vs_expected', {
                        played: pt.playedMoveJapanese,
                        expected: pt.expectedMovesJapanese.slice(0, 2).join(', '),
                      })}
                    </div>
                    {pt.matchedSourceTitles.length > 0 && (
                      <div className="text-[10px] text-slate-500 truncate">
                        {t('divergence.source_label', {
                          titles: pt.matchedSourceTitles.slice(0, 2).join(', '),
                        })}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      navigate('/studio', {
                        state: {
                          loadGameId: pt.sampleRecordId,
                          initialPly: Math.max(0, pt.ply - 1),
                        },
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-200 border border-indigo-500/40 text-[11px] font-bold transition shrink-0 whitespace-nowrap"
                  >
                    {t('divergence.stats_open_btn')}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Data Maintenance Tasks */}
        <section className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-amber-300 flex items-center gap-2">
                <span>🧹</span>
                <span>{t('stats_page.maintenance_title')}</span>
              </h3>
              <p className="text-[11px] text-slate-400">
                {t('stats_page.maintenance_desc')}
              </p>
            </div>
            {maintenanceSummary.pendingTasks.length > 0 && (
              <button
                type="button"
                onClick={() => setMaintenanceSeed((s) => s + 1)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition"
              >
                🎲 {t('stats_page.maintenance_shuffle')}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono">
            {maintenanceMeters.map((stat) => {
              const pct =
                stat.progress.total > 0
                  ? Math.round((stat.progress.done / stat.progress.total) * 100)
                  : 100;

              return (
                <div
                  key={stat.key}
                  className="p-2 rounded-lg bg-slate-950/70 border border-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between text-slate-300">
                    <span>
                      {stat.icon} {stat.label}
                    </span>
                    <span>
                      {stat.progress.done}/{stat.progress.total} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {maintenanceSummary.pendingTasks.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {dailyTasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => navigate(task.route)}
                  className="text-left p-3 rounded-xl bg-slate-950/70 hover:bg-slate-800/80 border border-slate-800 hover:border-amber-500/50 transition space-y-1"
                >
                  <div className="text-xs font-bold text-slate-100 truncate">
                    {task.kind === 'player_link'
                      ? '🏯 '
                      : task.kind === 'kifu_tag'
                        ? '🏷️ '
                        : '👀 '}
                    {task.title}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">{task.subtitle}</div>
                </button>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-950/50 px-4 py-3 text-xs text-slate-400">
              {t('stats_page.maintenance_empty')}
            </div>
          )}
        </section>
        <RevengeSimulatorCard
          records={kifuRecords.map((r) => hydratedSelfMap[r.id] ?? r)}
        />
      </main>
    </div>
  );
};
