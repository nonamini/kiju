import { describe, expect, it } from 'vitest';
import { shouldAutoSaveFinishedMatch } from './appSettingsStorage';

describe('shouldAutoSaveFinishedMatch', () => {
  it('returns false when mode is manual regardless of ply count', () => {
    expect(shouldAutoSaveFinishedMatch(0, 'manual', 0)).toBe(false);
    expect(shouldAutoSaveFinishedMatch(120, 'manual', 4)).toBe(false);
  });

  it('enforces minimum ply threshold when mode is always', () => {
    expect(shouldAutoSaveFinishedMatch(0, 'always', 0)).toBe(true);
    expect(shouldAutoSaveFinishedMatch(3, 'always', 4)).toBe(false);
    expect(shouldAutoSaveFinishedMatch(4, 'always', 4)).toBe(true);
    expect(shouldAutoSaveFinishedMatch(9, 'always', 10)).toBe(false);
    expect(shouldAutoSaveFinishedMatch(10, 'always', 10)).toBe(true);
  });
});
