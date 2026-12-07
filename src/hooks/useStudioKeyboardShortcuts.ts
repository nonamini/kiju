/**
 * Standard Keyboard Shortcuts for SingleScreenStudioPage (Issue #100).
 * Supports ArrowLeft/Right (move navigation), Home/End (start/end),
 * ArrowUp/Down (branch switching), Space (toggle study AI analysis), and Escape (menu/zen/selection).
 * Guards against firing while typing in inputs or during active matches / position editing.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { useEffect } from 'react';

export type StudioShortcutAction =
  | 'prev_move'
  | 'next_move'
  | 'first_move'
  | 'last_move'
  | 'prev_branch'
  | 'next_branch'
  | 'toggle_study_eval'
  | 'escape';

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export interface ResolveStudioShortcutInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isEditableTarget: boolean;
  isMatchActive: boolean;
  isPositionEditMode: boolean;
  isStudyMode: boolean;
}

export function resolveStudioShortcutAction(
  input: ResolveStudioShortcutInput
): StudioShortcutAction | null {
  if (input.isEditableTarget || input.ctrlKey || input.metaKey || input.altKey) {
    return null;
  }

  if (input.key === 'Escape') {
    return 'escape';
  }

  if (input.isMatchActive || input.isPositionEditMode) {
    return null;
  }

  switch (input.key) {
    case 'ArrowLeft':
      return 'prev_move';
    case 'ArrowRight':
      return 'next_move';
    case 'Home':
      return 'first_move';
    case 'End':
      return 'last_move';
    case 'ArrowUp':
      return 'prev_branch';
    case 'ArrowDown':
      return 'next_branch';
    case ' ':
      return input.isStudyMode ? 'toggle_study_eval' : null;
    default:
      return null;
  }
}

export interface UseStudioKeyboardShortcutsParams {
  isMatchActive: boolean;
  isPositionEditMode: boolean;
  isStudyMode: boolean;
  onPrevMove: () => void;
  onNextMove: () => void;
  onFirstMove: () => void;
  onLastMove: () => void;
  onPrevBranch: () => void;
  onNextBranch: () => void;
  onToggleStudyEval: () => void;
  onEscape: () => void;
}

export function useStudioKeyboardShortcuts(params: UseStudioKeyboardShortcutsParams): void {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const action = resolveStudioShortcutAction({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        isEditableTarget: isEditableKeyboardTarget(e.target),
        isMatchActive: params.isMatchActive,
        isPositionEditMode: params.isPositionEditMode,
        isStudyMode: params.isStudyMode,
      });
      if (!action) return;

      e.preventDefault();
      switch (action) {
        case 'prev_move':
          params.onPrevMove();
          break;
        case 'next_move':
          params.onNextMove();
          break;
        case 'first_move':
          params.onFirstMove();
          break;
        case 'last_move':
          params.onLastMove();
          break;
        case 'prev_branch':
          params.onPrevBranch();
          break;
        case 'next_branch':
          params.onNextBranch();
          break;
        case 'toggle_study_eval':
          params.onToggleStudyEval();
          break;
        case 'escape':
          params.onEscape();
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [params]);
}
