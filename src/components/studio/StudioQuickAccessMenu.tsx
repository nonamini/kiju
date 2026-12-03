/**
 * Unified Studio Quick-Access Toolbar & Menu Component (Issue #29).
 * Uses a single category -> actions model rendered as:
 * - Compact icon-only quick-access buttons + pinned category mini-dropdowns in the header
 * - 2-column mega-menu on desktop (sm and up) with per-category and per-action pin toggles
 * - Slide-up bottom sheet with accordions on mobile (< sm) with pin toggles
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

export const MAX_STUDIO_QUICK_PINS = 11;

const PinSvgIcon: React.FC<{ filled?: boolean; className?: string }> = ({
  filled = false,
  className = 'w-3.5 h-3.5',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill={filled ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth={filled ? 1.6 : 1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M16 3l5 5-4 4 1 5-4-4-6 6-1-1 6-6-4-4 5-4z" />
  </svg>
);

export interface StudioMenuAction {
  id: string;
  icon: string;
  label: string;
  tooltip?: string;
  disabled?: boolean;
  active?: boolean;
  keepOpenOnClick?: boolean;
  onClick: () => void;
}

export interface StudioMenuCategory {
  id: string;
  icon: string;
  label: string;
  actions: StudioMenuAction[];
}

export interface StudioQuickAccessMenuProps {
  categories: StudioMenuCategory[];
  pins: string[];
  maxPins?: number;
  menuTitle?: string;
  onTogglePin: (pinId: string) => void;
  onReorderPins?: (nextPins: string[]) => void;
  onResetPins?: () => void;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

export const StudioQuickAccessMenu: React.FC<StudioQuickAccessMenuProps> = ({
  categories,
  pins,
  maxPins = MAX_STUDIO_QUICK_PINS,
  menuTitle,
  onTogglePin,
  onReorderPins,
  onResetPins,
  isOpen,
  onOpenChange,
}) => {
  const { t } = useTranslation();
  const [activeDesktopCatId, setActiveDesktopCatId] = useState<string>(
    () => categories[0]?.id ?? ''
  );
  const [expandedMobileCatId, setExpandedMobileCatId] = useState<string>(
    () => categories[0]?.id ?? ''
  );
  const [openPinnedCatId, setOpenPinnedCatId] = useState<string | null>(null);
  const [isReorderingPins, setIsReorderingPins] = useState<boolean>(false);
  const [selectedReorderIdx, setSelectedReorderIdx] = useState<number | null>(null);
  const [draggedReorderIdx, setDraggedReorderIdx] = useState<number | null>(null);
  const [dragOverReorderIdx, setDragOverReorderIdx] = useState<number | null>(null);

  useEffect(() => {
    if (categories.length === 0) return;
    if (!categories.some((c) => c.id === activeDesktopCatId)) {
      setActiveDesktopCatId(categories[0]?.id ?? '');
    }
  }, [categories, activeDesktopCatId]);

  useEffect(() => {
    if (pins.length <= 1 && isReorderingPins) {
      setIsReorderingPins(false);
      setSelectedReorderIdx(null);
    }
  }, [pins.length, isReorderingPins]);

  useEffect(() => {
    if (!isReorderingPins) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsReorderingPins(false);
        setSelectedReorderIdx(null);
        setDraggedReorderIdx(null);
        setDragOverReorderIdx(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isReorderingPins]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const actionMap = useMemo(() => {
    const map = new Map<string, StudioMenuAction>();
    for (const cat of categories) {
      for (const act of cat.actions) {
        map.set(act.id, act);
      }
    }
    return map;
  }, [categories]);

  const pinSet = useMemo(() => new Set(pins), [pins]);
  const isAtPinLimit = pins.length >= maxPins;

  const activeDesktopCategory =
    categoryMap.get(activeDesktopCatId) ?? categories[0];

  const renderPinButton = (pinId: string) => {
    const isPinned = pinSet.has(pinId);
    const disabled = !isPinned && isAtPinLimit;
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          onTogglePin(pinId);
        }}
        title={
          isPinned
            ? t('studio_menu.unpin_tooltip')
            : disabled
              ? t('studio_menu.pin_limit_tooltip', { max: maxPins })
              : t('studio_menu.pin_tooltip')
        }
        aria-label={
          isPinned ? t('studio_menu.unpin_tooltip') : t('studio_menu.pin_tooltip')
        }
        className={`shrink-0 w-7 h-7 rounded-md flex items-center justify-center transition ${
          isPinned
            ? 'bg-amber-500/20 text-amber-300 border border-amber-400/70 shadow-sm hover:bg-amber-500/30'
            : 'text-slate-600 hover:text-slate-200 hover:bg-slate-800 border border-transparent disabled:opacity-25 disabled:cursor-not-allowed'
        }`}
      >
        <PinSvgIcon filled={isPinned} className="w-3.5 h-3.5" />
      </button>
    );
  };

  const reorderPin = (fromIndex: number, toIndex: number) => {
    if (!onReorderPins || fromIndex === toIndex) return;
    if (fromIndex < 0 || fromIndex >= pins.length) return;
    if (toIndex < 0 || toIndex >= pins.length) return;
    const next = [...pins];
    const [moved] = next.splice(fromIndex, 1);
    if (moved === undefined) return;
    next.splice(toIndex, 0, moved);
    onReorderPins(next);
  };

  const enterReorderMode = () => {
    if (!onReorderPins || pins.length <= 1) return;
    setOpenPinnedCatId(null);
    onOpenChange(false);
    setSelectedReorderIdx(null);
    setDraggedReorderIdx(null);
    setDragOverReorderIdx(null);
    setIsReorderingPins(true);
  };

  const exitReorderMode = () => {
    setIsReorderingPins(false);
    setSelectedReorderIdx(null);
    setDraggedReorderIdx(null);
    setDragOverReorderIdx(null);
  };

  const handleReorderPinClick = (pinIdx: number) => {
    if (selectedReorderIdx === null) {
      setSelectedReorderIdx(pinIdx);
      return;
    }
    if (selectedReorderIdx !== pinIdx) {
      reorderPin(selectedReorderIdx, pinIdx);
    }
    setSelectedReorderIdx(null);
  };

  const getReorderButtonProps = (pinIdx: number) => {
    const isSelected = selectedReorderIdx === pinIdx;
    const isDragOver = dragOverReorderIdx === pinIdx && draggedReorderIdx !== pinIdx;
    return {
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        setDraggedReorderIdx(pinIdx);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(pinIdx));
      },
      onDragOver: (e: React.DragEvent) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dragOverReorderIdx !== pinIdx) {
          setDragOverReorderIdx(pinIdx);
        }
      },
      onDragLeave: () => {
        if (dragOverReorderIdx === pinIdx) {
          setDragOverReorderIdx(null);
        }
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        if (draggedReorderIdx !== null && draggedReorderIdx !== pinIdx) {
          reorderPin(draggedReorderIdx, pinIdx);
        }
        setDraggedReorderIdx(null);
        setDragOverReorderIdx(null);
        setSelectedReorderIdx(null);
      },
      onDragEnd: () => {
        setDraggedReorderIdx(null);
        setDragOverReorderIdx(null);
      },
      reorderClassName: `border-dashed cursor-grab active:cursor-grabbing ${
        isSelected
          ? 'bg-amber-500/25 border-amber-400 text-amber-200 ring-2 ring-amber-400'
          : isDragOver
            ? 'bg-sky-500/20 border-sky-400 text-sky-200 ring-2 ring-sky-400'
            : 'bg-slate-800/90 border-amber-400/70 text-slate-100 hover:border-amber-300'
      }`,
    };
  };

  const renderReorderMenuButton = (compact = false) => {
    if (!onReorderPins || pins.length <= 1) return null;
    return (
      <button
        type="button"
        onClick={enterReorderMode}
        className={`px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition ${
          compact ? 'text-[11px]' : ''
        }`}
      >
        {t('studio_menu.reorder_pins_btn')}
      </button>
    );
  };

  return (
    <div className="flex items-center gap-1 sm:gap-1.5">
      {/* Compact Icon-Only Quick-Access Pins */}
      {pins.length > 0 && (
        <div className="flex items-center gap-1">
          {pins.map((pinId, pinIdx) => {
            const reorderProps = isReorderingPins ? getReorderButtonProps(pinIdx) : null;

            if (pinId.startsWith('act:')) {
              const actId = pinId.slice(4);
              const act = actionMap.get(actId);
              if (!act) return null;
              return (
                <button
                  key={pinId}
                  type="button"
                  disabled={!isReorderingPins && act.disabled}
                  draggable={reorderProps?.draggable}
                  onDragStart={reorderProps?.onDragStart}
                  onDragOver={reorderProps?.onDragOver}
                  onDragLeave={reorderProps?.onDragLeave}
                  onDrop={reorderProps?.onDrop}
                  onDragEnd={reorderProps?.onDragEnd}
                  onClick={() => {
                    if (isReorderingPins) {
                      handleReorderPinClick(pinIdx);
                      return;
                    }
                    setOpenPinnedCatId(null);
                    onOpenChange(false);
                    act.onClick();
                  }}
                  title={
                    isReorderingPins
                      ? t('studio_menu.reorder_pins_hint')
                      : act.tooltip || act.label
                  }
                  aria-label={act.label}
                  className={`inline-flex items-center justify-center w-8 h-8 text-sm rounded-lg border transition disabled:opacity-35 disabled:cursor-not-allowed ${
                    reorderProps
                      ? reorderProps.reorderClassName
                      : act.active
                        ? 'bg-amber-600/20 border-amber-500/60 text-amber-300'
                        : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200 hover:text-amber-300'
                  }`}
                >
                  <span>{act.icon}</span>
                </button>
              );
            }

            if (pinId.startsWith('cat:')) {
              const catId = pinId.slice(4);
              const cat = categoryMap.get(catId);
              if (!cat || cat.actions.length === 0) return null;
              const isCatOpen = !isReorderingPins && openPinnedCatId === cat.id;
              return (
                <div key={pinId} className="relative">
                  <button
                    type="button"
                    draggable={reorderProps?.draggable}
                    onDragStart={reorderProps?.onDragStart}
                    onDragOver={reorderProps?.onDragOver}
                    onDragLeave={reorderProps?.onDragLeave}
                    onDrop={reorderProps?.onDrop}
                    onDragEnd={reorderProps?.onDragEnd}
                    onClick={() => {
                      if (isReorderingPins) {
                        handleReorderPinClick(pinIdx);
                        return;
                      }
                      onOpenChange(false);
                      setOpenPinnedCatId((prev) => (prev === cat.id ? null : cat.id));
                    }}
                    title={
                      isReorderingPins ? t('studio_menu.reorder_pins_hint') : cat.label
                    }
                    aria-label={cat.label}
                    aria-expanded={isCatOpen}
                    className={`inline-flex items-center justify-center gap-0.5 px-2 h-8 text-sm rounded-lg border transition ${
                      reorderProps
                        ? reorderProps.reorderClassName
                        : isCatOpen
                          ? 'bg-amber-600/20 border-amber-500/60 text-amber-300'
                          : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200 hover:text-amber-300'
                    }`}
                  >
                    <span>{cat.icon}</span>
                    <span className="text-[9px] text-slate-400">▾</span>
                  </button>
                  {isCatOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setOpenPinnedCatId(null)}
                      />
                      <div className="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-xl border border-slate-700 bg-slate-900 shadow-2xl p-1.5 text-xs space-y-0.5">
                        <div className="px-2.5 py-1 text-[10px] font-bold text-slate-400 border-b border-slate-800 mb-1 flex items-center gap-1.5">
                          <span>{cat.icon}</span>
                          <span>{cat.label}</span>
                        </div>
                        {cat.actions.map((act) => (
                          <button
                            key={act.id}
                            type="button"
                            disabled={act.disabled}
                            onClick={() => {
                              if (!act.keepOpenOnClick) {
                                setOpenPinnedCatId(null);
                              }
                              act.onClick();
                            }}
                            title={act.tooltip || act.label}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed font-semibold flex items-center gap-2 transition ${
                              act.active ? 'text-amber-300' : 'text-slate-100 hover:text-amber-300'
                            }`}
                          >
                            <span>{act.icon}</span>
                            <span className="truncate">{act.label}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              );
            }

            return null;
          })}
          <div className="hidden sm:block h-4 w-px bg-slate-800 mx-0.5" />
        </div>
      )}

      {/* Unified Menu Trigger or Reorder Done Button */}
      <div className="relative">
        {isReorderingPins ? (
          <button
            type="button"
            onClick={exitReorderMode}
            title={t('studio_menu.reorder_pins_hint')}
            className="px-2 sm:px-2.5 py-1.5 h-8 text-xs rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400 text-amber-200 font-semibold transition flex items-center gap-1 whitespace-nowrap"
          >
            <span>✓</span>
            <span>{t('studio_menu.reorder_done_btn')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setOpenPinnedCatId(null);
              onOpenChange(!isOpen);
            }}
            className="px-2 sm:px-2.5 py-1.5 h-8 text-xs rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold transition flex items-center gap-1 whitespace-nowrap"
            aria-expanded={isOpen}
          >
            <span>☰</span>
            <span className="hidden sm:inline">{t('position_editor.menu_btn')}</span>
          </button>
        )}

        {isOpen && !isReorderingPins && (
          <>
            <div
              className="hidden sm:block fixed inset-0 z-40"
              onClick={() => onOpenChange(false)}
            />

            {/* Desktop (sm+): 2-Column Mega-Menu */}
            <div className="hidden sm:flex flex-col absolute right-0 top-full mt-1.5 z-50 w-[460px] max-w-[92vw] rounded-xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden text-xs">
              <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800 bg-slate-950/90">
                <span className="font-bold text-slate-200">
                  {menuTitle ?? t('studio_menu.title')}
                </span>
                <div className="flex items-center gap-2 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1 text-amber-300/90 font-semibold">
                    <PinSvgIcon filled className="w-3 h-3" />
                    <span>
                      {pins.length}/{maxPins}
                    </span>
                  </span>
                  {renderReorderMenuButton()}
                  {onResetPins && (
                    <button
                      type="button"
                      onClick={onResetPins}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
                    >
                      {t('studio_menu.reset_pins')}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex min-h-[252px]">
                {/* Left Column: Parent Category Tabs */}
                <div className="w-48 shrink-0 bg-slate-950 py-2 pl-2 pr-0 space-y-1">
                  {categories.map((cat) => {
                    const isSelected = activeDesktopCategory?.id === cat.id;
                    return (
                      <div
                        key={cat.id}
                        onMouseEnter={() => setActiveDesktopCatId(cat.id)}
                        className={`flex items-center gap-1 rounded-l-lg pl-2 pr-1.5 py-1.5 transition cursor-pointer ${
                          isSelected
                            ? 'bg-slate-900 border-l-2 border-l-amber-400 border-y border-slate-800/80 text-amber-200'
                            : 'border-l-2 border-l-transparent border-y border-transparent text-slate-400 hover:bg-slate-900/50 hover:text-slate-100'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveDesktopCatId(cat.id)}
                          className="flex-1 text-left font-semibold flex items-center gap-2 min-w-0"
                        >
                          <span>{cat.icon}</span>
                          <span className="truncate">{cat.label}</span>
                        </button>
                        {renderPinButton(`cat:${cat.id}`)}
                        <span
                          className={`text-base font-black leading-none pl-1 ${
                            isSelected ? 'text-amber-300' : 'text-slate-400'
                          }`}
                          aria-hidden="true"
                        >
                          ›
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Right Column: Actions of Selected Category */}
                <div className="flex-1 p-2.5 space-y-1 bg-slate-900">
                  {activeDesktopCategory && (
                    <>
                      <div className="border-b border-slate-800 pb-1.5 mb-2 px-1.5 text-[11px] text-amber-200/90 font-bold flex items-center gap-1.5">
                        <span>{activeDesktopCategory.icon}</span>
                        <span>{activeDesktopCategory.label}</span>
                      </div>
                      {activeDesktopCategory.actions.map((act) => (
                        <div
                          key={act.id}
                          className="flex items-center gap-1 rounded-lg border border-transparent hover:border-slate-700/80 hover:bg-slate-800/90 px-1.5 py-0.5 transition"
                        >
                          <button
                            type="button"
                            disabled={act.disabled}
                            onClick={() => {
                              if (!act.keepOpenOnClick) {
                                onOpenChange(false);
                              }
                              act.onClick();
                            }}
                            title={act.tooltip || act.label}
                            className={`flex-1 text-left px-1.5 py-1.5 rounded-md font-semibold flex items-center gap-2 min-w-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                              act.active
                                ? 'text-amber-300'
                                : 'text-slate-100 hover:text-amber-200'
                            }`}
                          >
                            <span>{act.icon}</span>
                            <span className="truncate">{act.label}</span>
                          </button>
                          {renderPinButton(`act:${act.id}`)}
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Mobile (< sm): Slide-up Bottom Sheet with Accordions portaled outside backdrop-blur headers */}
            {typeof document !== 'undefined'
              ? createPortal(
                  <>
                    <div
                      className="sm:hidden fixed inset-0 z-40 bg-slate-950/50"
                      onClick={() => onOpenChange(false)}
                    />
                    <div className="sm:hidden fixed inset-x-0 bottom-0 z-50 max-h-[80vh] rounded-t-2xl border-t border-slate-700 bg-slate-900 shadow-2xl flex flex-col text-xs">
              <div className="flex flex-col items-center pt-2 pb-2 px-4 border-b border-slate-800 shrink-0">
                <div className="w-10 h-1 rounded-full bg-slate-700 mb-2" />
                <div className="w-full flex items-center justify-between">
                  <span className="font-bold text-sm text-slate-100">
                    {menuTitle ?? t('studio_menu.title')}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] text-amber-300/90 font-semibold">
                      <PinSvgIcon filled className="w-3 h-3" />
                      <span>
                        {pins.length}/{maxPins}
                      </span>
                    </span>
                    {renderReorderMenuButton(true)}
                    {onResetPins && (
                      <button
                        type="button"
                        onClick={onResetPins}
                        className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 text-[11px]"
                      >
                        {t('studio_menu.reset_pins')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenChange(false)}
                      className="p-1 rounded-lg bg-slate-800 text-slate-300"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              </div>

              <div className="overflow-y-auto p-3 space-y-2 pb-6">
                {categories.map((cat) => {
                  const isExpanded = expandedMobileCatId === cat.id;
                  return (
                    <div
                      key={cat.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/50 overflow-hidden"
                    >
                      <div className="flex items-center gap-1 px-3 py-2 bg-slate-900/80">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMobileCatId((prev) => (prev === cat.id ? '' : cat.id))
                          }
                          className="flex-1 text-left font-bold text-slate-200 flex items-center justify-between"
                        >
                          <span className="flex items-center gap-2">
                            <span>{cat.icon}</span>
                            <span>{cat.label}</span>
                          </span>
                          <span
                            className={`text-sm font-bold pr-2 ${
                              isExpanded ? 'text-amber-300' : 'text-slate-300'
                            }`}
                          >
                            {isExpanded ? '▾' : '▸'}
                          </span>
                        </button>
                        {renderPinButton(`cat:${cat.id}`)}
                      </div>

                      {isExpanded && (
                        <div className="p-1.5 space-y-1 border-t border-slate-800/80">
                          {cat.actions.map((act) => (
                            <div
                              key={act.id}
                              className="flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-slate-800/70"
                            >
                              <button
                                type="button"
                                disabled={act.disabled}
                                onClick={() => {
                                  if (!act.keepOpenOnClick) {
                                    onOpenChange(false);
                                  }
                                  act.onClick();
                                }}
                                className={`flex-1 text-left py-1.5 font-semibold flex items-center gap-2.5 disabled:opacity-40 ${
                                  act.active ? 'text-amber-300' : 'text-slate-100'
                                }`}
                              >
                                <span>{act.icon}</span>
                                <span>{act.label}</span>
                              </button>
                              {renderPinButton(`act:${act.id}`)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
                    </div>
                  </>,
                  document.body
                )
              : null}
          </>
        )}
      </div>
    </div>
  );
};
