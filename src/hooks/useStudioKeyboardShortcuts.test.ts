import { describe, expect, it } from 'vitest';
import {
  isEditableKeyboardTarget,
  resolveStudioShortcutAction,
} from './useStudioKeyboardShortcuts';

describe('useStudioKeyboardShortcuts (#100)', () => {
  const baseInput = {
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isEditableTarget: false,
    isMatchActive: false,
    isPositionEditMode: false,
    isStudyMode: true,
  };

  it('maps navigation, branch, space, and escape keys', () => {
    expect(resolveStudioShortcutAction({ ...baseInput, key: 'ArrowLeft' })).toBe('prev_move');
    expect(resolveStudioShortcutAction({ ...baseInput, key: 'ArrowRight' })).toBe('next_move');
    expect(resolveStudioShortcutAction({ ...baseInput, key: 'Home' })).toBe('first_move');
    expect(resolveStudioShortcutAction({ ...baseInput, key: 'End' })).toBe('last_move');
    expect(resolveStudioShortcutAction({ ...baseInput, key: 'ArrowUp' })).toBe('prev_branch');
    expect(resolveStudioShortcutAction({ ...baseInput, key: 'ArrowDown' })).toBe('next_branch');
    expect(resolveStudioShortcutAction({ ...baseInput, key: ' ' })).toBe('toggle_study_eval');
    expect(resolveStudioShortcutAction({ ...baseInput, key: 'Escape' })).toBe('escape');
  });

  it('suppresses shortcuts when typing in editable targets or with modifiers', () => {
    expect(
      resolveStudioShortcutAction({ ...baseInput, key: 'ArrowLeft', isEditableTarget: true })
    ).toBeNull();
    expect(
      resolveStudioShortcutAction({ ...baseInput, key: ' ', ctrlKey: true })
    ).toBeNull();
    expect(
      resolveStudioShortcutAction({ ...baseInput, key: 'ArrowRight', metaKey: true })
    ).toBeNull();
    expect(
      resolveStudioShortcutAction({ ...baseInput, key: 'ArrowUp', altKey: true })
    ).toBeNull();

    expect(isEditableKeyboardTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyboardTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyboardTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyboardTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyboardTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
  });

  it('suppresses navigation and space during active matches or position edit mode, while keeping Escape', () => {
    expect(
      resolveStudioShortcutAction({ ...baseInput, key: 'ArrowLeft', isMatchActive: true })
    ).toBeNull();
    expect(
      resolveStudioShortcutAction({ ...baseInput, key: ' ', isPositionEditMode: true })
    ).toBeNull();
    expect(
      resolveStudioShortcutAction({ ...baseInput, key: 'Escape', isMatchActive: true })
    ).toBe('escape');
    expect(
      resolveStudioShortcutAction({ ...baseInput, key: ' ', isStudyMode: false })
    ).toBeNull();
  });
});
