/**
 * Unified Keyboard Shortcuts & Onboarding constants (Issue #209).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

export const ONBOARDING_WIZARD_DONE_KEY = 'joseki_tree_onboarding_wizard_v1';

export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = (el.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

const GLOBAL_NAV_MAP: Record<string, string> = {
  '1': '/',
  '2': '/studio',
  '3': '/dual-studio',
  '4': '/library',
  '5': '/tree',
  '6': '/stats',
};

export function resolveGlobalNavigationRoute(
  key: string,
  altKey: boolean
): string | null {
  if (!altKey) return null;
  return GLOBAL_NAV_MAP[key] ?? null;
}
