/**
 * Centralized primary navigation configuration shared across mobile/tablet shells.
 * Keeps route matching and labels in a single source of truth (#86).
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

export type PrimaryNavItemId =
  | 'home'
  | 'studio'
  | 'library'
  | 'tactics'
  | 'quick_import';

export interface PrimaryNavItemConfig {
  id: PrimaryNavItemId;
  icon: string;
  labelKey: string;
  shortLabelKey: string;
  to: string;
  match: (pathname: string, search: string) => boolean;
}

function isQuickImportRoute(pathname: string, search: string): boolean {
  if (pathname !== '/studio') return false;
  return new URLSearchParams(search).get('modal') === 'import';
}

/**
 * Five-item primary navigation list.
 * Settings is intentionally excluded here and placed in page headers instead.
 */
export const PRIMARY_NAV_ITEMS: readonly PrimaryNavItemConfig[] = [
  {
    id: 'home',
    icon: '🏠',
    labelKey: 'mobile_nav.home',
    shortLabelKey: 'mobile_nav.home_short',
    to: '/',
    match: (pathname) => pathname === '/',
  },
  {
    id: 'studio',
    icon: '♟️',
    labelKey: 'mobile_nav.studio',
    shortLabelKey: 'mobile_nav.studio_short',
    to: '/studio',
    match: (pathname, search) =>
      pathname === '/studio' && !isQuickImportRoute(pathname, search),
  },
  {
    id: 'library',
    icon: '📚',
    labelKey: 'mobile_nav.library',
    shortLabelKey: 'mobile_nav.library_short',
    to: '/library',
    match: (pathname) => pathname === '/library',
  },
  {
    id: 'tactics',
    icon: '📖',
    labelKey: 'mobile_nav.tactics',
    shortLabelKey: 'mobile_nav.tactics_short',
    to: '/tactics',
    match: (pathname) =>
      pathname === '/tactics' || pathname.startsWith('/tactics/'),
  },
  {
    id: 'quick_import',
    icon: '📥',
    labelKey: 'mobile_nav.quick_import',
    shortLabelKey: 'mobile_nav.quick_import_short',
    to: '/studio?modal=import',
    match: (pathname, search) => isQuickImportRoute(pathname, search),
  },
];

/** Returns true when the given navigation item matches the current location. */
export function isNavItemActive(
  item: PrimaryNavItemConfig,
  pathname: string,
  search = ''
): boolean {
  return item.match(pathname, search);
}

/**
 * Returns true when the global MobileBottomNav should render.
 * Studio renders its own compact mobile view tabs and hides the global bottom bar (#87).
 */
export function shouldShowMobileBottomNav(pathname: string): boolean {
  return pathname !== '/studio';
}

/**
 * Returns true when the tablet landscape left nav rail should render.
 * Studio renders its own dedicated workspace header and hides the global rail (#88).
 */
export function shouldShowTabletNavRail(pathname: string): boolean {
  return pathname !== '/studio';
}
