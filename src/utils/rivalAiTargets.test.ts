import { describe, it, expect, beforeEach } from 'vitest';
import { createShogiFromSfen } from './shogiJsHelper';
import { getSafeStorage } from './matchHistoryStorage';
import {
  RIVAL_CONQUEST_STORAGE_KEY,
  getRivalConquestSummary,
  getRivalSignatureBookMoves,
  isRivalAiProfileId,
  loadRivalConquests,
  recordRivalMatchResult,
} from './rivalAiTargets';

describe('rivalAiTargets', () => {
  beforeEach(() => {
    getSafeStorage().removeItem(RIVAL_CONQUEST_STORAGE_KEY);
  });

  it('recognizes rival profile IDs', () => {
    expect(isRivalAiProfileId('rival_bogin')).toBe(true);
    expect(isRivalAiProfileId('full_strength')).toBe(false);
  });

  it('records wins and losses and marks conquered at targetWins', () => {
    expect(loadRivalConquests()).toEqual({});

    recordRivalMatchResult('rival_bogin', false);
    expect(loadRivalConquests().rival_bogin?.losses).toBe(1);
    expect(loadRivalConquests().rival_bogin?.conqueredAt).toBeUndefined();

    recordRivalMatchResult('rival_bogin', true);
    recordRivalMatchResult('rival_bogin', true);
    expect(loadRivalConquests().rival_bogin?.wins).toBe(2);
    expect(loadRivalConquests().rival_bogin?.conqueredAt).toBeUndefined();

    const third = recordRivalMatchResult('rival_bogin', true);
    expect(third.wins).toBe(3);
    expect(third.conqueredAt).toBeDefined();

    const summary = getRivalConquestSummary(loadRivalConquests());
    expect(summary).toEqual({ totalRivals: 4, conqueredCount: 1 });
  });

  it('returns signature opening book moves for rival AIs', () => {
    const senteStart = createShogiFromSfen();
    expect(getRivalSignatureBookMoves('rival_bogin', senteStart, 0)).toContain('2g2f');

    const goteTurn = createShogiFromSfen(
      'lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w - 2'
    );
    expect(getRivalSignatureBookMoves('rival_bogin', goteTurn, 1)).toContain('8c8d');
  });
});
