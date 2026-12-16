import { describe, it, expect } from 'vitest';
import type { KifuRecord } from '../types/kifuRecord';
import { buildSelfDiagnosisReport } from './selfDiagnosisReport';

function makeAnalyzedSelfGame(
  id: string,
  openingName: string,
  evals: Record<number, number>
): KifuRecord {
  const evaluations: NonNullable<KifuRecord['evaluations']> = {};
  for (const [ply, scoreCp] of Object.entries(evals)) {
    evaluations[Number(ply)] = {
      scoreCp,
      isMate: false,
      depth: 12,
      evaluatedAt: '2026-01-01T00:00:00Z',
    };
  }
  return {
    id,
    contentHash: id,
    source: 'studio',
    openingId: openingName,
    openingName,
    title: `Game ${id}`,
    senteName: 'Sente',
    goteName: 'Gote',
    gameKind: 'self',
    totalPlies: 80,
    jkfJson: '{}',
    tags: [],
    isIncludedInTree: true,
    analysisStatus: 'completed',
    evaluations,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

describe('selfDiagnosisReport', () => {
  it('returns empty report when no analyzed self-play games exist', () => {
    const report = buildSelfDiagnosisReport([]);
    expect(report).toEqual({
      analyzedSelfGamesCount: 0,
      totalBlunders: 0,
      phaseCounts: { opening: 0, midgame: 0, endgame: 0 },
      weakestPhase: null,
      topWeakOpenings: [],
    });
  });

  it('classifies blunders by phase and ranks top weak openings', () => {
    const g1 = makeAnalyzedSelfGame('g1', 'Yagura', {
      29: 100,
      30: -300,
      39: -250,
      40: -600,
    });
    const g2 = makeAnalyzedSelfGame('g2', 'Shikenbisha', {
      10: 50,
      11: -300,
    });

    const report = buildSelfDiagnosisReport([g1, g2]);
    expect(report.analyzedSelfGamesCount).toBe(2);
    expect(report.totalBlunders).toBe(3);
    expect(report.phaseCounts).toEqual({ opening: 1, midgame: 2, endgame: 0 });
    expect(report.weakestPhase).toBe('midgame');
    expect(report.topWeakOpenings[0]).toMatchObject({
      openingName: 'Yagura',
      blunderCount: 2,
    });
  });
});
