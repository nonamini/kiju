import { describe, expect, it } from 'vitest';
import { Shogi } from 'shogi.js';
import type { MultiPvCandidate } from '../types/shogi';
import type { TacticsNoteItem } from '../types/tacticsNote';
import {
  BUILTIN_AI_SPARRING_PRESETS,
  extractBookMovesFromTactics,
  selectAiSparringMove,
} from './aiSparringPersonality';

const HIRATE =
  'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';

describe('aiSparringPersonality (Issue #24)', () => {
  it('falls back safely to fallbackBestMove when MultiPV candidates are empty', () => {
    const shogi = new Shogi();
    shogi.initializeFromSFENString(HIRATE);

    const kyu = BUILTIN_AI_SPARRING_PRESETS.find((p) => p.id === 'kyu')!;
    const result = selectAiSparringMove({
      shogi,
      sfen: HIRATE,
      ply: 1,
      turnColor: 0,
      profile: kyu,
      candidates: [],
      fallbackBestMove: '7g7f',
      cooldownRemaining: 0,
    });

    expect(result.selectedUsi).toBe('7g7f');
    expect(result.source).toBe('fallback');
  });

  it('forces best move and decrements cooldown while coherence cooldown is active', () => {
    const shogi = new Shogi();
    shogi.initializeFromSFENString(HIRATE);
    const kyu = BUILTIN_AI_SPARRING_PRESETS.find((p) => p.id === 'kyu')!;

    const candidates: MultiPvCandidate[] = [
      { multipv: 1, usi: '7g7f', scoreCp: 80 },
      { multipv: 2, usi: '2g2f', scoreCp: 20 },
    ];

    const result = selectAiSparringMove({
      shogi,
      sfen: HIRATE,
      ply: 5,
      turnColor: 0,
      profile: kyu,
      candidates,
      fallbackBestMove: '7g7f',
      cooldownRemaining: 2,
      rng: () => 0.0, // Would trigger slack if not in cooldown
    });

    expect(result.selectedUsi).toBe('7g7f');
    expect(result.source).toBe('cooldown_best');
    expect(result.nextCooldown).toBe(1);
  });

  it('boosts endgame precision by zeroing inaccuracy on mate and decaying after endgameBoostPly', () => {
    const shogi = new Shogi();
    shogi.initializeFromSFENString(HIRATE);
    const kyu = BUILTIN_AI_SPARRING_PRESETS.find((p) => p.id === 'kyu')!;

    const mateResult = selectAiSparringMove({
      shogi,
      sfen: HIRATE,
      ply: 85,
      turnColor: 0,
      profile: kyu,
      candidates: [
        { multipv: 1, usi: '7g7f', scoreCp: 30000, isMate: true, matePly: 3 },
        { multipv: 2, usi: '2g2f', scoreCp: 200 },
      ],
      fallbackBestMove: '7g7f',
      cooldownRemaining: 0,
      rng: () => 0.0,
    });
    expect(mateResult.effectiveInaccuracyRate).toBe(0);
    expect(mateResult.selectedUsi).toBe('7g7f');

    const lateResult = selectAiSparringMove({
      shogi,
      sfen: HIRATE,
      ply: 110, // endgameBoostPly(70) + 40 -> 85% suppression
      turnColor: 0,
      profile: kyu,
      candidates: [
        { multipv: 1, usi: '7g7f', scoreCp: 100 },
        { multipv: 2, usi: '2g2f', scoreCp: 20 },
      ],
      fallbackBestMove: '7g7f',
      cooldownRemaining: 0,
      rng: () => 0.99,
    });
    expect(lateResult.effectiveInaccuracyRate).toBeCloseTo(kyu.inaccuracyRate * 0.15, 5);
  });

  it('selects assigned opening book move within bookMaxCpLoss and rejects blunders beyond threshold', () => {
    const shogi = new Shogi();
    shogi.initializeFromSFENString(HIRATE);
    const kyu = BUILTIN_AI_SPARRING_PRESETS.find((p) => p.id === 'kyu')!;

    const sampleTactic: TacticsNoteItem = {
      id: 't_test',
      title: 'Test Opening',
      category: 'attacks',
      tag: '振り飛車',
      summary: 'Test opening summary',
      moves: ['7g7f', '8c8d', '2h6h'],
    };

    const bookAtStart = extractBookMovesFromTactics(HIRATE, ['t_test'], [sampleTactic]);
    expect(bookAtStart).toEqual(['7g7f']);

    // Within bookMaxCpLoss (180): 2g2f is 60cp behind 7g7f -> adopted as 'book'
    const accepted = selectAiSparringMove({
      shogi,
      sfen: HIRATE,
      ply: 1,
      turnColor: 0,
      profile: kyu,
      candidates: [
        { multipv: 1, usi: '7g7f', scoreCp: 100 },
        { multipv: 2, usi: '2g2f', scoreCp: 40 },
      ],
      fallbackBestMove: '7g7f',
      cooldownRemaining: 0,
      bookMoves: ['2g2f'],
    });
    expect(accepted.selectedUsi).toBe('2g2f');
    expect(accepted.source).toBe('book');

    // Beyond bookMaxCpLoss (180): 2g2f is 400cp behind -> safety guard rejects it
    const rejected = selectAiSparringMove({
      shogi,
      sfen: HIRATE,
      ply: 1,
      turnColor: 0,
      profile: kyu,
      candidates: [
        { multipv: 1, usi: '7g7f', scoreCp: 300 },
        { multipv: 2, usi: '2g2f', scoreCp: -100 },
      ],
      fallbackBestMove: '7g7f',
      cooldownRemaining: 0,
      bookMoves: ['2g2f'],
      rng: () => 0.99,
    });
    expect(rejected.selectedUsi).toBe('7g7f');
    expect(rejected.source).toBe('best');
  });

  it('prefers Rook swing in opening when furibisha formation style is active', () => {
    const shogi = new Shogi();
    shogi.initializeFromSFENString(
      'lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3'
    );
    const furi = BUILTIN_AI_SPARRING_PRESETS.find(
      (p) => p.id === 'furibisha_positional'
    )!;

    const result = selectAiSparringMove({
      shogi,
      sfen: shogi.toSFENString(),
      ply: 3,
      turnColor: 0,
      profile: furi,
      candidates: [
        { multipv: 1, usi: '2g2f', scoreCp: 50 },
        { multipv: 2, usi: '2h6h', scoreCp: 40 }, // Only 10cp lower, strong furibisha bonus
      ],
      fallbackBestMove: '2g2f',
      cooldownRemaining: 0,
      rng: () => 0.99,
    });

    expect(result.selectedUsi).toBe('2h6h');
  });
});
