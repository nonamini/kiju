/**
 * Device-scoped quick-access pin state hook for non-Studio pages (Issue #141).
 * Persists per-page, per-device pin lists inside AppSettings.pageQuickPinsByDevice.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { useCallback } from 'react';
import { useSettings } from '../contexts/SettingsContext';
import { useDeviceLayout } from '../hooks/useDeviceLayout';
import {
  MAX_STUDIO_QUICK_PINS_BY_DEVICE,
  resolvePageQuickPinsForDevice,
  StudioQuickPinsByDevice,
} from '../utils/appSettingsStorage';

export interface PageQuickPinsControls {
  pins: string[];
  maxPins: number;
  togglePin: (pinId: string) => void;
  reorderPins: (nextPins: string[]) => void;
  resetPins: () => void;
}

export function usePageQuickPins(
  pageKey: string,
  defaults: StudioQuickPinsByDevice
): PageQuickPinsControls {
  const { settings, updateSettings } = useSettings();
  const { device } = useDeviceLayout();
  const maxPins = MAX_STUDIO_QUICK_PINS_BY_DEVICE[device];
  const pins = resolvePageQuickPinsForDevice(settings, pageKey, device, defaults);

  const saveDevicePins = useCallback(
    (nextPins: string[]) => {
      const prevAll = settings.pageQuickPinsByDevice ?? {};
      const prevPage: StudioQuickPinsByDevice = prevAll[pageKey] ?? {
        mobile: resolvePageQuickPinsForDevice(settings, pageKey, 'mobile', defaults),
        tablet: resolvePageQuickPinsForDevice(settings, pageKey, 'tablet', defaults),
        desktop: resolvePageQuickPinsForDevice(settings, pageKey, 'desktop', defaults),
      };
      updateSettings({
        pageQuickPinsByDevice: {
          ...prevAll,
          [pageKey]: {
            ...prevPage,
            [device]: nextPins,
          },
        },
      });
    },
    [settings, pageKey, device, defaults, updateSettings]
  );

  const togglePin = useCallback(
    (pinId: string) => {
      const exists = pins.includes(pinId);
      const nextPins = exists
        ? pins.filter((p) => p !== pinId)
        : pins.length < maxPins
          ? [...pins, pinId]
          : pins;
      saveDevicePins(nextPins);
    },
    [pins, maxPins, saveDevicePins]
  );

  const reorderPins = useCallback(
    (nextPins: string[]) => {
      saveDevicePins(nextPins);
    },
    [saveDevicePins]
  );

  const resetPins = useCallback(() => {
    saveDevicePins([...defaults[device]]);
  }, [defaults, device, saveDevicePins]);

  return {
    pins,
    maxPins,
    togglePin,
    reorderPins,
    resetPins,
  };
}
