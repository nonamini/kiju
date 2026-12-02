import { describe, expect, it } from 'vitest';
import { PRIMARY_NAV_ITEMS, isNavItemActive } from './navigation';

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
});
