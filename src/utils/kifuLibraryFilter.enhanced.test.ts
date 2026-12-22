import { describe, expect, it } from 'vitest';
import type { KifuRecord } from '../types/kifuRecord';
import {
  DEFAULT_KIFU_LIBRARY_FILTER,
  filterKifuRecords,
} from './kifuLibraryFilter';

function makeRecord(overrides: Partial<KifuRecord>): KifuRecord {
  return {
    id: 'rec-1',
    schemaVersion: 1,
    source: 'kif_import',
    gameKind: 'pro',
    title: 'Sample Game',
    senteName: '羽生善治',
    goteName: '深浦康市',
    winner: 'sente',
    totalPlies: 100,
    openingName: '相雁木',
    tags: [],
    jkfJson: '{}',
    analysisStatus: 'unanalyzed',
    reviewStatus: 'unreviewed',
    includedInTree: true,
    isFavorite: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('kifuLibraryFilter enhanced fields (#267)', () => {
  const records: KifuRecord[] = [
    makeRecord({
      id: 'g1',
      senteName: '羽生善治',
      goteName: '深浦康市',
      winner: 'sente',
      totalPlies: 125,
      openingName: '相雁木',
    }),
    makeRecord({
      id: 'g2',
      senteName: '藤井聡太',
      goteName: '羽生善治',
      winner: 'sente',
      totalPlies: 85,
      openingName: '角換わり腰掛け銀',
    }),
  ];

  it('filters by minPlies and maxPlies rules', () => {
    const res = filterKifuRecords(records, {
      ...DEFAULT_KIFU_LIBRARY_FILTER,
      rules: [
        { id: 'r1', field: 'minPlies', operator: 'in', values: ['100'] },
        { id: 'r2', field: 'maxPlies', operator: 'in', values: ['130'] },
      ],
    });
    expect(res.map((r) => r.id)).toEqual(['g1']);
  });

  it('filters by playerWin and playerLoss rules', () => {
    const winRes = filterKifuRecords(records, {
      ...DEFAULT_KIFU_LIBRARY_FILTER,
      rules: [{ id: 'r1', field: 'playerWin', operator: 'in', values: ['羽生'] }],
    });
    expect(winRes.map((r) => r.id)).toEqual(['g1']);

    const lossRes = filterKifuRecords(records, {
      ...DEFAULT_KIFU_LIBRARY_FILTER,
      rules: [{ id: 'r2', field: 'playerLoss', operator: 'in', values: ['羽生'] }],
    });
    expect(lossRes.map((r) => r.id)).toEqual(['g2']);
  });

  it('filters by openingQuery top-level field', () => {
    const res = filterKifuRecords(records, {
      ...DEFAULT_KIFU_LIBRARY_FILTER,
      openingQuery: '角換わり',
    });
    expect(res.map((r) => r.id)).toEqual(['g2']);
  });
});
