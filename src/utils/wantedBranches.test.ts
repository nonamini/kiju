import { describe, it, expect } from 'vitest';
import type { KifuRecord } from '../types/kifuRecord';
import { detectWantedBranches } from './wantedBranches';

function makeRecord(
  id: string,
  gameKind: KifuRecord['gameKind'],
  usiMoves: string[]
): KifuRecord {
  return {
    id,
    contentHash: id,
    source: 'studio',
    openingId: 'open',
    openingName: 'Open',
    title: `Game ${id}`,
    senteName: 'Sente',
    goteName: 'Gote',
    gameKind,
    totalPlies: usiMoves.length,
    jkfJson: '{}',
    openingLine: usiMoves.map((usi, idx) => ({
      ply: idx + 1,
      usi,
      japaneseMove: usi,
      sfen: '',
    })),
    tags: [],
    isIncludedInTree: true,
    analysisStatus: 'unanalyzed',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

describe('wantedBranches', () => {
  it('returns empty when self-play lines are covered by pro games', () => {
    const pro = makeRecord('p1', 'pro', ['7g7f', '8c8d', '2g2f', '8d8e']);
    const self = makeRecord('s1', 'self', ['7g7f', '8c8d', '2g2f', '8d8e']);
    expect(detectWantedBranches([pro, self])).toEqual([]);
  });

  it('detects uncovered self-play branches with Japanese move notation', () => {
    const pro = makeRecord('p1', 'pro', ['7g7f', '8c8d', '2g2f', '8d8e']);
    const s1 = makeRecord('s1', 'self', ['7g7f', '8c8d', '2g2f', '3c3d']);
    const s2 = makeRecord('s2', 'self', ['7g7f', '8c8d', '2g2f', '3c3d']);

    const res = detectWantedBranches([pro, s1, s2]);
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({
      ply: 4,
      moveJapanese: '△３四歩',
      selfCount: 2,
      sampleRecordId: 's1',
    });
  });
});
