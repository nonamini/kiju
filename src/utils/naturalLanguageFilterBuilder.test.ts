import { describe, it, expect } from 'vitest';
import { validateAndNormalizeFilterPatch } from './naturalLanguageFilterBuilder';

describe('naturalLanguageFilterBuilder', () => {
  it('accepts valid KifuLibraryFilterState fields', () => {
    const patch = validateAndNormalizeFilterPatch({
      query: '角換わり',
      gameKind: 'self',
      winner: 'gote',
      analysisStatus: 'analyzed',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      favoriteOnly: true,
    });
    expect(patch).toEqual({
      query: '角換わり',
      gameKind: 'self',
      winner: 'gote',
      analysisStatus: 'analyzed',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      favoriteOnly: true,
    });
  });

  it('strips invalid enum values, bad dates, and unknown keys', () => {
    const patch = validateAndNormalizeFilterPatch({
      gameKind: 'hallucinated_kind',
      winner: 'invalid_winner',
      dateFrom: 'last month',
      unknownField: 123,
      favoriteOnly: 'yes',
    });
    expect(patch).toEqual({});
  });

  it('handles non-object inputs safely', () => {
    expect(validateAndNormalizeFilterPatch(null)).toEqual({});
    expect(validateAndNormalizeFilterPatch(['a'])).toEqual({});
  });
});
