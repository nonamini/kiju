import { describe, it, expect } from 'vitest';
import {
  detectResearchDivergence,
  aggregateResearchDivergences,
  buildDivergenceQuizCard,
  type ResearchMoveSource,
} from './researchDivergenceDetector';
import type { KifuRecord } from '../types/kifuRecord';

describe('researchDivergenceDetector', () => {
  const sources: ResearchMoveSource[] = [
    {
      id: 't1',
      title: 'Kakugawari Opening',
      kind: 'tactic',
      moves: ['7g7f', '8c8d', '2g2f', '8d8e', '8h7g'],
    },
    {
      id: 't2',
      title: 'Yagura Opening',
      kind: 'tree',
      moves: ['7g7f', '8c8d', '7i6h', '3c3d'],
    },
  ];

  it('detects exact divergence ply and expected moves', () => {
    const played = ['7g7f', '8c8d', '2g2f', '3c3d', '2f2e'];
    const result = detectResearchDivergence(played, sources, true);

    expect(result).not.toBeNull();
    expect(result?.outOfBookPly).toBe(4);
    expect(result?.playedMoveUsi).toBe('3c3d');
    expect(result?.expectedMovesUsi).toEqual(['8d8e']);
    expect(result?.matchedSourceTitles).toEqual(['Kakugawari Opening']);
    expect(result?.studiedDepth).toBe(5);
    expect(result?.reproductionRatePct).toBe(60);
    expect(result?.isUserTurnAtDivergence).toBe(false);

    const card = buildDivergenceQuizCard(result!, played.slice(0, 3), 'g-test');
    expect(card?.id).toBe('div_g-test_4');
    expect(card?.bestMove).toBe('8d8e');
    expect(card?.usiMovesToPosition).toEqual(['7g7f', '8c8d', '2g2f']);
  });

  it('returns null when game never enters studied routes', () => {
    const played = ['2g2f', '3c3d', '2f2e'];
    expect(detectResearchDivergence(played, sources)).toBeNull();
  });

  it('returns null when game stays completely in-book', () => {
    const played = ['7g7f', '8c8d', '7i6h'];
    expect(detectResearchDivergence(played, sources)).toBeNull();
  });

  it('aggregates recurring divergence points across self-play records', () => {
    const makeRecord = (id: string, title: string, moves: string[]): KifuRecord => ({
      id,
      title,
      source: 'studio',
      gameKind: 'self',
      senteName: 'Sente',
      goteName: 'Gote',
      totalPlies: moves.length,
      jkfJson: '',
      openingLine: moves.map((usi, idx) => ({ ply: idx + 1, usi, japaneseMove: usi, sfen: '' })),
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      tags: [],
      isIncludedInTree: false,
      contentHash: `hash-${id}`,
      openingId: 'kakugawari',
      openingName: 'Kakugawari',
    });

    const records: KifuRecord[] = [
      makeRecord('g1', 'Game 1', ['7g7f', '8c8d', '2g2f', '3c3d']),
      makeRecord('g2', 'Game 2', ['7g7f', '8c8d', '2g2f', '3c3d']),
      makeRecord('g3', 'Game 3', ['7g7f', '8c8d', '5g5f']),
    ];

    const aggregated = aggregateResearchDivergences(records, sources);
    expect(aggregated.length).toBeGreaterThanOrEqual(1);
    expect(aggregated[0]?.ply).toBe(4);
    expect(aggregated[0]?.count).toBe(2);
    expect(aggregated[0]?.playedMoveUsi).toBe('3c3d');
  });
});
