import { describe, expect, it } from 'vitest';
import {
  isEditableEventTarget,
  resolveGlobalNavigationRoute,
} from './keyboardShortcuts';

describe('keyboardShortcuts', () => {
  it('detects editable targets', () => {
    expect(isEditableEventTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableEventTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isEditableEventTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isEditableEventTarget({ tagName: 'DIV' } as unknown as EventTarget)).toBe(false);
    expect(isEditableEventTarget(null)).toBe(false);
  });

  it('resolves Alt+1..6 global navigation routes', () => {
    expect(resolveGlobalNavigationRoute('1', true)).toBe('/');
    expect(resolveGlobalNavigationRoute('2', true)).toBe('/studio');
    expect(resolveGlobalNavigationRoute('3', true)).toBe('/dual-studio');
    expect(resolveGlobalNavigationRoute('4', true)).toBe('/library');
    expect(resolveGlobalNavigationRoute('5', true)).toBe('/tree');
    expect(resolveGlobalNavigationRoute('6', true)).toBe('/stats');
    expect(resolveGlobalNavigationRoute('2', false)).toBeNull();
    expect(resolveGlobalNavigationRoute('9', true)).toBeNull();
  });
});
