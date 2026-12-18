/**
 * Offline Status Banner (Issue #208).
 * Displays a compact status bar when the browser is offline, reassuring the user
 * that local study, tactics, and Wasm AI remain available.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export const OfflineStatusBanner: React.FC = () => {
  const { t } = useTranslation();
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="bg-amber-950/90 border-b border-amber-500/40 text-amber-200 px-3 py-1.5 text-[11px] sm:text-xs font-medium text-center flex items-center justify-center gap-2 z-50"
    >
      <span>📡</span>
      <span>{t('offline_banner.message')}</span>
    </div>
  );
};
