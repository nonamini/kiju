import { describe, expect, it } from 'vitest';
import type { KifuRecord } from '../types/kifuRecord';
import type { ShogiPlayerProfile } from '../types/player';
import {
  buildVirtualPlayerKijuProfile,
  computeAdaptiveDennoKijuAdjustment,
  exportSideConfigToKijuProfileJson,
  validateAndParseKijuProfileJson,
} from './dennoKijuAppLinkage';
import { DEFAULT_DENNO_KIJU_SIDE_CONFIG } from './dennoKijuMatchConfig';

function makeRecord(overrides: Partial<KifuRecord> = {}): KifuRecord {
  return {
    id: `rec_${Math.random().toString(36).slice(2, 8)}`,
    title: 'Test Game',
    contentHash: 'hash',
    source: 'import',
    senteName: 'Player A',
    goteName: 'Player B',
    openingId: 'shikenbisha',
    openingName: '四間飛車',
    winner: 'sente',
    totalPlies: 80,
    jkfJson: '{}',
    tags: [],
    gameKind: 'pro',
    isIncludedInTree: true,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    openingLine: [
      {
        usi: '7g7f',
        japaneseMove: '▲７六歩',
        sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2',
      },
      {
        usi: '3c3d',
        japaneseMove: '△３四歩',
        sfen: 'lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3',
      },
    ],
    ...overrides,
  };
}

describe('buildVirtualPlayerKijuProfile', () => {
  const player: ShogiPlayerProfile = {
    id: 'p_furi',
    name: 'テスト棋士',
    category: 'ladies',
    tags: ['振り飛車党', '攻め将棋'],
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  it('locks when fewer than 3 games exist', () => {
    const res = buildVirtualPlayerKijuProfile(player, [
      makeRecord({ sentePlayerId: 'p_furi' }),
      makeRecord({ gotePlayerId: 'p_furi' }),
    ]);
    expect(res.isUnlocked).toBe(false);
    expect(res.remainingGames).toBe(1);
  });

  it('builds virtual AI profile with Furibisha bias and embedded book when unlocked', () => {
    const records = [
      makeRecord({ sentePlayerId: 'p_furi' }),
      makeRecord({ gotePlayerId: 'p_furi' }),
      makeRecord({ sentePlayerId: 'p_furi' }),
    ];
    const res = buildVirtualPlayerKijuProfile(player, records);
    expect(res.isUnlocked).toBe(true);
    expect(res.displayName).toBe('仮想テスト棋士AI');
    expect(res.archetype).toBe('LadiesAttack');
    expect(res.profileObj.furibisha_bias).toBeGreaterThan(50);
    expect(res.profileObj.aggressiveness).toBeGreaterThan(20);
    expect(res.bookPositionCount).toBeGreaterThanOrEqual(2);
    expect(res.profileObj.book_db).toContain('#YANEURAOU-DB2016 1.00');
  });
});

describe('computeAdaptiveDennoKijuAdjustment', () => {
  it('increases skill when user wins >= 70% of recent self games', () => {
    const records = Array.from({ length: 5 }, (_, i) =>
      makeRecord({
        id: `self_${i}`,
        gameKind: 'self',
        sentePlayerId: 'user_me',
        winner: i < 4 ? 'sente' : 'gote',
        updatedAt: `2026-12-0${i + 1}T00:00:00Z`,
      })
    );
    const adj = computeAdaptiveDennoKijuAdjustment(records, 10);
    expect(adj.sampleCount).toBe(5);
    expect(adj.winRatePct).toBe(80);
    expect(adj.effectiveSkillLevel).toBe(12);
    expect(adj.evalNoise).toBe(0);
  });

  it('reduces skill and adds gentle evalNoise when user struggles <= 30%', () => {
    const records = Array.from({ length: 5 }, (_, i) =>
      makeRecord({
        id: `self_l_${i}`,
        gameKind: 'self',
        sentePlayerId: 'user_me',
        winner: i === 0 ? 'sente' : 'gote',
        updatedAt: `2026-12-0${i + 1}T00:00:00Z`,
      })
    );
    const adj = computeAdaptiveDennoKijuAdjustment(records, 10);
    expect(adj.winRatePct).toBe(20);
    expect(adj.effectiveSkillLevel).toBe(8);
    expect(adj.evalNoise).toBeGreaterThan(0);
  });
});

describe('validateAndParseKijuProfileJson & export', () => {
  it('round-trips exported side config', () => {
    const schema = exportSideConfigToKijuProfileJson(DEFAULT_DENNO_KIJU_SIDE_CONFIG);
    const parsed = validateAndParseKijuProfileJson(JSON.stringify(schema));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.name).toBe('ModernAI');
    }
  });

  it('rejects invalid JSON or arrays', () => {
    expect(validateAndParseKijuProfileJson('[1,2,3]').ok).toBe(false);
    expect(validateAndParseKijuProfileJson('{bad').ok).toBe(false);
  });
});
