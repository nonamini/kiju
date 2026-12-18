/**
 * Global Keyboard Shortcuts Modal & Alt+1..6 Navigation Listener (Issue #209).
 * Press '?' anywhere (outside inputs) to toggle the cheat-sheet.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  isEditableEventTarget,
  resolveGlobalNavigationRoute,
} from '../../utils/keyboardShortcuts';

export const KeyboardShortcutsModal: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableEventTarget(e.target)) return;

      const navRoute = resolveGlobalNavigationRoute(e.key, e.altKey);
      if (navRoute) {
        e.preventDefault();
        setIsOpen(false);
        navigate(navRoute);
        return;
      }

      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      } else if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, navigate]);

  if (!isOpen) return null;

  const boardShortcuts = [
    { keys: '←', label: t('keyboard_shortcuts.prev_move') },
    { keys: '→', label: t('keyboard_shortcuts.next_move') },
    { keys: 'Home', label: t('keyboard_shortcuts.first_move') },
    { keys: 'End', label: t('keyboard_shortcuts.last_move') },
    { keys: '?', label: t('keyboard_shortcuts.open_help') },
  ];

  const navShortcuts = [
    { keys: 'Alt + 1', label: t('keyboard_shortcuts.nav_home') },
    { keys: 'Alt + 2', label: t('keyboard_shortcuts.nav_studio') },
    { keys: 'Alt + 3', label: t('keyboard_shortcuts.nav_dual') },
    { keys: 'Alt + 4', label: t('keyboard_shortcuts.nav_library') },
    { keys: 'Alt + 5', label: t('keyboard_shortcuts.nav_tree') },
    { keys: 'Alt + 6', label: t('keyboard_shortcuts.nav_stats') },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('keyboard_shortcuts.title')}
      onClick={() => setIsOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-amber-300 flex items-center gap-2">
              <span>⌨️</span>
              <span>{t('keyboard_shortcuts.title')}</span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('keyboard_shortcuts.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-300">
              {t('keyboard_shortcuts.group_board')}
            </h3>
            <div className="space-y-1.5">
              {boardShortcuts.map((item) => (
                <div
                  key={item.keys}
                  className="flex items-center justify-between text-xs bg-slate-950/60 border border-slate-800 rounded-lg px-2.5 py-1.5"
                >
                  <span className="text-slate-300">{item.label}</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[10px] text-amber-200">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-300">
              {t('keyboard_shortcuts.group_nav')}
            </h3>
            <div className="space-y-1.5">
              {navShortcuts.map((item) => (
                <div
                  key={item.keys}
                  className="flex items-center justify-between text-xs bg-slate-950/60 border border-slate-800 rounded-lg px-2.5 py-1.5"
                >
                  <span className="text-slate-300">{item.label}</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[10px] text-sky-200">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
