/**
 * Per-side DennoKiju-Type0 (電脳棋樹・零式) USI configuration & persistence.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { DENNO_KIJU_ENGINE_ID, EngineId } from '../engine/engineConfig';
import { getSafeStorage } from './matchHistoryStorage';

export type DennoKijuStyleArchetype =
  | 'ModernAI'
  | 'ProOrthodox'
  | 'LadiesAttack'
  | 'AmateurTop';

export type DennoKijuPlayMode =
  | 'Normal'
  | 'HumanPractical'
  | 'Entertain'
  | 'WorstMove';

export type DennoKijuHumanTimePacing =
  | 'Off'
  | 'Natural'
  | 'RapidBluff'
  | 'DeepThinker';

export interface DennoKijuSideConfig {
  styleArchetype: DennoKijuStyleArchetype;
  playMode: DennoKijuPlayMode;
  skillLevel: number;
  humanTimePacing: DennoKijuHumanTimePacing;
  mateThinkDelay: boolean;
}

export const DEFAULT_DENNO_KIJU_SIDE_CONFIG: DennoKijuSideConfig = {
  styleArchetype: 'ModernAI',
  playMode: 'Normal',
  skillLevel: 20,
  humanTimePacing: 'Off',
  mateThinkDelay: false,
};

export const DENNO_KIJU_SENTE_CFG_KEY = 'joseki_denno_kiju_sente_cfg_v1';
export const DENNO_KIJU_GOTE_CFG_KEY = 'joseki_denno_kiju_gote_cfg_v1';

const VALID_ARCHETYPES: ReadonlySet<DennoKijuStyleArchetype> = new Set([
  'ModernAI',
  'ProOrthodox',
  'LadiesAttack',
  'AmateurTop',
]);

const VALID_PLAY_MODES: ReadonlySet<DennoKijuPlayMode> = new Set([
  'Normal',
  'HumanPractical',
  'Entertain',
  'WorstMove',
]);

const VALID_PACING_MODES: ReadonlySet<DennoKijuHumanTimePacing> = new Set([
  'Off',
  'Natural',
  'RapidBluff',
  'DeepThinker',
]);

function sanitizeDennoKijuSideConfig(raw: unknown): DennoKijuSideConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DENNO_KIJU_SIDE_CONFIG };
  }
  const obj = raw as Partial<DennoKijuSideConfig>;
  const styleArchetype =
    obj.styleArchetype && VALID_ARCHETYPES.has(obj.styleArchetype)
      ? obj.styleArchetype
      : DEFAULT_DENNO_KIJU_SIDE_CONFIG.styleArchetype;
  const playMode =
    obj.playMode && VALID_PLAY_MODES.has(obj.playMode)
      ? obj.playMode
      : DEFAULT_DENNO_KIJU_SIDE_CONFIG.playMode;
  const skillLevel =
    typeof obj.skillLevel === 'number' && Number.isFinite(obj.skillLevel)
      ? Math.max(0, Math.min(20, Math.round(obj.skillLevel)))
      : DEFAULT_DENNO_KIJU_SIDE_CONFIG.skillLevel;
  const humanTimePacing =
    obj.humanTimePacing && VALID_PACING_MODES.has(obj.humanTimePacing)
      ? obj.humanTimePacing
      : DEFAULT_DENNO_KIJU_SIDE_CONFIG.humanTimePacing;
  const mateThinkDelay =
    typeof obj.mateThinkDelay === 'boolean'
      ? obj.mateThinkDelay
      : DEFAULT_DENNO_KIJU_SIDE_CONFIG.mateThinkDelay;

  return {
    styleArchetype,
    playMode,
    skillLevel,
    humanTimePacing,
    mateThinkDelay,
  };
}

export function loadDennoKijuSideConfig(side: 0 | 1): DennoKijuSideConfig {
  const key = side === 0 ? DENNO_KIJU_SENTE_CFG_KEY : DENNO_KIJU_GOTE_CFG_KEY;
  try {
    const raw = getSafeStorage().getItem(key);
    if (!raw) return { ...DEFAULT_DENNO_KIJU_SIDE_CONFIG };
    return sanitizeDennoKijuSideConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_DENNO_KIJU_SIDE_CONFIG };
  }
}

export function saveDennoKijuSideConfig(
  side: 0 | 1,
  config: DennoKijuSideConfig
): DennoKijuSideConfig {
  const sanitized = sanitizeDennoKijuSideConfig(config);
  const key = side === 0 ? DENNO_KIJU_SENTE_CFG_KEY : DENNO_KIJU_GOTE_CFG_KEY;
  try {
    getSafeStorage().setItem(key, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
  return sanitized;
}

export interface UsiOptionEntry {
  name: string;
  value: string | number | boolean;
}

/**
 * Emits DennoKiju-Type0 USI options in safe order: StyleArchetype MUST come
 * first because setting it resets active_schema to archetype defaults in Rust.
 */
export function buildDennoKijuUsiOptions(
  config: DennoKijuSideConfig,
  multiPv: number
): UsiOptionEntry[] {
  const effectiveMultiPv =
    config.playMode !== 'Normal'
      ? Math.max(4, Math.min(10, multiPv))
      : Math.max(1, Math.min(10, multiPv));

  return [
    { name: 'StyleArchetype', value: config.styleArchetype },
    { name: 'PlayMode', value: config.playMode },
    { name: 'SkillLevel', value: Math.max(0, Math.min(20, config.skillLevel)) },
    { name: 'HumanTimePacing', value: config.humanTimePacing },
    { name: 'MateThinkDelay', value: config.mateThinkDelay },
    { name: 'MultiPV', value: effectiveMultiPv },
  ];
}

/**
 * Restores DennoKiju-Type0 to full-strength Normal mode for Study & Batch Analysis.
 */
export function buildDennoKijuStudyResetOptions(
  studyMultiPv: number
): UsiOptionEntry[] {
  return buildDennoKijuUsiOptions(DEFAULT_DENNO_KIJU_SIDE_CONFIG, studyMultiPv);
}

/**
 * Returns true when Studio should use DennoKiju-Type0's native bestmove directly
 * instead of overriding it with JS-side MultiPV #1 sorting.
 */
export function shouldUseNativeDennoKijuMove(
  engineId: EngineId | 'human',
  config: DennoKijuSideConfig
): boolean {
  if (engineId !== DENNO_KIJU_ENGINE_ID) return false;
  return config.playMode !== 'Normal' || config.skillLevel < 20;
}
