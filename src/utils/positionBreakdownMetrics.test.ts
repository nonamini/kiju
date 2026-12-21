import { describe, it, expect } from 'vitest';
import { computePositionBreakdown } from './positionBreakdownMetrics';

const INITIAL_SFEN =
  'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';

describe('positionBreakdownMetrics', () => {
  it('returns symmetric 50/50 balances on initial Hirate position', () => {
    const res = computePositionBreakdown(INITIAL_SFEN);
    expect(res.material.diff).toBe(0);
    expect(res.material.sentePct).toBe(50);
    expect(res.kingSafety.diff).toBe(0);
    expect(res.kingSafety.sentePct).toBe(50);
    expect(res.majorActivity.diff).toBe(0);
    expect(res.majorActivity.sentePct).toBe(50);
  });

  it('reflects material advantage in hand', () => {
    // Sente has an extra Rook in hand
    const sfen = '4k4/9/9/9/9/9/9/9/4K4 b R 1';
    const res = computePositionBreakdown(sfen);
    expect(res.material.diff).toBe(10);
    expect(res.material.sentePct).toBe(100);
  });

  it('reflects king safety advantage when castled vs bare king', () => {
    // Sente Mino vs bare Gote King
    const sfen = '4k4/9/9/9/9/9/9/6SK1/5G3 b - 1';
    const res = computePositionBreakdown(sfen);
    expect(res.kingSafety.sente).toBeGreaterThan(res.kingSafety.gote);
    expect(res.kingSafety.diff).toBeGreaterThan(0);
  });

  it('reflects major piece activity for promoted Dragon in enemy camp', () => {
    const sfen = '4k4/2+R6/9/9/9/9/9/9/4K4 b - 1';
    const res = computePositionBreakdown(sfen);
    expect(res.majorActivity.sente).toBeGreaterThan(0);
    expect(res.majorActivity.gote).toBe(0);
  });
});
