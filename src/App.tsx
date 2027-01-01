import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  getFolderSyncOptions,
  readBackupFromSyncDirectory,
  writeBackupToSyncDirectory,
} from './utils/folderSyncBackup';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { TabletNavRail } from './components/layout/TabletNavRail';
import { shouldShowTabletNavRail } from './config/navigation';
import { useDeviceLayout } from './hooks/useDeviceLayout';
import { HomePage } from './pages/HomePage';
import { AuthProvider } from './contexts/AuthContext';
import { OfflineStatusBanner } from './components/layout/OfflineStatusBanner';
import { KeyboardShortcutsModal } from './components/layout/KeyboardShortcutsModal';
import { OnboardingWizardModal } from './components/onboarding/OnboardingWizardModal';
import { SettingsProvider, useSettings } from './contexts/SettingsContext';
import { KifuShareImportModal } from './components/kifu/KifuShareImportModal';
import { recordPerfEntry, startPerfSpan } from './utils/perfMonitor';

const loadSingleScreenStudioPage = () =>
  import('./pages/SingleScreenStudioPage').then((m) => ({
    default: m.SingleScreenStudioPage,
  }));
const SingleScreenStudioPage = lazy(loadSingleScreenStudioPage);
const KifuLibraryPage = lazy(() =>
  import('./pages/KifuLibraryPage').then((m) => ({
    default: m.KifuLibraryPage,
  }))
);
const PlayersPage = lazy(() =>
  import('./pages/PlayersPage').then((m) => ({
    default: m.PlayersPage,
  }))
);
const DualStudioPage = lazy(() =>
  import('./pages/DualStudioPage').then((m) => ({
    default: m.DualStudioPage,
  }))
);
const RulebookPage = lazy(() =>
  import('./pages/RulebookPage').then((m) => ({
    default: m.RulebookPage,
  }))
);
const TacticsIndexPage = lazy(() =>
  import('./pages/TacticsIndexPage').then((m) => ({
    default: m.TacticsIndexPage,
  }))
);
const TacticsDetailPage = lazy(() =>
  import('./pages/TacticsDetailPage').then((m) => ({
    default: m.TacticsDetailPage,
  }))
);
const GuidePage = lazy(() =>
  import('./pages/GuidePage').then((m) => ({
    default: m.GuidePage,
  }))
);
const JosekiTreePage = lazy(() =>
  import('./pages/JosekiTreePage').then((m) => ({
    default: m.JosekiTreePage,
  }))
);
const StatsPage = lazy(() =>
  import('./pages/StatsPage').then((m) => ({
    default: m.StatsPage,
  }))
);
const loadSettingsModal = () =>
  import('./components/settings/SettingsModal').then((m) => ({
    default: m.SettingsModal,
  }));
const SettingsModal = lazy(loadSettingsModal);

const RouteFallback: React.FC = () => {
  useEffect(() => {
    const end = startPerfSpan('route', 'suspense_fallback', window.location.pathname);
    return () => {
      end();
    };
  }, []);
  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center">
      <div className="w-8 h-8 rounded-full border-2 border-amber-500/30 border-t-amber-400 animate-spin" />
    </div>
  );
};

const SettingsFallback: React.FC = () => (
  <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center">
    <div className="w-7 h-7 rounded-full border-2 border-amber-500/30 border-t-amber-400 animate-spin" />
  </div>
);

const LazySettingsHost: React.FC = () => {
  const { isSettingsOpen } = useSettings();
  useEffect(() => {
    const prefetch = () => {
      void loadSingleScreenStudioPage();
      void loadSettingsModal();
    };
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(prefetch, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetch, 1500);
    return () => window.clearTimeout(timer);
  }, []);
  if (!isSettingsOpen) return null;
  return (
    <Suspense fallback={<SettingsFallback />}>
      <SettingsModal />
    </Suspense>
  );
};

const AppShell: React.FC = () => {
  const location = useLocation();
  const isStudioActive = location.pathname === '/studio';
  const deviceLayout = useDeviceLayout();
  const hasTabletRail =
    deviceLayout.showTabletNavRail && shouldShowTabletNavRail(location.pathname);
  const [hasMountedStudio, setHasMountedStudio] = useState<boolean>(isStudioActive);

  useEffect(() => {
    recordPerfEntry('route', 'route_visit', performance.now(), 0, location.pathname);
  }, [location.pathname]);

  useEffect(() => {
    if (isStudioActive && !hasMountedStudio) {
      setHasMountedStudio(true);
    }
  }, [isStudioActive, hasMountedStudio]);

  const shouldRenderStudio = hasMountedStudio || isStudioActive;

  return (
    <>
      <OfflineStatusBanner />
      <KeyboardShortcutsModal />
      <OnboardingWizardModal />
      <LazySettingsHost />
      <KifuShareImportModal />
      {shouldRenderStudio && (
        <div className={isStudioActive ? undefined : 'hidden'}>
          <Suspense fallback={<RouteFallback />}>
            <SingleScreenStudioPage isRouteActive={isStudioActive} />
          </Suspense>
        </div>
      )}
      {!isStudioActive && (
        <div className={hasTabletRail ? 'pl-16' : undefined}>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/library" element={<KifuLibraryPage />} />
              <Route path="/players" element={<PlayersPage />} />
              <Route path="/rulebook" element={<RulebookPage />} />
              <Route path="/tactics" element={<TacticsIndexPage />} />
              <Route path="/tactics/:id" element={<TacticsDetailPage />} />
              <Route path="/guide" element={<GuidePage />} />
              <Route path="/guide/:topic" element={<GuidePage />} />
              <Route path="/tree" element={<JosekiTreePage />} />
              <Route path="/stats" element={<StatsPage />} />
              <Route path="/dual-studio" element={<DualStudioPage />} />
              <Route path="*" element={<HomePage />} />
            </Routes>
          </Suspense>
        </div>
      )}
      {!isStudioActive && <div className="h-14 md:hidden" aria-hidden="true" />}
      <TabletNavRail />
      <MobileBottomNav />
    </>
  );
};

const routerBasename =
  import.meta.env.BASE_URL && import.meta.env.BASE_URL !== './'
    ? import.meta.env.BASE_URL.replace(/\/$/, '')
    : undefined;

export const App: React.FC = () => {
  React.useEffect(() => {
    const opts = getFolderSyncOptions();
    if (opts.autoSyncOnStartup) {
      void readBackupFromSyncDirectory().catch(() => {});
    }

    const handleHideOrExit = () => {
      if (getFolderSyncOptions().autoBackupOnExit) {
        void writeBackupToSyncDirectory().catch(() => {});
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleHideOrExit();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handleHideOrExit);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handleHideOrExit);
    };
  }, []);

  return (
    <AuthProvider>
      <BrowserRouter basename={routerBasename}>
        <SettingsProvider>
          <AppShell />
        </SettingsProvider>
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
