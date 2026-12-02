import React from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  PRIMARY_NAV_ITEMS,
  isNavItemActive,
  shouldShowMobileBottomNav,
} from '../../config/navigation';

/**
 * Fixed 5-item bottom navigation bar with icons and short labels on mobile (`< 768px`).
 */
export const MobileBottomNav: React.FC = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();

  if (!shouldShowMobileBottomNav(location.pathname)) {
    return null;
  }

  return (
    <nav
      aria-label={t('mobile_nav.aria_label')}
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-slate-950/95 backdrop-blur border-t border-slate-800"
    >
      <div className="flex h-14 items-center justify-around px-1">
        {PRIMARY_NAV_ITEMS.map((item) => {
          const label = t(item.labelKey);
          const isActive = isNavItemActive(item, location.pathname, location.search);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.to)}
              aria-label={label}
              aria-current={isActive ? 'page' : undefined}
              title={label}
              className={`flex h-12 min-w-[3.25rem] flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 transition active:scale-95 ${
                isActive
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
              }`}
            >
              <span aria-hidden="true" className="text-lg leading-none">
                {item.icon}
              </span>
              <span className="text-[10px] leading-none whitespace-nowrap font-medium">
                {t(item.shortLabelKey)}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default MobileBottomNav;
