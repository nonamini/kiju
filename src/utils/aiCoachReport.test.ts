import { describe, expect, it } from 'vitest';
import type { KifuRecord } from '../types/kifuRecord';
import type { MatchRecord } from '../types/match';
import type { SRSReviewCard } from '../types/srs';
import { buildAiCoachReport } from './aiCoachReport';

function makeSelfKifu(
  id: string,
  dateIso: string,
  winner: 'sente' | 'gote',
  blunders = 1
): KifuRecord {
  return {
    id,
    title: `Game ${id}`,
    contentHash: `h-${id}`,
    source: 'import',
    gameKind: 'self',
    senteName: 'Me',
    goteName: 'AI',
    openingId: 'yagura',
    openingName: '矢倉',
    isIncludedInTree: false,
    winner,
    tags: [],
    totalPlies: 60,
    jkfJson: '{}',
    matchDate: dateIso,
    createdAt: dateIso,
    updatedAt: dateIso,
    evaluationSummary: {
      black: { blunderCount: blunders },
      white: { blunderCount: 0 },
    },
  } as unknown as KifuRecord;
}

describe('buildAiCoachReport', () => {
  it('computes current vs previous weekly metrics and generates advice', () => {
    const now = new Date('2026-12-17T12:00:00Z');
    const records: KifuRecord[] = [
      makeSelfKifu('cur-1', '2026-12-16T10:00:00Z', 'sente', 3),
      makeSelfKifu('cur-2', '2026-12-15T10:00:00Z', 'sente', 3),
      makeSelfKifu('prev-1', '2026-12-07T10:00:00Z', 'gote', 1),
    ];
    const srsCards: SRSReviewCard[] = [
      {
        id: 'c1',
        lastReviewedAt: '2026-12-16T11:00:00Z',
      } as unknown as SRSReviewCard,
    ];
    const matches: MatchRecord[] = [];

    const report = buildAiCoachReport(records, matches, srsCards, 'weekly', now);
    expect(report.current.gamesPlayed).toBe(2);
    expect(report.current.winRatePct).toBe(100);
    expect(report.current.avgBlunders).toBe(3);
    expect(report.current.srsReviewedCount).toBe(1);
    expect(report.current.topOpening).toBe('矢倉');

    expect(report.previous.gamesPlayed).toBe(1);
    expect(report.previous.winRatePct).toBe(0);

    expect(report.advice.some((a) => a.id === 'winrate-up')).toBe(true);
    expect(report.advice.some((a) => a.id === 'reduce-blunders')).toBe(true);
    expect(report.advice.some((a) => a.id === 'boost-srs')).toBe(true);
  });
});
