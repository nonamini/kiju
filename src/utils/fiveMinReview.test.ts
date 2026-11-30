import { describe, it, expect } from 'vitest';
import type { MoveEvaluation } from '../types/shogi';
import {
  buildQuizCardFromTurningPoint,
  buildTacticsNoteFromTurningPoint,
  extractTopTurningPoints,
} from './fiveMinReview';

function makeEval(
  scoreCp: number,
  bestMove?: string,
  pv?: string[]
): MoveEvaluation {
  return {
    scoreCp,
    depth: 12,
    bestMove,
    pv,
    evaluatedAt: '2026-11-29T00:00:00.000Z',
  };
}

describe('fiveMinReview', () => {
  it('extracts top 3 turning points ranked by impact across both sides', () => {
    const evalHistory = new Map<number, MoveEvaluation>([
      [0, makeEval(0, '7g7f', ['7g7f', '8c8d'])],
      [1, makeEval(20, '8c8d', ['8c8d'])],
      [2, makeEval(180, '2g2f', ['2g2f'])], // Gote -160cp
      [3, makeEval(-320, '8d8e', ['8d8e', '7h6h'])], // Sente -500cp (blunder)
      [4, makeEval(150, '7g7f', ['7g7f'])], // Gote -470cp (blunder)
      [5, makeEval(50, '3c3d', ['3c3d'])], // Sente -100cp (missed_chance)
      [6, makeEval(60, '2f2e', ['2f2e'])],
    ]);

    const top3 = extractTopTurningPoints({
      evalHistory,
      totalPlies: 6,
      perspective: 'all',
      getMoveText: (ply) => `Move#${ply}`,
      limit: 3,
    });

    expect(top3).toHaveLength(3);
    expect(top3.map((x) => x.ply)).toEqual([3, 4, 2]);
    expect(top3[0]?.severity).toBe('blunder');
    expect(top3[0]?.beforePly).toBe(2);
    expect(top3[0]?.aiBestMoveUsi).toBe('2g2f');
    expect(top3[1]?.severity).toBe('blunder');
    expect(top3[2]?.severity).toBe('mistake');
  });

  it('filters turning points cleanly by perspective', () => {
    const evalHistory = new Map<number, MoveEvaluation>([
      [0, makeEval(0, '7g7f')],
      [1, makeEval(-400, '3c3d')], // Sente blunder (-400cp)
      [2, makeEval(100, '2g2f')], // Gote blunder (-500cp)
      [3, makeEval(-50, '8d8e')], // Sente mistake (-150cp)
    ]);

    const senteOnly = extractTopTurningPoints({
      evalHistory,
      totalPlies: 3,
      perspective: 'sente',
    });
    expect(senteOnly.map((p) => p.ply)).toEqual([1, 3]);
    expect(senteOnly.every((p) => p.moverColor === 0)).toBe(true);

    const goteOnly = extractTopTurningPoints({
      evalHistory,
      totalPlies: 3,
      perspective: 'gote',
    });
    expect(goteOnly.map((p) => p.ply)).toEqual([2]);
    expect(goteOnly[0]?.moverColor).toBe(1);
  });

  it('skips synthetic swings when preceding ply evaluation is missing', () => {
    const evalHistory = new Map<number, MoveEvaluation>([
      [10, makeEval(-600, '7g7f')], // Ply 9 is missing -> must not synthesize 0 -> -600
    ]);
    const points = extractTopTurningPoints({
      evalHistory,
      totalPlies: 10,
      perspective: 'all',
    });
    expect(points).toEqual([]);
  });

  it('builds valid TacticalQuizCard and TacticsNoteItem from a turning point', () => {
    const evalHistory = new Map<number, MoveEvaluation>([
      [10, makeEval(150, '5e5d', ['5e5d', '5c5d'])],
      [11, makeEval(-450)],
    ]);
    const [pt] = extractTopTurningPoints({
      evalHistory,
      totalPlies: 11,
      perspective: 'sente',
      getMoveText: () => '▲４八銀',
    });
    expect(pt).toBeDefined();

    const sfen = 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 11';
    const card = buildQuizCardFromTurningPoint({
      point: pt!,
      sourceGameId: 'game_42',
      startSfen: sfen,
      title: 'Match#42',
      userCandidateMove: '▲５四歩',
      userNote: 'Attack the head of pawn before opponent consolidates',
      actualMoveUsi: '3i4h',
    });
    expect(card.id).toBe('review_game_42_10');
    expect(card.sideToMove).toBe('b');
    expect(card.bestMove).toBe('5e5d');
    expect(card.pv).toEqual(['5e5d', '5c5d']);
    expect(card.actualMove).toBe('3i4h');
    expect(card.explanation).toContain('▲５四歩');

    const note = buildTacticsNoteFromTurningPoint({
      point: pt!,
      sourceGameId: 'game_42',
      positionSfen: sfen,
      title: 'Match#42 Pivot',
      tag: '5min-review',
      summary: 'Turning point summary',
      userNote: 'Push 5d immediately',
    });
    expect(note.category).toBe('custom');
    expect(note.sfen).toBe(sfen);
    expect(note.moves).toEqual(['5e5d', '5c5d']);
    expect(note.moveComments).toEqual([{ ply: 1, comment: 'Push 5d immediately' }]);
  });
});
