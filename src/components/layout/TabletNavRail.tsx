/**
 * Left vertical navigation rail for tablet landscape viewports (e.g., iPad in landscape) (#88).
 * Reuses the centralized 5-item navigation config and places Settings at the bottom.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  PRIMARY_NAV_ITEMS,
  isNavItemActive,
  shouldShowTabletNavRail,
} from '../../config/navigation';
import { useSettings } from '../../contexts/SettingsContext';
import { useDeviceLayout } from '../../hooks/useDeviceLayout';

/** Fixed 64px left vertical navigation rail shown on tablet landscape non-studio pages. */
export const TabletNavRail: React.FC = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { openSettings } = useSettings();
  const { showTabletNavRail } = useDeviceLayout();

  if (!showTabletNavRail || !shouldShowTabletNavRail(location.pathname)) {
    return null;
  }

  return (
    <nav
      aria-label={t('mobile_nav.aria_label')}
      className="fixed inset-y-0 left-0 z-40 w-16 bg-slate-950/95 backdrop-blur border-r border-slate-800 flex flex-col items-center justify-between py-3 px-1.5"
    >
      <div className="flex flex-col items-center gap-2 w-full">
        {/* Brand home shortcut */}
        <button
          type="button"
          onClick={() => navigate('/')}
          title={t('app.title')}
          aria-label={t('app.title')}
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-600 hover:bg-amber-500 text-base font-bold text-slate-950 shadow transition active:scale-95 mb-1"
        >
          {t('app.logo_char')}
        </button>

        {/* Primary 5 navigation items */}
        <div className="flex flex-col items-center gap-1.5 w-full">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const label = t(item.labelKey);
            const isActive = isNavItemActive(
              item,
              location.pathname,
              location.search
            );
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.to)}
                aria-label={label}
                aria-current={isActive ? 'page' : undefined}
                title={label}
                className={`flex w-full py-2 flex-col items-center justify-center gap-0.5 rounded-xl px-1 transition active:scale-95 ${
                  isActive
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white border border-transparent'
                }`}
              >
                <span aria-hidden="true" className="text-lg leading-none">
                  {item.icon}
                </span>
                <span className="text-[10px] leading-tight whitespace-nowrap font-medium">
                  {t(item.shortLabelKey)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom settings trigger */}
      <button
        type="button"
        onClick={openSettings}
        aria-label={t('settings.title')}
        title={t('settings.title')}
        className="flex w-full py-2 flex-col items-center justify-center gap-0.5 rounded-xl text-slate-300 hover:bg-slate-800/70 hover:text-white border border-slate-800/80 transition active:scale-95"
      >
        <span aria-hidden="true" className="text-lg leading-none">
          ⚙️
        </span>
      </button>
    </nav>
  );
};

export default TabletNavRail;
