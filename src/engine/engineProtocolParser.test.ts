import { describe, it, expect } from 'vitest';
import { parseEngineBreakdownLine } from './engineProtocolParser';

describe('parseEngineBreakdownLine', () => {
  it('parses legacy breakdown line without conformal interval', () => {
    const res = parseEngineBreakdownLine(
      'info string breakdown material=120 positional=30 king_safety=80 attack=40 mobility=25 connectivity=15 uncertainty=60 ease=85',
      'b'
    );
    expect(res).toEqual({
      material: 120,
      positional: 30,
      kingSafety: 80,
      attack: 40,
      mobility: 25,
      connectivity: 15,
      uncertainty: 60,
      ease: 85,
    });
  });

  it('parses and normalizes conformal ci_lo, ci_hi, and difficulty for Sente and Gote', () => {
    const line =
      'info string breakdown material=100 positional=10 king_safety=20 attack=30 mobility=15 connectivity=5 uncertainty=120 ease=70 ci_lo=40 ci_hi=280 difficulty=30';
    const sente = parseEngineBreakdownLine(line, 'b');
    expect(sente?.ciLo).toBe(40);
    expect(sente?.ciHi).toBe(280);
    expect(sente?.difficulty).toBe(30);

    const gote = parseEngineBreakdownLine(line, 'w');
    expect(gote?.ciLo).toBe(-280);
    expect(gote?.ciHi).toBe(-40);
    expect(gote?.difficulty).toBe(30);
  });
});
