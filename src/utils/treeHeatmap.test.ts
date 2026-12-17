import { describe, expect, it } from 'vitest';
import type { KifuRecord } from '../types/kifuRecord';
import {
  buildBlunderCountMap,
  computeNodeHeatmapStyle,
  type HeatmapNodeInput,
} from './treeHeatmap';

function makeNode(overrides: Partial<HeatmapNodeInput> = {}): HeatmapNodeInput {
  return {
    gameCount: 1,
    gameIds: ['g1'],
    senteWins: 0,
    goteWins: 0,
    proCount: 1,
    selfCount: 0,
    ...overrides,
  };
}

describe('treeHeatmap', () => {
  it('detects wanted branches when selfCount >= 1 and proCount === 0', () => {
    const wanted = computeNodeHeatmapStyle(
      makeNode({ selfCount: 2, proCount: 0 }),
      'default',
      new Map()
    );
    expect(wanted.isWanted).toBe(true);

    const notWanted = computeNodeHeatmapStyle(
      makeNode({ selfCount: 2, proCount: 1 }),
      'default',
      new Map()
    );
    expect(notWanted.isWanted).toBe(false);
  });

  it('computes win_rate heatmap styles', () => {
    const high = computeNodeHeatmapStyle(
      makeNode({ senteWins: 7, goteWins: 3 }),
      'win_rate',
      new Map()
    );
    expect(high.fill).toBe('#065f46');
    expect(high.badgeText).toBe('70%');

    const low = computeNodeHeatmapStyle(
      makeNode({ senteWins: 1, goteWins: 4 }),
      'win_rate',
      new Map()
    );
    expect(low.fill).toBe('#881337');
    expect(low.badgeText).toBe('20%');
  });

  it('computes mastery heatmap styles', () => {
    const high = computeNodeHeatmapStyle(
      makeNode({ gameCount: 12 }),
      'mastery',
      new Map()
    );
    expect(high.fill).toBe('#065f46');
    expect(high.badgeText).toBe('12');
  });

  it('builds blunder map and computes blunder_rate styles', () => {
    const records = [
      {
        id: 'g1',
        evaluationSummary: {
          black: { blunderCount: 2 },
          white: { blunderCount: 2 },
        },
      },
    ] as unknown as KifuRecord[];

    const map = buildBlunderCountMap(records);
    expect(map.get('g1')).toBe(4);

    const style = computeNodeHeatmapStyle(
      makeNode({ gameIds: ['g1'] }),
      'blunder_rate',
      map
    );
    expect(style.fill).toBe('#881337');
    expect(style.badgeText).toBe('4.0');
  });
});
