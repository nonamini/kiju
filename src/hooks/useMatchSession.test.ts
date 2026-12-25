import { beforeEach, describe, expect, it } from 'vitest';
import { getSafeStorage } from '../utils/matchHistoryStorage';
import {
  computeClockTick,
  createInitialMatchSessionState,
  matchSessionReducer,
  resolveActiveSideSparringProfile,
  resolveTickingTurn,
} from './useMatchSession';
import { BUILTIN_AI_SPARRING_PRESETS } from '../utils/aiSparringPersonality';

describe('useMatchSession reducer and initial state', () => {
  beforeEach(() => {
    getSafeStorage().removeItem('joseki_custom_sente_name');
    getSafeStorage().removeItem('joseki_custom_gote_name');
  });

  it('creates initial state reading persisted player names from storage', () => {
    getSafeStorage().setItem('joseki_custom_sente_name', 'SentePlayer');
    getSafeStorage().setItem('joseki_custom_gote_name', 'GotePlayer');

    const initial = createInitialMatchSessionState();
    expect(initial.isMatchActive).toBe(false);
    expect(initial.matchSentePlayer).toBe('human');
    expect(initial.matchGotePlayer).toBe('fairy-stockfish');
    expect(initial.customSenteName).toBe('SentePlayer');
    expect(initial.customGoteName).toBe('GotePlayer');
    expect(initial.hintLimit).toBe(3);
    expect(initial.startWithZenMode).toBe(true);
    expect(initial.clockSwitchMode).toBe('auto');
  });

  it('handles SET_FIELD with direct value and functional updater', () => {
    let state = createInitialMatchSessionState();
    state = matchSessionReducer(state, {
      type: 'SET_FIELD',
      field: 'senteRemainingSec',
      value: 180,
    });
    expect(state.senteRemainingSec).toBe(180);

    state = matchSessionReducer(state, {
      type: 'SET_FIELD',
      field: 'senteRemainingSec',
      value: (prev) => prev - 1,
    });
    expect(state.senteRemainingSec).toBe(179);

    // No-op update returns the same object reference
    const sameRef = matchSessionReducer(state, {
      type: 'SET_FIELD',
      field: 'senteRemainingSec',
      value: 179,
    });
    expect(sameRef).toBe(state);
  });

  it('handles PATCH_STATE and HYDRATE_SESSION atomically', () => {
    let state = createInitialMatchSessionState();
    state = matchSessionReducer(state, {
      type: 'PATCH_STATE',
      patch: {
        baseTimeMin: 10,
        byoyomiSec: 30,
        isMatchActive: true,
      },
    });
    expect(state.baseTimeMin).toBe(10);
    expect(state.byoyomiSec).toBe(30);
    expect(state.isMatchActive).toBe(true);

    state = matchSessionReducer(state, {
      type: 'HYDRATE_SESSION',
      snapshot: {
        senteRemainingSec: 420,
        goteRemainingSec: 510,
        matchMovesList: [{ ply: 1, moveText: '▲7六歩' }],
      },
    });
    expect(state.senteRemainingSec).toBe(420);
    expect(state.goteRemainingSec).toBe(510);
    expect(state.matchMovesList).toEqual([{ ply: 1, moveText: '▲7六歩' }]);
  });

  it('handles RESET_SESSION while preserving user match preferences', () => {
    let state = createInitialMatchSessionState();
    state = matchSessionReducer(state, {
      type: 'PATCH_STATE',
      patch: {
        isMatchActive: true,
        baseTimeMin: 10,
        matchSentePlayer: 'human',
        matchGotePlayer: 'human',
        hintLimit: 5,
        hintsUsedCount: 2,
        senteRemainingSec: 300,
        matchResult: 'win',
        isResultModalOpen: true,
        isZenMode: true,
        matchMovesList: [{ ply: 1, moveText: '▲2六歩' }],
        matchSfenHistory: ['sfen-1'],
        p2pPendingUndoPly: 4,
      },
    });

    const reset = matchSessionReducer(state, { type: 'RESET_SESSION' });
    expect(reset.isMatchActive).toBe(false);
    expect(reset.hintsUsedCount).toBe(0);
    expect(reset.senteRemainingSec).toBe(0);
    expect(reset.matchResult).toBeNull();
    expect(reset.isResultModalOpen).toBe(false);
    expect(reset.isZenMode).toBe(false);
    expect(reset.matchMovesList).toEqual([]);
    expect(reset.matchSfenHistory).toEqual([]);
    expect(reset.p2pSession).toBeNull();
    expect(reset.p2pPendingUndoPly).toBeNull();

    // User preferences remain intact
    expect(reset.baseTimeMin).toBe(10);
    expect(reset.matchSentePlayer).toBe('human');
    expect(reset.matchGotePlayer).toBe('human');
    expect(reset.hintLimit).toBe(5);
  });

  it('resolves ticking turn for auto vs manual clock switch mode', () => {
    expect(resolveTickingTurn(0, 'auto', false)).toBe(0);
    expect(resolveTickingTurn(0, 'auto', true)).toBe(0);
    expect(resolveTickingTurn(1, 'manual', false)).toBe(1);
    expect(resolveTickingTurn(1, 'manual', true)).toBe(0);
    expect(resolveTickingTurn(0, 'manual', true)).toBe(1);
  });

  it('computes clock ticks for unlimited, countdown, sudden death, byoyomi, and handicap', () => {
    const base = createInitialMatchSessionState();

    // Unlimited baseTimeMin === 0 is a no-op
    const unlimitedRes = computeClockTick(base, 0);
    expect(unlimitedRes.nextState).toBe(base);
    expect(unlimitedRes.timedOutOutcome).toBeNull();

    // Normal countdown for Sente
    const activeState = matchSessionReducer(base, {
      type: 'PATCH_STATE',
      patch: {
        isMatchActive: true,
        baseTimeMin: 3,
        senteRemainingSec: 10,
        goteRemainingSec: 15,
      },
    });
    const tickSente = computeClockTick(activeState, 0);
    expect(tickSente.nextState.senteRemainingSec).toBe(9);
    expect(tickSente.timedOutOutcome).toBeNull();

    // Sudden death timeout: human Sente loses, AI Gote -> human wins
    const suddenSente = matchSessionReducer(activeState, {
      type: 'PATCH_STATE',
      patch: { senteRemainingSec: 0, byoyomiSec: 0 },
    });
    expect(computeClockTick(suddenSente, 0).timedOutOutcome).toBe('timeout_loss');

    const suddenGote = matchSessionReducer(activeState, {
      type: 'PATCH_STATE',
      patch: { goteRemainingSec: 0, byoyomiSec: 0 },
    });
    expect(computeClockTick(suddenGote, 1).timedOutOutcome).toBe('timeout_win');

    // Byoyomi countdown & expiration
    const byoCounting = matchSessionReducer(base, {
      type: 'PATCH_STATE',
      patch: {
        isMatchActive: true,
        baseTimeMin: 10,
        byoyomiSec: 30,
        senteRemainingSec: 0,
        senteByoyomiRemaining: 5,
      },
    });
    const byoTick = computeClockTick(byoCounting, 0);
    expect(byoTick.nextState.senteByoyomiRemaining).toBe(4);
    expect(byoTick.timedOutOutcome).toBeNull();

    const byoExpire = matchSessionReducer(byoCounting, {
      type: 'PATCH_STATE',
      patch: { senteByoyomiRemaining: 1 },
    });
    const expiredTick = computeClockTick(byoExpire, 0);
    expect(expiredTick.nextState.senteByoyomiRemaining).toBe(0);
    expect(expiredTick.timedOutOutcome).toBe('timeout_loss');

    // Handicap Gote time control uses goteBaseTimeMin / goteByoyomiSec
    const handicap = matchSessionReducer(base, {
      type: 'PATCH_STATE',
      patch: {
        isMatchActive: true,
        isHandicapTime: true,
        baseTimeMin: 10,
        goteBaseTimeMin: 5,
        goteByoyomiSec: 10,
        goteRemainingSec: 0,
        goteByoyomiRemaining: 3,
      },
    });
    const handicapTick = computeClockTick(handicap, 1);
    expect(handicapTick.nextState.goteByoyomiRemaining).toBe(2);
    expect(handicapTick.timedOutOutcome).toBeNull();
  });

  it('handles APPLY_FISCHER_INCREMENT for Sente, Gote handicap, and inactive match', () => {
    let state = matchSessionReducer(createInitialMatchSessionState(), {
      type: 'PATCH_STATE',
      patch: {
        isMatchActive: true,
        baseTimeMin: 5,
        byoyomiSec: 10,
        fischerSec: 5,
        senteRemainingSec: 120,
        senteByoyomiRemaining: 3,
        isHandicapTime: true,
        goteBaseTimeMin: 3,
        goteByoyomiSec: 30,
        goteFischerSec: 10,
        goteRemainingSec: 60,
        goteByoyomiRemaining: 7,
      },
    });

    state = matchSessionReducer(state, {
      type: 'APPLY_FISCHER_INCREMENT',
      turnJustMoved: 0,
    });
    expect(state.senteRemainingSec).toBe(125);
    expect(state.senteByoyomiRemaining).toBe(10);

    state = matchSessionReducer(state, {
      type: 'APPLY_FISCHER_INCREMENT',
      turnJustMoved: 1,
    });
    expect(state.goteRemainingSec).toBe(70);
    expect(state.goteByoyomiRemaining).toBe(30);
  });

  it('supports pure per-move (1-move N sec: baseTimeMin === 0 && byoyomiSec > 0) countdown, timeout, and reset', () => {
    const base = createInitialMatchSessionState();
    let state = matchSessionReducer(base, {
      type: 'PATCH_STATE',
      patch: {
        isMatchActive: true,
        baseTimeMin: 0,
        byoyomiSec: 10,
        senteRemainingSec: 0,
        senteByoyomiRemaining: 10,
        goteRemainingSec: 0,
        goteByoyomiRemaining: 10,
      },
    });

    const tick1 = computeClockTick(state, 0);
    expect(tick1.nextState.senteByoyomiRemaining).toBe(9);
    expect(tick1.timedOutOutcome).toBeNull();

    // Reset byoyomi back to 10s after move
    const afterMove = matchSessionReducer(tick1.nextState, {
      type: 'APPLY_FISCHER_INCREMENT',
      turnJustMoved: 0,
    });
    expect(afterMove.senteByoyomiRemaining).toBe(10);

    // Timeout at 1 -> 0
    const aboutToExpire = matchSessionReducer(state, {
      type: 'PATCH_STATE',
      patch: { senteByoyomiRemaining: 1 },
    });
    const expired = computeClockTick(aboutToExpire, 0);
    expect(expired.nextState.senteByoyomiRemaining).toBe(0);
    expect(expired.timedOutOutcome).toBe('timeout_loss');
  });

  it('resolves independent Sente and Gote sparring profiles in AI-vs-AI and primary profile in Human-vs-AI', () => {
    const senteProf = BUILTIN_AI_SPARRING_PRESETS[0]!;
    const goteProf = BUILTIN_AI_SPARRING_PRESETS[1]!;

    expect(
      resolveActiveSideSparringProfile('human', 'fairy-stockfish', 1, senteProf, goteProf)
    ).toBe(senteProf);
    expect(
      resolveActiveSideSparringProfile('denno-kiju-type0', 'human', 0, senteProf, goteProf)
    ).toBe(senteProf);
    expect(
      resolveActiveSideSparringProfile(
        'denno-kiju-type0',
        'fairy-stockfish',
        0,
        senteProf,
        goteProf
      )
    ).toBe(senteProf);
    expect(
      resolveActiveSideSparringProfile(
        'denno-kiju-type0',
        'fairy-stockfish',
        1,
        senteProf,
        goteProf
      )
    ).toBe(goteProf);
  });
});
