import { beforeEach, describe, expect, it } from 'vitest';
import { DENNO_KIJU_ENGINE_ID } from '../engine/engineConfig';
import {
  BUILTIN_AI_SPARRING_PRESETS,
  loadSelectedGoteAiSparringProfileId,
  resolveProfileScaledThinkTimeMs,
  saveSelectedGoteAiSparringProfileId,
} from './aiSparringPersonality';
import {
  buildDennoKijuStudyResetOptions,
  buildDennoKijuUsiOptions,
  DEFAULT_DENNO_KIJU_SIDE_CONFIG,
  loadDennoKijuSideConfig,
  saveDennoKijuSideConfig,
  shouldUseNativeDennoKijuMove,
} from './dennoKijuMatchConfig';
import { getSafeStorage } from './matchHistoryStorage';

describe('dennoKijuMatchConfig', () => {
  beforeEach(() => {
    getSafeStorage().clear();
  });

  it('emits StyleArchetype first and bumps MultiPV >= 4 for non-Normal play modes', () => {
    const opts = buildDennoKijuUsiOptions(
      {
        ...DEFAULT_DENNO_KIJU_SIDE_CONFIG,
        styleArchetype: 'LadiesAttack',
        playMode: 'Entertain',
        skillLevel: 12,
        humanTimePacing: 'Natural',
        mateThinkDelay: true,
      },
      1
    );

    expect(opts[0]).toEqual({ name: 'StyleArchetype', value: 'LadiesAttack' });
    expect(opts).toContainEqual({ name: 'PlayMode', value: 'Entertain' });
    expect(opts).toContainEqual({ name: 'SkillLevel', value: 12 });
    expect(opts).toContainEqual({ name: 'HumanTimePacing', value: 'Natural' });
    expect(opts).toContainEqual({ name: 'MateThinkDelay', value: true });
    expect(opts).toContainEqual({ name: 'MultiPV', value: 4 });
  });

  it('builds full-strength Normal reset options for Study mode', () => {
    const reset = buildDennoKijuStudyResetOptions(3);
    expect(reset[0]).toEqual({ name: 'StyleArchetype', value: 'ModernAI' });
    expect(reset).toContainEqual({ name: 'PlayMode', value: 'Normal' });
    expect(reset).toContainEqual({ name: 'SkillLevel', value: 20 });
    expect(reset).toContainEqual({ name: 'HumanTimePacing', value: 'Off' });
    expect(reset).toContainEqual({ name: 'MateThinkDelay', value: false });
    expect(reset).toContainEqual({ name: 'MultiPV', value: 3 });
  });

  it('uses native DennoKiju move only when engine is denno-kiju-type0 and mode/skill is non-default', () => {
    expect(
      shouldUseNativeDennoKijuMove(DENNO_KIJU_ENGINE_ID, DEFAULT_DENNO_KIJU_SIDE_CONFIG)
    ).toBe(false);
    expect(
      shouldUseNativeDennoKijuMove(DENNO_KIJU_ENGINE_ID, {
        ...DEFAULT_DENNO_KIJU_SIDE_CONFIG,
        playMode: 'HumanPractical',
      })
    ).toBe(true);
    expect(
      shouldUseNativeDennoKijuMove(DENNO_KIJU_ENGINE_ID, {
        ...DEFAULT_DENNO_KIJU_SIDE_CONFIG,
        skillLevel: 10,
      })
    ).toBe(true);
    expect(
      shouldUseNativeDennoKijuMove('fairy-stockfish', {
        ...DEFAULT_DENNO_KIJU_SIDE_CONFIG,
        playMode: 'Entertain',
      })
    ).toBe(false);
  });

  it('persists and clamps per-side DennoKiju configs independently', () => {
    saveDennoKijuSideConfig(0, {
      ...DEFAULT_DENNO_KIJU_SIDE_CONFIG,
      styleArchetype: 'ProOrthodox',
      playMode: 'HumanPractical',
      skillLevel: 99,
      humanTimePacing: 'DeepThinker',
      mateThinkDelay: true,
      trainedModelId: 'player-fujii',
    });
    saveDennoKijuSideConfig(1, {
      ...DEFAULT_DENNO_KIJU_SIDE_CONFIG,
      styleArchetype: 'AmateurTop',
      playMode: 'WorstMove',
      skillLevel: -5,
      humanTimePacing: 'RapidBluff',
      mateThinkDelay: false,
      trainedModelId: 'builtin',
    });

    const sente = loadDennoKijuSideConfig(0);
    const gote = loadDennoKijuSideConfig(1);
    expect(sente.skillLevel).toBe(20);
    expect(sente.playMode).toBe('HumanPractical');
    expect(sente.trainedModelId).toBe('player-fujii');
    expect(gote.skillLevel).toBe(0);
    expect(gote.playMode).toBe('WorstMove');
    expect(gote.trainedModelId).toBe('builtin');
  });

  it('scales thinking time per preset opening/endgame percentages and persists Gote preset id', () => {
    const base = BUILTIN_AI_SPARRING_PRESETS[0]!;
    expect(resolveProfileScaledThinkTimeMs(3000, 10, base)).toBe(3000);
    expect(
      resolveProfileScaledThinkTimeMs(3000, 10, { ...base, openingTimeScalePct: 40 })
    ).toBe(1200);
    expect(
      resolveProfileScaledThinkTimeMs(3000, 35, {
        ...base,
        openingTimeScalePct: 40,
        endgameTimeScalePct: 75,
      })
    ).toBe(3000);
    expect(
      resolveProfileScaledThinkTimeMs(3000, 70, { ...base, endgameTimeScalePct: 75 })
    ).toBe(2250);

    saveSelectedGoteAiSparringProfileId('kyu');
    expect(loadSelectedGoteAiSparringProfileId()).toBe('kyu');
  });
});
