import { describe, it, expect } from 'vitest';
import {
  createShogiFromSfen,
  applyUsiMoveToShogi,
  applyUsiMovesToShogi,
  formatUsiMoveOnShogi,
} from './shogiJsHelper';

describe('shogiJsHelper', () => {
  it('initializes from hirate SFEN by default', () => {
    const shogi = createShogiFromSfen();
    expect(shogi.turn).toBe(0);
    expect(shogi.get(7, 7)?.kind).toBe('FU');
  });

  it('applies sequential USI moves and formats next move in Japanese', () => {
    const shogi = applyUsiMovesToShogi('', ['7g7f', '8c8d']);
    expect(shogi.turn).toBe(0);
    expect(shogi.get(7, 6)?.kind).toBe('FU');
    expect(shogi.get(8, 4)?.kind).toBe('FU');
    expect(formatUsiMoveOnShogi(shogi, '2g2f')).toBe('▲２六歩');
  });

  it('handles promotion and drop moves', () => {
    const shogi = createShogiFromSfen(
      '4k4/9/4G4/9/9/9/9/9/4K4 b P 1'
    );
    expect(applyUsiMoveToShogi(shogi, 'P*5e')).toBe(true);
    expect(shogi.get(5, 5)?.kind).toBe('FU');
  });

  it('ignores spurious + promotion outside the promotion zone', () => {
    const shogi = createShogiFromSfen();
    expect(applyUsiMoveToShogi(shogi, '7g7f+')).toBe(true);
    expect(shogi.get(7, 6)?.kind).toBe('FU');
  });
});
