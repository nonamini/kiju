import { describe, expect, it } from 'vitest';
import {
  PRIMARY_NAV_ITEMS,
  isNavItemActive,
  shouldShowMobileBottomNav,
  shouldShowTabletNavRail,
} from './navigation';

describe('navigation configuration (#86)', () => {
  it('defines exactly 5 primary navigation items without settings', () => {
    expect(PRIMARY_NAV_ITEMS).toHaveLength(5);
    const ids = PRIMARY_NAV_ITEMS.map((item) => item.id);
    expect(ids).toEqual(['home', 'studio', 'library', 'tactics', 'quick_import']);
    expect(ids).not.toContain('settings');
  });

  it('activates only the matching navigation item for each route', () => {
    const activeIdsFor = (pathname: string, search = '') =>
      PRIMARY_NAV_ITEMS.filter((item) =>
        isNavItemActive(item, pathname, search)
      ).map((item) => item.id);

    expect(activeIdsFor('/')).toEqual(['home']);
    expect(activeIdsFor('/studio')).toEqual(['studio']);
    expect(activeIdsFor('/studio', '?modal=import')).toEqual(['quick_import']);
    expect(activeIdsFor('/library')).toEqual(['library']);
    expect(activeIdsFor('/tactics')).toEqual(['tactics']);
    expect(activeIdsFor('/tactics/yagura')).toEqual(['tactics']);
  });

  it('hides global MobileBottomNav on Studio route and shows it elsewhere (#87)', () => {
    expect(shouldShowMobileBottomNav('/studio')).toBe(false);
    expect(shouldShowMobileBottomNav('/')).toBe(true);
    expect(shouldShowMobileBottomNav('/library')).toBe(true);
    expect(shouldShowMobileBottomNav('/tactics')).toBe(true);
    expect(shouldShowMobileBottomNav('/tactics/yagura')).toBe(true);
    expect(shouldShowMobileBottomNav('/players')).toBe(true);
    expect(shouldShowMobileBottomNav('/tree')).toBe(true);
  });

  it('hides TabletNavRail on Studio route and shows it elsewhere (#88)', () => {
    expect(shouldShowTabletNavRail('/studio')).toBe(false);
    expect(shouldShowTabletNavRail('/')).toBe(true);
    expect(shouldShowTabletNavRail('/library')).toBe(true);
    expect(shouldShowTabletNavRail('/tactics')).toBe(true);
    expect(shouldShowTabletNavRail('/players')).toBe(true);
  });
});
