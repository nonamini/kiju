/**
 * Captures the browser's `beforeinstallprompt` event so Android Chrome and
 * desktop browsers can trigger native PWA installation from inside the app,
 * and detects iOS/iPadOS Safari so manual Share -> Add to Home Screen guidance can be shown.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict without any (Rule 2).
 */

import { useCallback, useEffect, useState } from 'react';
import { isTauriDesktopRuntime } from '../utils/pwaServiceWorker';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches
  ) {
    return true;
  }
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true;
}

function detectIosOrIpadOs(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ reports Macintosh in userAgent alongside multi-touch support
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

export function usePwaInstallPrompt(): {
  canInstall: boolean;
  isInstalled: boolean;
  isIosManualInstall: boolean;
  promptInstall: () => Promise<boolean>;
} {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() =>
    isStandaloneMode()
  );
  const [isIosDevice] = useState<boolean>(() => detectIosOrIpadOs());

  useEffect(() => {
    if (typeof window === 'undefined' || isTauriDesktopRuntime()) {
      return;
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      if (choice.outcome === 'accepted') {
        setIsInstalled(true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [deferredPrompt]);

  const isTauri = isTauriDesktopRuntime();
  const canInstall = !isTauri && !isInstalled && deferredPrompt !== null;
  const isIosManualInstall = !isTauri && isIosDevice && !isInstalled && !canInstall;

  return {
    canInstall,
    isInstalled,
    isIosManualInstall,
    promptInstall,
  };
}
