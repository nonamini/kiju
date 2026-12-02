import { beforeEach, describe, expect, it } from 'vitest';
import { getSafeStorage } from '../utils/matchHistoryStorage';
import {
  createInitialMatchSessionState,
  matchSessionReducer,
} from './useMatchSession';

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
});
