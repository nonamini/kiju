import { describe, expect, it } from 'vitest';
import {
  parseEngineBreakdownLine,
  parseEngineInfoLine,
} from './engineProtocolParser';

describe('parseEngineBreakdownLine', () => {
  const sampleLine =
    'info string breakdown material=120 positional=-30 king_safety=45 attack=80 mobility=25 connectivity=15 uncertainty=64 ease=84';

  it('parses breakdown and preserves sign for Sente (b)', () => {
    const bd = parseEngineBreakdownLine(sampleLine, 'b');
    expect(bd).toEqual({
      material: 120,
      positional: -30,
      kingSafety: 45,
      attack: 80,
      mobility: 25,
      connectivity: 15,
      uncertainty: 64,
      ease: 84,
    });
  });

  it('flips directional components for Gote (w) while keeping uncertainty and ease non-negative', () => {
    const bd = parseEngineBreakdownLine(sampleLine, 'w');
    expect(bd).toEqual({
      material: -120,
      positional: 30,
      kingSafety: -45,
      attack: -80,
      mobility: -25,
      connectivity: -15,
      uncertainty: 64,
      ease: 84,
    });
  });

  it('returns null for non-breakdown info string lines', () => {
    expect(parseEngineBreakdownLine('info string book hit count=3', 'b')).toBeNull();
    expect(parseEngineBreakdownLine('info depth 6 score cp 100 pv 7g7f', 'b')).toBeNull();
  });
});

describe('parseEngineInfoLine', () => {
  it('ignores info string lines', () => {
    expect(
      parseEngineInfoLine(
        'info string breakdown material=120 positional=0 king_safety=0 attack=0 mobility=0 connectivity=0 uncertainty=0 ease=100',
        'b'
      )
    ).toBeNull();
  });
});
