import { describe, expect, it } from 'vitest';
import { normalizeComparableDate } from './kifuLibraryFilter';

describe('normalizeComparableDate', () => {
  it('pads unpadded month/day and normalizes slashes to hyphens', () => {
    expect(normalizeComparableDate('2026/12/9')).toBe('2026-12-09');
    expect(normalizeComparableDate('2026/1/5')).toBe('2026-01-05');
    expect(normalizeComparableDate('2026-12-16T10:00:00Z')).toBe('2026-12-16');
    expect(
      normalizeComparableDate('2026/12/9') < normalizeComparableDate('2026/12/16')
    ).toBe(true);
  });
});
