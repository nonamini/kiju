/**
 * Persistent application settings storage (Issue #45).
 * Single source of truth for environment-level defaults that should
 * survive reloads: language, default engine, default analysis depth.
 * Uses the shared getSafeStorage() helper (localStorage + memory fallback).
 * Follows Rule 1: strictly English code, comments, identifiers.
 * Follows Rule 2: strict TypeScript, zero any.
 */

import { getSafeStorage } from './matchHistoryStorage';
import { scheduleAutoBackupToSyncDirectory } from './folderSyncBackup';
import { EngineId } from '../engine/engineConfig';
import { DeviceCategory } from '../hooks/useDeviceLayout';

export const APP_SETTINGS_STORAGE_KEY = 'joseki_tree_app_settings';

export type StudioQuickPinsByDevice = Record<DeviceCategory, string[]>;

export const MAX_STUDIO_QUICK_PINS_BY_DEVICE: Record<DeviceCategory, number> = {
  mobile: 5,
  tablet: 7,
  desktop: 11,
};

export const DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE: StudioQuickPinsByDevice = {
  mobile: ['act:flip', 'act:assist', 'act:guide', 'act:settings'],
  tablet: [
    'act:import',
    'act:library',
    'act:flip',
    'act:split',
    'act:assist',
    'act:guide',
    'act:settings',
  ],
  desktop: [
    'act:import',
    'act:library',
    'act:flip',
    'act:split',
    'act:assist',
    'act:guide',
    'act:settings',
  ],
};

export type LibrarySortFieldSetting =
  | 'updatedAt'
  | 'matchDate'
  | 'title'
  | 'totalPlies'
  | 'source';

export type LibrarySortDirectionSetting = 'asc' | 'desc';

export type LibraryGameKindTabSetting =
  | 'all'
  | 'pro'
  | 'ladies'
  | 'amateur'
  | 'self'
  | 'ai'
  | 'joseki'
  | 'other';

export type TreeGameKindScopeSetting = 'all' | 'pro' | 'self';

export type CloudAnalysisLevelSetting = 'light' | 'standard' | 'deep';

export type MobileTrainingDefaultModeSetting =
  | 'menu'
  | 'AI_MATCH'
  | 'QUIZ'
  | 'TSUMEGO'
  | 'SHOGI_TRACE';

export type BlindfoldLevel = 0 | 1 | 2 | 3;

export interface AppSettings {
  language: 'ja' | 'en';
  defaultEngineId: EngineId;
  defaultAnalysisDepth: number;
  defaultCloudAnalysisLevel?: CloudAnalysisLevelSetting;
  libraryDefaultSortField?: LibrarySortFieldSetting;
  libraryDefaultSortDirection?: LibrarySortDirectionSetting;
  libraryDefaultGameKindTab?: LibraryGameKindTabSetting;
  treeDefaultGameKindScope?: TreeGameKindScopeSetting;
  mobileTrainingDefaultMode?: MobileTrainingDefaultModeSetting;
  boardTheme?: 'kaya' | 'wood' | 'dark' | 'slate' | 'custom';
  pieceStyle?: 'single' | 'kanji' | 'custom';
  showCoordinates?: boolean;
  showEvalBar?: boolean;
  soundEnabled?: boolean;
  studioLayoutDensity?: 'comfortable' | 'compact';
  defaultStudioViewTier?: 1 | 2 | 3;
  defaultShowStudyFutureMoves?: boolean;
  defaultShowStudyEval?: boolean;
  defaultShowStudyBestMove?: boolean;
  defaultShowStudyCandidates?: boolean;
  externalPlayerLink1BaseUrl?: string;
  externalPlayerLink1Label?: string;
  externalPlayerLink2BaseUrl?: string;
  externalPlayerLink2Label?: string;
  externalKifuDbUrl?: string;
  externalKifuDbLabel?: string;
  studioQuickPins?: string[];
  studioQuickPinsByDevice?: StudioQuickPinsByDevice;
  blindfoldLevel?: BlindfoldLevel;
  pageQuickPinsByDevice?: Record<string, StudioQuickPinsByDevice>;
  matchAutoSaveMode?: MatchAutoSaveMode;
  matchAutoSaveMinPlies?: number;
  updatedAt: string; // ISO 8601
}

export type MatchAutoSaveMode = 'always' | 'manual';

export function shouldAutoSaveFinishedMatch(
  totalPlies: number,
  mode: MatchAutoSaveMode,
  minPlies: number
): boolean {
  if (mode === 'manual') return false;
  return totalPlies >= Math.max(0, minPlies);
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  language: 'ja',
  defaultEngineId: 'fairy-stockfish',
  defaultAnalysisDepth: 12,
  defaultCloudAnalysisLevel: 'standard',
  libraryDefaultSortField: 'updatedAt',
  libraryDefaultSortDirection: 'desc',
  libraryDefaultGameKindTab: 'all',
  treeDefaultGameKindScope: 'pro',
  mobileTrainingDefaultMode: 'menu',
  boardTheme: 'kaya',
  pieceStyle: 'single',
  showCoordinates: true,
  showEvalBar: true,
  soundEnabled: true,
  studioLayoutDensity: 'comfortable',
  defaultStudioViewTier: 3,
  defaultShowStudyFutureMoves: true,
  defaultShowStudyEval: true,
  defaultShowStudyBestMove: true,
  defaultShowStudyCandidates: true,
  externalPlayerLink1BaseUrl: '',
  externalPlayerLink1Label: '',
  externalPlayerLink2BaseUrl: '',
  externalPlayerLink2Label: '',
  externalKifuDbUrl: '',
  externalKifuDbLabel: '',
  studioQuickPins: [...DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE.desktop],
  studioQuickPinsByDevice: {
    mobile: [...DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE.mobile],
    tablet: [...DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE.tablet],
    desktop: [...DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE.desktop],
  },
  pageQuickPinsByDevice: {},
  matchAutoSaveMode: 'always',
  matchAutoSaveMinPlies: 4,
  updatedAt: new Date(0).toISOString(),
};

const VALID_LANGUAGES = new Set(['ja', 'en']);
const VALID_SORT_FIELDS = new Set(['updatedAt', 'matchDate', 'title', 'totalPlies', 'source']);
const VALID_SORT_DIRS = new Set(['asc', 'desc']);
const VALID_CLOUD_LEVELS = new Set(['light', 'standard', 'deep']);
const VALID_GAME_KIND_TABS = new Set([
  'all',
  'pro',
  'ladies',
  'amateur',
  'self',
  'ai',
  'joseki',
  'other',
]);
const VALID_TREE_SCOPES = new Set(['all', 'pro', 'self']);
const VALID_MOBILE_TRAINING_MODES = new Set(['menu', 'AI_MATCH', 'QUIZ', 'TSUMEGO', 'SHOGI_TRACE']);
const VALID_BOARD_THEMES = new Set(['kaya', 'wood', 'dark', 'slate', 'custom']);
const VALID_PIECE_STYLES = new Set(['single', 'kanji', 'custom']);
const VALID_LAYOUT_DENSITIES = new Set(['comfortable', 'compact']);

function sanitizePinArray(
  raw: unknown,
  max: number,
  fallback: readonly string[]
): string[] {
  if (!Array.isArray(raw)) {
    return [...fallback].slice(0, max);
  }
  return raw
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .slice(0, max);
}

/**
 * Resolves the active quick-access pin list for the given device category.
 */
export function resolveStudioQuickPinsForDevice(
  settings: AppSettings,
  device: DeviceCategory
): string[] {
  const max = MAX_STUDIO_QUICK_PINS_BY_DEVICE[device];
  const byDevice = settings.studioQuickPinsByDevice?.[device];
  if (Array.isArray(byDevice)) {
    return byDevice.slice(0, max);
  }
  if (device !== 'mobile' && Array.isArray(settings.studioQuickPins)) {
    return settings.studioQuickPins.slice(0, max);
  }
  return [...DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE[device]].slice(0, max);
}

/**
 * Resolves the active quick-access pin list for the given page key and device category.
 */
export function resolvePageQuickPinsForDevice(
  settings: AppSettings,
  pageKey: string,
  device: DeviceCategory,
  defaults: StudioQuickPinsByDevice
): string[] {
  const max = MAX_STUDIO_QUICK_PINS_BY_DEVICE[device];
  const byDevice = settings.pageQuickPinsByDevice?.[pageKey]?.[device];
  if (Array.isArray(byDevice)) {
    return byDevice.slice(0, max);
  }
  return [...defaults[device]].slice(0, max);
}

function sanitizePageQuickPinsByDevice(
  raw: unknown
): Record<string, StudioQuickPinsByDevice> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const result: Record<string, StudioQuickPinsByDevice> = {};
  for (const [pageKey, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!pageKey.trim() || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const deviceRecord = entry as Partial<Record<DeviceCategory, unknown>>;
    result[pageKey] = {
      mobile: sanitizePinArray(deviceRecord.mobile, MAX_STUDIO_QUICK_PINS_BY_DEVICE.mobile, []),
      tablet: sanitizePinArray(deviceRecord.tablet, MAX_STUDIO_QUICK_PINS_BY_DEVICE.tablet, []),
      desktop: sanitizePinArray(deviceRecord.desktop, MAX_STUDIO_QUICK_PINS_BY_DEVICE.desktop, []),
    };
  }
  return result;
}

/**
 * Loads persisted settings, merging over defaults field-by-field so that
 * newly added fields get their defaults even for older stored payloads.
 * Corrupt or missing data falls back to DEFAULT_APP_SETTINGS.
 */
export function loadAppSettings(): AppSettings {
  try {
    const storage = getSafeStorage();
    const raw = storage.getItem(APP_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    if (typeof parsed !== 'object' || parsed === null) {
      return { ...DEFAULT_APP_SETTINGS };
    }
    const resolvedLegacyPins = sanitizePinArray(
      parsed.studioQuickPins,
      MAX_STUDIO_QUICK_PINS_BY_DEVICE.desktop,
      DEFAULT_APP_SETTINGS.studioQuickPins ?? []
    );
    const hasLegacyPins = Array.isArray(parsed.studioQuickPins);
    const rawByDevice = parsed.studioQuickPinsByDevice;
    const resolvedByDevice: StudioQuickPinsByDevice =
      rawByDevice && typeof rawByDevice === 'object'
        ? {
            mobile: sanitizePinArray(
              rawByDevice.mobile,
              MAX_STUDIO_QUICK_PINS_BY_DEVICE.mobile,
              DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE.mobile
            ),
            tablet: sanitizePinArray(
              rawByDevice.tablet,
              MAX_STUDIO_QUICK_PINS_BY_DEVICE.tablet,
              hasLegacyPins
                ? resolvedLegacyPins
                : DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE.tablet
            ),
            desktop: sanitizePinArray(
              rawByDevice.desktop,
              MAX_STUDIO_QUICK_PINS_BY_DEVICE.desktop,
              hasLegacyPins
                ? resolvedLegacyPins
                : DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE.desktop
            ),
          }
        : {
            mobile: [...DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE.mobile],
            tablet: hasLegacyPins
              ? resolvedLegacyPins.slice(0, MAX_STUDIO_QUICK_PINS_BY_DEVICE.tablet)
              : [...DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE.tablet],
            desktop: hasLegacyPins
              ? [...resolvedLegacyPins]
              : [...DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE.desktop],
          };
    return {
      language:
        typeof parsed.language === 'string' && VALID_LANGUAGES.has(parsed.language)
          ? (parsed.language as AppSettings['language'])
          : DEFAULT_APP_SETTINGS.language,
      defaultEngineId:
        typeof parsed.defaultEngineId === 'string' &&
        parsed.defaultEngineId.trim().length > 0
          ? parsed.defaultEngineId.trim()
          : DEFAULT_APP_SETTINGS.defaultEngineId,
      defaultAnalysisDepth:
        typeof parsed.defaultAnalysisDepth === 'number' &&
        parsed.defaultAnalysisDepth > 0
          ? parsed.defaultAnalysisDepth
          : DEFAULT_APP_SETTINGS.defaultAnalysisDepth,
      defaultCloudAnalysisLevel:
        typeof parsed.defaultCloudAnalysisLevel === 'string' &&
        VALID_CLOUD_LEVELS.has(parsed.defaultCloudAnalysisLevel)
          ? (parsed.defaultCloudAnalysisLevel as CloudAnalysisLevelSetting)
          : DEFAULT_APP_SETTINGS.defaultCloudAnalysisLevel,
      libraryDefaultSortField:
        typeof parsed.libraryDefaultSortField === 'string' &&
        VALID_SORT_FIELDS.has(parsed.libraryDefaultSortField)
          ? (parsed.libraryDefaultSortField as LibrarySortFieldSetting)
          : DEFAULT_APP_SETTINGS.libraryDefaultSortField,
      libraryDefaultSortDirection:
        typeof parsed.libraryDefaultSortDirection === 'string' &&
        VALID_SORT_DIRS.has(parsed.libraryDefaultSortDirection)
          ? (parsed.libraryDefaultSortDirection as LibrarySortDirectionSetting)
          : DEFAULT_APP_SETTINGS.libraryDefaultSortDirection,
      libraryDefaultGameKindTab:
        typeof parsed.libraryDefaultGameKindTab === 'string' &&
        VALID_GAME_KIND_TABS.has(parsed.libraryDefaultGameKindTab)
          ? (parsed.libraryDefaultGameKindTab as LibraryGameKindTabSetting)
          : DEFAULT_APP_SETTINGS.libraryDefaultGameKindTab,
      treeDefaultGameKindScope:
        typeof parsed.treeDefaultGameKindScope === 'string' &&
        VALID_TREE_SCOPES.has(parsed.treeDefaultGameKindScope)
          ? (parsed.treeDefaultGameKindScope as TreeGameKindScopeSetting)
          : DEFAULT_APP_SETTINGS.treeDefaultGameKindScope,
      mobileTrainingDefaultMode:
        typeof parsed.mobileTrainingDefaultMode === 'string' &&
        VALID_MOBILE_TRAINING_MODES.has(parsed.mobileTrainingDefaultMode)
          ? (parsed.mobileTrainingDefaultMode as MobileTrainingDefaultModeSetting)
          : DEFAULT_APP_SETTINGS.mobileTrainingDefaultMode,
      boardTheme:
        typeof parsed.boardTheme === 'string' && VALID_BOARD_THEMES.has(parsed.boardTheme)
          ? (parsed.boardTheme as AppSettings['boardTheme'])
          : DEFAULT_APP_SETTINGS.boardTheme,
      pieceStyle:
        typeof parsed.pieceStyle === 'string' && VALID_PIECE_STYLES.has(parsed.pieceStyle)
          ? (parsed.pieceStyle as AppSettings['pieceStyle'])
          : DEFAULT_APP_SETTINGS.pieceStyle,
      showCoordinates:
        typeof parsed.showCoordinates === 'boolean'
          ? parsed.showCoordinates
          : DEFAULT_APP_SETTINGS.showCoordinates,
      showEvalBar:
        typeof parsed.showEvalBar === 'boolean'
          ? parsed.showEvalBar
          : DEFAULT_APP_SETTINGS.showEvalBar,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_APP_SETTINGS.soundEnabled,
      studioLayoutDensity:
        typeof parsed.studioLayoutDensity === 'string' &&
        VALID_LAYOUT_DENSITIES.has(parsed.studioLayoutDensity)
          ? (parsed.studioLayoutDensity as AppSettings['studioLayoutDensity'])
          : DEFAULT_APP_SETTINGS.studioLayoutDensity,
      defaultStudioViewTier:
        parsed.defaultStudioViewTier === 1 ||
        parsed.defaultStudioViewTier === 2 ||
        parsed.defaultStudioViewTier === 3
          ? parsed.defaultStudioViewTier
          : DEFAULT_APP_SETTINGS.defaultStudioViewTier,
      defaultShowStudyFutureMoves:
        typeof parsed.defaultShowStudyFutureMoves === 'boolean'
          ? parsed.defaultShowStudyFutureMoves
          : DEFAULT_APP_SETTINGS.defaultShowStudyFutureMoves,
      defaultShowStudyEval:
        typeof parsed.defaultShowStudyEval === 'boolean'
          ? parsed.defaultShowStudyEval
          : DEFAULT_APP_SETTINGS.defaultShowStudyEval,
      defaultShowStudyBestMove:
        typeof parsed.defaultShowStudyBestMove === 'boolean'
          ? parsed.defaultShowStudyBestMove
          : DEFAULT_APP_SETTINGS.defaultShowStudyBestMove,
      defaultShowStudyCandidates:
        typeof parsed.defaultShowStudyCandidates === 'boolean'
          ? parsed.defaultShowStudyCandidates
          : DEFAULT_APP_SETTINGS.defaultShowStudyCandidates,
      externalPlayerLink1BaseUrl:
        typeof parsed.externalPlayerLink1BaseUrl === 'string'
          ? parsed.externalPlayerLink1BaseUrl.trim()
          : DEFAULT_APP_SETTINGS.externalPlayerLink1BaseUrl,
      externalPlayerLink1Label:
        typeof parsed.externalPlayerLink1Label === 'string'
          ? parsed.externalPlayerLink1Label.trim()
          : DEFAULT_APP_SETTINGS.externalPlayerLink1Label,
      externalPlayerLink2BaseUrl:
        typeof parsed.externalPlayerLink2BaseUrl === 'string'
          ? parsed.externalPlayerLink2BaseUrl.trim()
          : DEFAULT_APP_SETTINGS.externalPlayerLink2BaseUrl,
      externalPlayerLink2Label:
        typeof parsed.externalPlayerLink2Label === 'string'
          ? parsed.externalPlayerLink2Label.trim()
          : DEFAULT_APP_SETTINGS.externalPlayerLink2Label,
      externalKifuDbUrl:
        typeof parsed.externalKifuDbUrl === 'string'
          ? parsed.externalKifuDbUrl.trim()
          : DEFAULT_APP_SETTINGS.externalKifuDbUrl,
      externalKifuDbLabel:
        typeof parsed.externalKifuDbLabel === 'string'
          ? parsed.externalKifuDbLabel.trim()
          : DEFAULT_APP_SETTINGS.externalKifuDbLabel,
      studioQuickPins: resolvedLegacyPins,
      studioQuickPinsByDevice: resolvedByDevice,
      pageQuickPinsByDevice: sanitizePageQuickPinsByDevice(parsed.pageQuickPinsByDevice),
      matchAutoSaveMode:
        parsed.matchAutoSaveMode === 'manual' || parsed.matchAutoSaveMode === 'always'
          ? parsed.matchAutoSaveMode
          : DEFAULT_APP_SETTINGS.matchAutoSaveMode,
      matchAutoSaveMinPlies:
        typeof parsed.matchAutoSaveMinPlies === 'number' &&
        Number.isFinite(parsed.matchAutoSaveMinPlies) &&
        parsed.matchAutoSaveMinPlies >= 0
          ? parsed.matchAutoSaveMinPlies
          : DEFAULT_APP_SETTINGS.matchAutoSaveMinPlies,
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : DEFAULT_APP_SETTINGS.updatedAt,
    };
  } catch (err) {
    console.error('Failed to load app settings:', err);
    return { ...DEFAULT_APP_SETTINGS };
  }
}

/**
 * Persists settings. Always refreshes updatedAt.
 */
export function saveAppSettings(settings: AppSettings): void {
  scheduleAutoBackupToSyncDirectory();
  try {
    const storage = getSafeStorage();
    storage.setItem(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...settings, updatedAt: new Date().toISOString() })
    );
  } catch (err) {
    console.error('Failed to save app settings:', err);
  }
}
