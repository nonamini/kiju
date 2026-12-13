import { describe, it, expect } from 'vitest';
import {
  buildTacticsSfenIndex,
  findMatchingTacticsBySfen,
} from './tacticsSfenMatcher';
import type { TacticsNoteItem } from '../types/tacticsNote';

function makeTactic(id: string, title: string, sfen?: string): TacticsNoteItem {
  return {
    id,
    category: 'custom',
    title,
    tag: 'test',
    summary: `Summary for ${title}`,
    sfen,
  };
}

describe('tacticsSfenMatcher', () => {
  const targetSfen =
    'lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2';

  it('matches tactic by SFEN ignoring move number suffix', () => {
    const index = buildTacticsSfenIndex([
      makeTactic('t1', '7六歩戦法', targetSfen),
    ]);
    const samePosDifferentPly =
      'lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 10';
    const matches = findMatchingTacticsBySfen(index, samePosDifferentPly);
    expect(matches).toHaveLength(1);
    expect(matches[0]?.id).toBe('t1');
  });

  it('ignores initial hirate SFEN', () => {
    const hirate =
      'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';
    const index = buildTacticsSfenIndex([makeTactic('t0', 'Init', hirate)]);
    expect(findMatchingTacticsBySfen(index, hirate)).toEqual([]);
  });

  it('returns empty array when no tactic matches', () => {
    const index = buildTacticsSfenIndex([makeTactic('t1', '7六歩', targetSfen)]);
    expect(
      findMatchingTacticsBySfen(
        index,
        'lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w - 2'
      )
    ).toEqual([]);
  });
});
