/**
 * Shared sticky page header shell (Issue #91).
 * Unifies navigation (back button + optional home shortcut), title/badge/subtitle,
 * and a flexible right-side actions slot across application pages.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export interface PageHeaderShellProps {
  /** Back button handler. When omitted, no default back button is rendered. */
  onBack?: () => void;
  /** Optional custom label for the back button (defaults to common.back). */
  backLabel?: string;
  /** Whether to render the home icon link next to the back button. Defaults to true when onBack is set. */
  showHomeLink?: boolean;
  /** Optional extra classes on the home icon link (e.g. responsive hiding on mobile). */
  homeLinkClassName?: string;
  /** Optional extra element rendered right after the back/home controls. */
  backExtra?: React.ReactNode;
  /** Optional custom element rendered before the title block (e.g. Home logo badge). */
  leading?: React.ReactNode;
  /** Optional icon rendered inline inside the title heading. */
  icon?: React.ReactNode;
  /** Main heading content. */
  title?: React.ReactNode;
  /** Optional Tailwind classes overriding the h1 appearance. */
  titleClassName?: string;
  /** Optional inline badge/counter rendered alongside the title. */
  titleBadge?: React.ReactNode;
  /** Optional secondary description line beneath the title. */
  subtitle?: React.ReactNode;
  /** When true, keep the subtitle visible even on xs screens (default hides below sm). */
  alwaysShowSubtitle?: boolean;
  /** Right-side action controls (links, buttons, quick-access menu, settings, etc.). */
  actions?: React.ReactNode;
  /** Optional max-width container class (e.g. "max-w-6xl", "max-w-[1440px]"). */
  maxWidthClassName?: string;
  /** Optional extra classes merged into the outer <header> element. */
  className?: string;
  /** Optional extra classes merged into the inner flex row container. */
  innerClassName?: string;
}

export const PageHeaderShell: React.FC<PageHeaderShellProps> = ({
  onBack,
  backLabel,
  showHomeLink,
  homeLinkClassName = '',
  backExtra,
  leading,
  icon,
  title,
  titleClassName = 'text-sm sm:text-base font-bold text-slate-100',
  titleBadge,
  subtitle,
  alwaysShowSubtitle = false,
  actions,
  maxWidthClassName,
  className = '',
  innerClassName = '',
}) => {
  const { t } = useTranslation();
  const shouldShowHome = showHomeLink ?? Boolean(onBack);
  const resolvedBackLabel = backLabel ?? t('common.back');

  const containerClasses = [
    maxWidthClassName ? `${maxWidthClassName} mx-auto w-full` : 'w-full',
    'flex flex-wrap items-center justify-between gap-2 sm:gap-3',
    innerClassName,
  ]
    .filter(Boolean)
    .join(' ');

  const headerClasses = [
    'sticky top-0 z-30 border-b border-slate-800 bg-slate-900/95 backdrop-blur px-3 sm:px-6 py-2.5 sm:py-3',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <header className={headerClasses}>
      <div className={containerClasses}>
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {leading}
          {(onBack || shouldShowHome || backExtra) && (
            <div className="flex items-center gap-1.5 shrink-0">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white text-xs font-medium transition flex items-center gap-1 whitespace-nowrap"
                  title={resolvedBackLabel}
                >
                  <span>←</span>
                  <span>{resolvedBackLabel}</span>
                </button>
              )}
              {shouldShowHome && (
                <Link
                  to="/"
                  title={t('common.home')}
                  aria-label={t('common.home')}
                  className={`px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white text-xs transition ${homeLinkClassName}`}
                >
                  🏠
                </Link>
              )}
              {backExtra}
            </div>
          )}

          {(title || titleBadge || subtitle) && (
            <div className="min-w-0">
              {(title || titleBadge) && (
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                  {title && (
                    <h1 className={`${titleClassName} flex items-center gap-1.5 min-w-0`}>
                      {icon && <span className="shrink-0">{icon}</span>}
                      <span className="truncate">{title}</span>
                    </h1>
                  )}
                  {titleBadge}
                </div>
              )}
              {subtitle && (
                <p
                  className={`text-[11px] sm:text-xs text-slate-400 truncate ${
                    alwaysShowSubtitle ? 'block' : 'hidden sm:block'
                  }`}
                >
                  {subtitle}
                </p>
              )}
            </div>
          )}
        </div>

        {actions && (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 shrink-0">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
};
