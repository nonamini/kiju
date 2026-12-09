import { describe, it, expect } from 'vitest';
import { pickHighlightTraceWindow } from './highlightTracePicker';
import type { MoveEvaluation } from '../types/shogi';

function makeEval(scoreCp: number): MoveEvaluation {
  return { scoreCp, depth: 10, evaluatedAt: '2026-12-09T00:00:00Z' };
}

describe('pickHighlightTraceWindow', () => {
  it('picks the largest evaluation swing ply and returns a 3-ply window', () => {
    const map = new Map<number, MoveEvaluation>([
      [0, makeEval(0)],
      [1, makeEval(30)],
      [2, makeEval(50)],
      [3, makeEval(420)],
      [4, makeEval(400)],
      [5, makeEval(410)],
    ]);

    const res = pickHighlightTraceWindow(map, 5, 3);
    expect(res).toEqual({
      startPly: 2,
      endPly: 5,
      peakPly: 3,
      swingCp: 370,
    });
  });

  it('clamps endPly to totalPlies', () => {
    const map = new Map<number, MoveEvaluation>([
      [3, makeEval(0)],
      [4, makeEval(300)],
    ]);

    const res = pickHighlightTraceWindow(map, 4, 3);
    expect(res).toEqual({
      startPly: 3,
      endPly: 4,
      peakPly: 4,
      swingCp: 300,
    });
  });

  it('returns null when evalHistory is empty or flat (< 100cp swing)', () => {
    const empty = new Map<number, MoveEvaluation>();
    expect(pickHighlightTraceWindow(empty, 10)).toBeNull();

    const flat = new Map<number, MoveEvaluation>([
      [0, makeEval(0)],
      [1, makeEval(40)],
      [2, makeEval(80)],
    ]);
    expect(pickHighlightTraceWindow(flat, 2)).toBeNull();
  });
});
