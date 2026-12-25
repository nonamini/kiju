import { describe, expect, it } from 'vitest';
import { computeFormattedClockReading } from './MatchClockTimeText';

describe('computeFormattedClockReading', () => {
  it('shows AI thinking 0.00s countdown in Unlimited mode only while AI is thinking', () => {
    const aiThinking = { side: 1 as const, startedAtMs: 1000, budgetMs: 1000 };

    const active = computeFormattedClockReading({
      side: 1,
      isActiveTickingSide: true,
      isMatchEnded: false,
      baseTimeMin: 0,
      byoyomiSec: 0,
      remainingSec: 0,
      byoyomiRemainingSec: 0,
      tickAnchorMs: 1000,
      nowMs: 1360,
      aiThinking,
    });
    expect(active.hasDisplay).toBe(true);
    expect(active.isSubSecond).toBe(true);
    expect(active.isAiBudgetOnly).toBe(true);
    expect(active.text).toBe('0.64s');

    const clamped = computeFormattedClockReading({
      side: 1,
      isActiveTickingSide: true,
      isMatchEnded: false,
      baseTimeMin: 0,
      byoyomiSec: 0,
      remainingSec: 0,
      byoyomiRemainingSec: 0,
      tickAnchorMs: 1000,
      nowMs: 2500,
      aiThinking,
    });
    expect(clamped.text).toBe('0.00s');

    const idleSide = computeFormattedClockReading({
      side: 0,
      isActiveTickingSide: false,
      isMatchEnded: false,
      baseTimeMin: 0,
      byoyomiSec: 0,
      remainingSec: 0,
      byoyomiRemainingSec: 0,
      tickAnchorMs: 1000,
      nowMs: 1360,
      aiThinking,
    });
    expect(idleSide.hasDisplay).toBe(false);
    expect(idleSide.text).toBe('--:--');
  });

  it('interpolates pure per-move (1-move N sec) 0.00s when active and shows exact .00s when paused', () => {
    const active = computeFormattedClockReading({
      side: 0,
      isActiveTickingSide: true,
      isMatchEnded: false,
      baseTimeMin: 0,
      byoyomiSec: 10,
      remainingSec: 0,
      byoyomiRemainingSec: 10,
      tickAnchorMs: 5000,
      nowMs: 5420,
      aiThinking: null,
    });
    expect(active.hasDisplay).toBe(true);
    expect(active.isSubSecond).toBe(true);
    expect(active.text).toBe('9.58s');

    const paused = computeFormattedClockReading({
      side: 1,
      isActiveTickingSide: false,
      isMatchEnded: false,
      baseTimeMin: 0,
      byoyomiSec: 10,
      remainingSec: 0,
      byoyomiRemainingSec: 10,
      tickAnchorMs: 5000,
      nowMs: 5420,
      aiThinking: null,
    });
    expect(paused.text).toBe('10.00s');
  });

  it('formats main time > 10s as M:SS with optional AI budget sub-text, and <= 10s as 0.00s', () => {
    const normal = computeFormattedClockReading({
      side: 1,
      isActiveTickingSide: true,
      isMatchEnded: false,
      baseTimeMin: 10,
      byoyomiSec: 0,
      remainingSec: 125,
      byoyomiRemainingSec: 0,
      tickAnchorMs: 2000,
      nowMs: 2300,
      aiThinking: { side: 1, startedAtMs: 2000, budgetMs: 3000 },
    });
    expect(normal.text).toBe('2:05');
    expect(normal.isSubSecond).toBe(false);
    expect(normal.aiBudgetSubText).toBe('2.70s');

    const finalTen = computeFormattedClockReading({
      side: 0,
      isActiveTickingSide: true,
      isMatchEnded: false,
      baseTimeMin: 3,
      byoyomiSec: 0,
      remainingSec: 8,
      byoyomiRemainingSec: 0,
      tickAnchorMs: 4000,
      nowMs: 4250,
      aiThinking: null,
    });
    expect(finalTen.text).toBe('7.75s');
    expect(finalTen.isSubSecond).toBe(true);
    expect(finalTen.isUrgent).toBe(true);
  });

  it('formats byoyomi after main time hits 0 as 0.00s', () => {
    const byo = computeFormattedClockReading({
      side: 0,
      isActiveTickingSide: true,
      isMatchEnded: false,
      baseTimeMin: 10,
      byoyomiSec: 30,
      remainingSec: 0,
      byoyomiRemainingSec: 30,
      tickAnchorMs: 10000,
      nowMs: 10150,
      aiThinking: null,
    });
    expect(byo.text).toBe('29.85s');
    expect(byo.isSubSecond).toBe(true);
  });
});
