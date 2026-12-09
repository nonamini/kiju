import { describe, it, expect } from 'vitest';
import { pickDailyOneDrill } from './dailyOneDrill';
import type { TacticalQuizCard } from '../types/quiz';
import type { SRSReviewCard } from '../types/srs';

function makeQuiz(id: string, createdAt: string, enabled = true): TacticalQuizCard {
  return {
    id,
    source: 'manual',
    sourceGameId: 'g1',
    openingId: 'op1',
    type: 'attack',
    ply: 10,
    startSfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1',
    usiMovesToPosition: [],
    sideToMove: 'b',
    bestMove: '7g7f',
    pv: ['7g7f'],
    scoreCpBefore: 0,
    createdAt,
    isEnabled: enabled,
  };
}

function makeSrs(id: string, dueDate: string): SRSReviewCard {
  return {
    id,
    userId: 'u1',
    openingId: 'op1',
    sfen: '',
    correctMove: {
      ply: 1,
      color: 'b',
      from: { file: 7, rank: 7 },
      to: { file: 7, rank: 6 },
      piece: 'FU',
      isDrop: false,
      sfenMove: '7g7f',
      kifString: '76FU',
    },
    easeFactor: 2.5,
    intervalDays: 1,
    repetitionCount: 1,
    dueDate,
    totalAttempts: 1,
    mistakes: 0,
    hintsUsedCount: 0,
  };
}

describe('pickDailyOneDrill', () => {
  it('prioritizes due SRS card over newer non-due cards', () => {
    const quizzes = [
      makeQuiz('q1', '2026-12-01T00:00:00Z'),
      makeQuiz('q2', '2026-12-08T00:00:00Z'),
    ];
    const srs = [makeSrs('q1', '2026-12-05')];

    const res = pickDailyOneDrill(quizzes, srs, '2026-12-09');
    expect(res?.card.id).toBe('q1');
    expect(res?.isDue).toBe(true);
  });

  it('falls back to newest enabled quiz card when no SRS card is due', () => {
    const quizzes = [
      makeQuiz('q1', '2026-12-01T00:00:00Z'),
      makeQuiz('q2', '2026-12-08T00:00:00Z'),
    ];
    const res = pickDailyOneDrill(quizzes, [], '2026-12-09');
    expect(res?.card.id).toBe('q2');
    expect(res?.isDue).toBe(false);
  });

  it('returns null when quiz pool is empty or all disabled', () => {
    expect(pickDailyOneDrill([], [])).toBeNull();
    expect(pickDailyOneDrill([makeQuiz('q1', '2026-12-01', false)], [])).toBeNull();
  });
});
