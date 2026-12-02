/**
 * Device category and viewport orientation detection hook (#88).
 * Distinguishes smartphone / Split View narrow (`mobile`), iPad / tablet (`tablet`),
 * and desktop (`desktop`) using viewport dimensions + touch capability.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 * Follows Rule 2: strict TypeScript, zero `any`.
 */

import { useEffect, useState } from 'react';

export type DeviceCategory = 'mobile' | 'tablet' | 'desktop';
export type ViewportOrientation = 'portrait' | 'landscape';

export interface DeviceLayoutInput {
  width: number;
  height: number;
  isCoarsePointer?: boolean;
  maxTouchPoints?: number;
}

export interface DeviceLayoutInfo {
  device: DeviceCategory;
  orientation: ViewportOrientation;
  isTouchCapable: boolean;
  showTabletNavRail: boolean;
  width: number;
  height: number;
}

const MOBILE_MAX_WIDTH = 768;
const DESKTOP_MIN_WIDTH = 1024;
const TABLET_LANDSCAPE_MAX_WIDTH = 1366;

/**
 * Pure classifier deriving device category, orientation, and tablet nav rail visibility.
 */
export function classifyDeviceLayout(
  input: DeviceLayoutInput
): DeviceLayoutInfo {
  const { width, height, isCoarsePointer = false, maxTouchPoints = 0 } = input;
  const orientation: ViewportOrientation =
    width >= height ? 'landscape' : 'portrait';
  const isTouchCapable = Boolean(isCoarsePointer) || maxTouchPoints > 0;

  let device: DeviceCategory;
  if (width < MOBILE_MAX_WIDTH) {
    // Also catches narrow iPad Split View windows (< 768px)
    device = 'mobile';
  } else if (width < DESKTOP_MIN_WIDTH) {
    device = 'tablet';
  } else if (width <= TABLET_LANDSCAPE_MAX_WIDTH && isTouchCapable) {
    // Covers iPad (1024x768, 1180x820) and iPad Pro 12.9" (1366x1024) in landscape
    device = 'tablet';
  } else {
    device = 'desktop';
  }

  return {
    device,
    orientation,
    isTouchCapable,
    showTabletNavRail: device === 'tablet' && orientation === 'landscape',
    width,
    height,
  };
}

/**
 * Reads the current browser viewport layout in an SSR-safe manner.
 */
export function readCurrentDeviceLayout(): DeviceLayoutInfo {
  if (typeof window === 'undefined') {
    return classifyDeviceLayout({
      width: 1280,
      height: 800,
      isCoarsePointer: false,
      maxTouchPoints: 0,
    });
  }

  const isCoarsePointer =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
  const maxTouchPoints =
    typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0;

  return classifyDeviceLayout({
    width: window.innerWidth,
    height: window.innerHeight,
    isCoarsePointer,
    maxTouchPoints,
  });
}

function isSameDeviceLayout(a: DeviceLayoutInfo, b: DeviceLayoutInfo): boolean {
  return (
    a.device === b.device &&
    a.orientation === b.orientation &&
    a.isTouchCapable === b.isTouchCapable &&
    a.showTabletNavRail === b.showTabletNavRail &&
    a.width === b.width &&
    a.height === b.height
  );
}

/**
 * Reactive hook returning current device category, orientation, and tablet rail state.
 */
export function useDeviceLayout(): DeviceLayoutInfo {
  const [layout, setLayout] = useState<DeviceLayoutInfo>(() =>
    readCurrentDeviceLayout()
  );

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const syncLayout = () => {
      const next = readCurrentDeviceLayout();
      setLayout((prev) => (isSameDeviceLayout(prev, next) ? prev : next));
    };

    syncLayout();
    window.addEventListener('resize', syncLayout);
    window.addEventListener('orientationchange', syncLayout);

    return () => {
      window.removeEventListener('resize', syncLayout);
      window.removeEventListener('orientationchange', syncLayout);
    };
  }, []);

  return layout;
}
