import { describe, it, expect, beforeEach } from 'vitest';
import { getSafeStorage } from './matchHistoryStorage';
import {
  RIVAL_CONQUEST_STORAGE_KEY,
  getRivalConquestSummary,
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
});
