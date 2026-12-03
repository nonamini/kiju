import { beforeEach, describe, expect, it } from 'vitest';
import { getSafeStorage } from './matchHistoryStorage';
import {
  APP_SETTINGS_STORAGE_KEY,
  DEFAULT_APP_SETTINGS,
  DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE,
  loadAppSettings,
  resolvePageQuickPinsForDevice,
  resolveStudioQuickPinsForDevice,
  saveAppSettings,
} from './appSettingsStorage';

describe('appSettingsStorage', () => {
  beforeEach(() => {
    getSafeStorage().removeItem(APP_SETTINGS_STORAGE_KEY);
  });

  it('returns defaults when nothing is stored', () => {
    const s = loadAppSettings();
    expect(s.language).toBe('ja');
    expect(s.defaultEngineId).toBe('fairy-stockfish');
    expect(s.defaultAnalysisDepth).toBe(12);
    expect(s.defaultCloudAnalysisLevel).toBe('standard');
    expect(s.libraryDefaultGameKindTab).toBe('all');
    expect(s.treeDefaultGameKindScope).toBe('pro');
  });

  it('round-trips settings including default views and cloud level', () => {
    saveAppSettings({
      language: 'en',
      defaultEngineId: 'tuyouraou11-mini',
      defaultAnalysisDepth: 15,
      defaultCloudAnalysisLevel: 'deep',
      libraryDefaultGameKindTab: 'self',
      treeDefaultGameKindScope: 'all',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const s = loadAppSettings();
    expect(s.language).toBe('en');
    expect(s.defaultEngineId).toBe('tuyouraou11-mini');
    expect(s.defaultAnalysisDepth).toBe(15);
    expect(s.defaultCloudAnalysisLevel).toBe('deep');
    expect(s.libraryDefaultGameKindTab).toBe('self');
    expect(s.treeDefaultGameKindScope).toBe('all');
    expect(s.updatedAt).not.toBe('2026-01-01T00:00:00.000Z'); // refreshed on save
  });

  it('falls back per-field for partial/invalid stored data', () => {
    getSafeStorage().setItem(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        language: 'fr',
        defaultAnalysisDepth: -3,
        defaultCloudAnalysisLevel: 'ultra',
        libraryDefaultGameKindTab: 'invalid',
        treeDefaultGameKindScope: 'unknown',
      })
    );
    const s = loadAppSettings();
    expect(s.language).toBe('ja'); // invalid -> default
    expect(s.defaultAnalysisDepth).toBe(12); // invalid -> default
    expect(s.defaultEngineId).toBe('fairy-stockfish'); // missing -> default
    expect(s.defaultCloudAnalysisLevel).toBe('standard');
    expect(s.libraryDefaultGameKindTab).toBe('all');
    expect(s.treeDefaultGameKindScope).toBe('pro');
  });

  it('falls back to defaults on corrupt JSON', () => {
    getSafeStorage().setItem(APP_SETTINGS_STORAGE_KEY, '{broken');
    expect(loadAppSettings()).toEqual(DEFAULT_APP_SETTINGS);
  });

  it('round-trips device-scoped studioQuickPinsByDevice (#136)', () => {
    saveAppSettings({
      ...DEFAULT_APP_SETTINGS,
      studioQuickPinsByDevice: {
        mobile: ['act:flip', 'act:import'],
        tablet: ['act:flip', 'act:split'],
        desktop: ['act:import', 'act:library', 'act:flip'],
      },
    });
    const loaded = loadAppSettings();
    expect(resolveStudioQuickPinsForDevice(loaded, 'mobile')).toEqual([
      'act:flip',
      'act:import',
    ]);
    expect(resolveStudioQuickPinsForDevice(loaded, 'tablet')).toEqual([
      'act:flip',
      'act:split',
    ]);
    expect(resolveStudioQuickPinsForDevice(loaded, 'desktop')).toEqual([
      'act:import',
      'act:library',
      'act:flip',
    ]);
  });

  it('migrates legacy studioQuickPins into desktop and tablet while preserving mobile default (#136)', () => {
    getSafeStorage().setItem(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        studioQuickPins: [
          'act:flip',
          'act:save_kifu',
          'act:split',
          'act:import',
          'act:library',
          'act:assist',
          'act:guide',
          'act:settings',
        ],
      })
    );
    const loaded = loadAppSettings();
    expect(resolveStudioQuickPinsForDevice(loaded, 'mobile')).toEqual(
      DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE.mobile
    );
    expect(resolveStudioQuickPinsForDevice(loaded, 'tablet')).toEqual([
      'act:flip',
      'act:save_kifu',
      'act:split',
      'act:import',
      'act:library',
      'act:assist',
      'act:guide',
    ]);
    expect(resolveStudioQuickPinsForDevice(loaded, 'desktop')).toEqual([
      'act:flip',
      'act:save_kifu',
      'act:split',
      'act:import',
      'act:library',
      'act:assist',
      'act:guide',
      'act:settings',
    ]);
  });

  it('round-trips pageQuickPinsByDevice and falls back to per-page defaults (#141)', () => {
    const homeDefaults = {
      mobile: ['act:guide', 'act:settings'],
      tablet: ['act:tactics', 'act:guide', 'act:settings'],
      desktop: ['act:tactics', 'act:rulebook', 'act:guide', 'act:settings'],
    };
    expect(
      resolvePageQuickPinsForDevice(loadAppSettings(), 'home', 'mobile', homeDefaults)
    ).toEqual(homeDefaults.mobile);

    saveAppSettings({
      ...DEFAULT_APP_SETTINGS,
      pageQuickPinsByDevice: {
        home: {
          mobile: ['act:lang'],
          tablet: ['act:tactics', 'act:lang'],
          desktop: ['act:rulebook', 'act:guide'],
        },
      },
    });
    const loaded = loadAppSettings();
    expect(resolvePageQuickPinsForDevice(loaded, 'home', 'mobile', homeDefaults)).toEqual([
      'act:lang',
    ]);
    expect(resolvePageQuickPinsForDevice(loaded, 'home', 'tablet', homeDefaults)).toEqual([
      'act:tactics',
      'act:lang',
    ]);
    expect(resolvePageQuickPinsForDevice(loaded, 'home', 'desktop', homeDefaults)).toEqual([
      'act:rulebook',
      'act:guide',
    ]);
    expect(resolvePageQuickPinsForDevice(loaded, 'library', 'mobile', homeDefaults)).toEqual(
      homeDefaults.mobile
    );
  });
});
