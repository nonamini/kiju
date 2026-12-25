/**
 * Unified Match Session Hook (Phase C' #84).
 * Consolidates participant config, time controls, live clocks, hints, Zen mode,
 * P2P match state, and match history/outcome under a typed useReducer state model
 * ready for persistence and reload recovery in future milestones.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 * Follows Rule 2: strict TypeScript, zero `any`.
 */

import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { StudioBoardSquare } from '../components/board/StudioShogiBoardView';
import { StudioMatchOutcome } from '../components/kifu/StudioMatchResultModal';
import { P2pConnectedSession } from '../components/sparring/P2pMatchModal';
import { EngineId } from '../engine/engineConfig';
import {
  AiSparringProfile,
  loadAiSparringProfiles,
  loadSelectedAiSparringProfileId,
  loadSelectedGoteAiSparringProfileId,
  subscribeAiSparringProfilesChange,
} from '../utils/aiSparringPersonality';
import { getSafeStorage } from '../utils/matchHistoryStorage';
import { P2pMatchMessage } from '../utils/p2pMatchEngine';

export interface MatchMoveEntry {
  ply: number;
  moveText: string;
}

export interface MatchSessionState {
  // Participants & start configuration
  isMatchActive: boolean;
  matchSentePlayer: 'human' | EngineId;
  matchGotePlayer: 'human' | EngineId;
  customSenteName: string;
  customGoteName: string;
  matchPlayerSide: 0 | 1;
  matchAiThinkTime: number;
  matchStartOrigin: 'new' | 'resume';

  // Time control configuration
  isHandicapTime: boolean;
  baseTimeMin: number;
  byoyomiSec: number;
  fischerSec: number;
  goteBaseTimeMin: number;
  goteByoyomiSec: number;
  goteFischerSec: number;
  clockSwitchMode: 'auto' | 'manual';
  isWaitingClockPress: boolean;

  // Live clocks (seconds)
  senteRemainingSec: number;
  senteByoyomiRemaining: number;
  goteRemainingSec: number;
  goteByoyomiRemaining: number;

  // Focus mode, hints, results & history
  isZenMode: boolean;
  startWithZenMode: boolean;
  showLiveEvalBar: boolean;
  hintHighlightMove: { from?: StudioBoardSquare; to: StudioBoardSquare } | null;
  hintLimit: number;
  hintsUsedCount: number;
  activeHintMove: string | null;
  matchResult: StudioMatchOutcome | null;
  isResultModalOpen: boolean;
  matchMovesList: MatchMoveEntry[];
  matchSfenHistory: string[];

  // P2P two-device match state
  isP2pModalOpen: boolean;
  p2pSession: P2pConnectedSession | null;
  p2pPendingUndoPly: number | null;
}

export type MatchSessionAction =
  | {
      [K in keyof MatchSessionState]: {
        type: 'SET_FIELD';
        field: K;
        value: React.SetStateAction<MatchSessionState[K]>;
      };
    }[keyof MatchSessionState]
  | { type: 'PATCH_STATE'; patch: Partial<MatchSessionState> }
  | { type: 'HYDRATE_SESSION'; snapshot: Partial<MatchSessionState> }
  | { type: 'APPLY_FISCHER_INCREMENT'; turnJustMoved: 0 | 1 }
  | { type: 'RESET_SESSION' };

function readLocalStorageString(key: string): string {
  try {
    return getSafeStorage().getItem(key) || '';
  } catch {
    return '';
  }
}

/** Creates the initial match session state from persisted player name preferences. */
export function createInitialMatchSessionState(): MatchSessionState {
  return {
    isMatchActive: false,
    matchSentePlayer: 'human',
    matchGotePlayer: 'fairy-stockfish',
    customSenteName: readLocalStorageString('joseki_custom_sente_name'),
    customGoteName: readLocalStorageString('joseki_custom_gote_name'),
    matchPlayerSide: 0,
    matchAiThinkTime: 1000,
    matchStartOrigin: 'new',

    isHandicapTime: false,
    baseTimeMin: 0,
    byoyomiSec: 0,
    fischerSec: 0,
    goteBaseTimeMin: 0,
    goteByoyomiSec: 0,
    goteFischerSec: 0,
    clockSwitchMode: 'auto',
    isWaitingClockPress: false,

    senteRemainingSec: 0,
    senteByoyomiRemaining: 0,
    goteRemainingSec: 0,
    goteByoyomiRemaining: 0,

    isZenMode: false,
    startWithZenMode: true,
    showLiveEvalBar: false,
    hintHighlightMove: null,
    hintLimit: 3,
    hintsUsedCount: 0,
    activeHintMove: null,
    matchResult: null,
    isResultModalOpen: false,
    matchMovesList: [],
    matchSfenHistory: [],

    isP2pModalOpen: false,
    p2pSession: null,
    p2pPendingUndoPly: null,
  };
}

/** Resolves effective time-control parameters for Sente (0) or Gote (1), respecting handicap mode. */
export function resolveSideTimeControl(
  state: MatchSessionState,
  side: 0 | 1
): { baseTimeMin: number; byoyomiSec: number; fischerSec: number } {
  if (side === 0 || !state.isHandicapTime) {
    return {
      baseTimeMin: state.baseTimeMin,
      byoyomiSec: state.byoyomiSec,
      fischerSec: state.fischerSec,
    };
  }
  return {
    baseTimeMin: state.goteBaseTimeMin,
    byoyomiSec: state.goteByoyomiSec,
    fischerSec: state.goteFischerSec,
  };
}

/** Resolves which player's clock should tick down based on auto vs manual clock-press mode. */
export function resolveTickingTurn(
  currentTurn: 0 | 1,
  clockSwitchMode: 'auto' | 'manual',
  isWaitingClockPress: boolean
): 0 | 1 {
  if (clockSwitchMode === 'manual' && isWaitingClockPress) {
    return currentTurn === 0 ? 1 : 0;
  }
  return currentTurn;
}

/** Pure 1-second clock tick transition returning next state and optional timeout outcome. */
export function computeClockTick(
  state: MatchSessionState,
  tickingTurn: 0 | 1
): { nextState: MatchSessionState; timedOutOutcome: 'timeout_win' | 'timeout_loss' | null } {
  const { baseTimeMin: activeBaseMin, byoyomiSec: activeByoyomiSec } =
    resolveSideTimeControl(state, tickingTurn);
  if (activeBaseMin === 0 && activeByoyomiSec === 0) {
    return { nextState: state, timedOutOutcome: null };
  }

  const remKey = tickingTurn === 0 ? 'senteRemainingSec' : 'goteRemainingSec';
  const byoKey = tickingTurn === 0 ? 'senteByoyomiRemaining' : 'goteByoyomiRemaining';
  const prevRem = state[remKey];

  if (prevRem > 0) {
    return {
      nextState: { ...state, [remKey]: prevRem - 1 } as MatchSessionState,
      timedOutOutcome: null,
    };
  }

  const isMyTimeout = state.p2pSession
    ? state.matchPlayerSide === tickingTurn
    : (tickingTurn === 0 ? state.matchSentePlayer : state.matchGotePlayer) === 'human';
  const timeoutOutcome: 'timeout_win' | 'timeout_loss' = isMyTimeout
    ? 'timeout_loss'
    : 'timeout_win';

  if (activeByoyomiSec > 0) {
    const prevByo = state[byoKey];
    if (prevByo <= 1) {
      return {
        nextState: { ...state, [remKey]: 0, [byoKey]: 0 } as MatchSessionState,
        timedOutOutcome: timeoutOutcome,
      };
    }
    return {
      nextState: { ...state, [remKey]: 0, [byoKey]: prevByo - 1 } as MatchSessionState,
      timedOutOutcome: null,
    };
  }

  return {
    nextState: { ...state, [remKey]: 0 } as MatchSessionState,
    timedOutOutcome: timeoutOutcome,
  };
}

/** Pure reducer handling field updates, batched patches, snapshot hydration, and session resets. */
export function matchSessionReducer(
  state: MatchSessionState,
  action: MatchSessionAction
): MatchSessionState {
  switch (action.type) {
    case 'SET_FIELD': {
      const prev = state[action.field];
      const next =
        typeof action.value === 'function'
          ? (action.value as (prevState: typeof prev) => typeof prev)(prev)
          : action.value;
      if (Object.is(prev, next)) {
        return state;
      }
      return { ...state, [action.field]: next } as MatchSessionState;
    }
    case 'PATCH_STATE':
      return { ...state, ...action.patch };
    case 'HYDRATE_SESSION':
      return { ...state, ...action.snapshot };
    case 'APPLY_FISCHER_INCREMENT': {
      const { turnJustMoved } = action;
      const { baseTimeMin: base, byoyomiSec: byo, fischerSec: incSec } =
        resolveSideTimeControl(state, turnJustMoved);
      const remKey = turnJustMoved === 0 ? 'senteRemainingSec' : 'goteRemainingSec';
      const byoKey = turnJustMoved === 0 ? 'senteByoyomiRemaining' : 'goteByoyomiRemaining';
      const nextRem =
        state.isMatchActive && base > 0 && incSec > 0
          ? state[remKey] + incSec
          : state[remKey];
      const nextByo = byo > 0 ? byo : state[byoKey];
      if (nextRem === state[remKey] && nextByo === state[byoKey]) {
        return state;
      }
      return { ...state, [remKey]: nextRem, [byoKey]: nextByo } as MatchSessionState;
    }
    case 'RESET_SESSION':
      return {
        ...state,
        isMatchActive: false,
        isWaitingClockPress: false,
        senteRemainingSec: 0,
        senteByoyomiRemaining: 0,
        goteRemainingSec: 0,
        goteByoyomiRemaining: 0,
        isZenMode: false,
        hintHighlightMove: null,
        hintsUsedCount: 0,
        activeHintMove: null,
        matchResult: null,
        isResultModalOpen: false,
        matchMovesList: [],
        matchSfenHistory: [],
        isP2pModalOpen: false,
        p2pSession: null,
        p2pPendingUndoPly: null,
      };
  }
}

function useFieldSetter<K extends keyof MatchSessionState>(
  dispatch: React.Dispatch<MatchSessionAction>,
  field: K
): React.Dispatch<React.SetStateAction<MatchSessionState[K]>> {
  return useCallback(
    (value: React.SetStateAction<MatchSessionState[K]>) => {
      dispatch({ type: 'SET_FIELD', field, value } as MatchSessionAction);
    },
    [dispatch, field]
  );
}

/**
 * Resolves which sparring profile applies to the active AI turn:
 * in AI-vs-AI, Sente uses senteProfile and Gote uses goteProfile;
 * in Human-vs-AI, the sole AI uses senteProfile.
 */
export function resolveActiveSideSparringProfile(
  matchSentePlayer: 'human' | EngineId,
  matchGotePlayer: 'human' | EngineId,
  turnSide: 0 | 1,
  senteProfile: AiSparringProfile,
  goteProfile: AiSparringProfile
): AiSparringProfile {
  if (matchSentePlayer !== 'human' && matchGotePlayer !== 'human') {
    return turnSide === 0 ? senteProfile : goteProfile;
  }
  return senteProfile;
}

/** React hook managing Studio match session state, sparring presets, and P2P message refs. */
export function useMatchSession() {
  const [state, dispatch] = useReducer(
    matchSessionReducer,
    undefined,
    createInitialMatchSessionState
  );

  const [sparringProfiles, setSparringProfiles] = useState<AiSparringProfile[]>(() =>
    loadAiSparringProfiles()
  );
  const [selectedSparringProfileId, setSelectedSparringProfileId] = useState<string>(() =>
    loadSelectedAiSparringProfileId()
  );
  const [goteSparringProfileId, setGoteSparringProfileId] = useState<string>(() =>
    loadSelectedGoteAiSparringProfileId()
  );
  const aiCooldownRef = useRef<number>(0);
  const goteAiCooldownRef = useRef<number>(0);

  const activeSparringProfile =
    sparringProfiles.find((p) => p.id === selectedSparringProfileId) ??
    sparringProfiles[0]!;
  const goteSparringProfile =
    sparringProfiles.find((p) => p.id === goteSparringProfileId) ??
    activeSparringProfile;

  useEffect(() => {
    return subscribeAiSparringProfilesChange(() => {
      setSparringProfiles(loadAiSparringProfiles());
      setSelectedSparringProfileId(loadSelectedAiSparringProfileId());
      setGoteSparringProfileId(loadSelectedGoteAiSparringProfileId());
    });
  }, []);

  const p2pSessionRef = useRef<P2pConnectedSession | null>(null);
  p2pSessionRef.current = state.p2pSession;
  const p2pOnMessageRef = useRef<(msg: P2pMatchMessage) => void>(() => {});

  const applyFischerIncrement = useCallback((turnJustMoved: 0 | 1) => {
    dispatch({ type: 'APPLY_FISCHER_INCREMENT', turnJustMoved });
  }, []);

  const resetSession = useCallback(() => {
    dispatch({ type: 'RESET_SESSION' });
  }, []);

  return {
    ...state,
    dispatch,
    applyFischerIncrement,
    resetSession,

    // Sparring presets & runtime refs
    sparringProfiles,
    selectedSparringProfileId,
    setSelectedSparringProfileId,
    activeSparringProfile,
    goteSparringProfileId,
    setGoteSparringProfileId,
    goteSparringProfile,
    aiCooldownRef,
    goteAiCooldownRef,
    p2pSessionRef,
    p2pOnMessageRef,

    // Stable field setters compatible with React.Dispatch<React.SetStateAction<T>>
    setIsMatchActive: useFieldSetter(dispatch, 'isMatchActive'),
    setMatchSentePlayer: useFieldSetter(dispatch, 'matchSentePlayer'),
    setMatchGotePlayer: useFieldSetter(dispatch, 'matchGotePlayer'),
    setCustomSenteName: useFieldSetter(dispatch, 'customSenteName'),
    setCustomGoteName: useFieldSetter(dispatch, 'customGoteName'),
    setMatchPlayerSide: useFieldSetter(dispatch, 'matchPlayerSide'),
    setMatchAiThinkTime: useFieldSetter(dispatch, 'matchAiThinkTime'),
    setMatchStartOrigin: useFieldSetter(dispatch, 'matchStartOrigin'),
    setIsHandicapTime: useFieldSetter(dispatch, 'isHandicapTime'),
    setBaseTimeMin: useFieldSetter(dispatch, 'baseTimeMin'),
    setByoyomiSec: useFieldSetter(dispatch, 'byoyomiSec'),
    setFischerSec: useFieldSetter(dispatch, 'fischerSec'),
    setGoteBaseTimeMin: useFieldSetter(dispatch, 'goteBaseTimeMin'),
    setGoteByoyomiSec: useFieldSetter(dispatch, 'goteByoyomiSec'),
    setGoteFischerSec: useFieldSetter(dispatch, 'goteFischerSec'),
    setClockSwitchMode: useFieldSetter(dispatch, 'clockSwitchMode'),
    setIsWaitingClockPress: useFieldSetter(dispatch, 'isWaitingClockPress'),
    setSenteRemainingSec: useFieldSetter(dispatch, 'senteRemainingSec'),
    setSenteByoyomiRemaining: useFieldSetter(dispatch, 'senteByoyomiRemaining'),
    setGoteRemainingSec: useFieldSetter(dispatch, 'goteRemainingSec'),
    setGoteByoyomiRemaining: useFieldSetter(dispatch, 'goteByoyomiRemaining'),
    setIsZenMode: useFieldSetter(dispatch, 'isZenMode'),
    setStartWithZenMode: useFieldSetter(dispatch, 'startWithZenMode'),
    setShowLiveEvalBar: useFieldSetter(dispatch, 'showLiveEvalBar'),
    setHintHighlightMove: useFieldSetter(dispatch, 'hintHighlightMove'),
    setHintLimit: useFieldSetter(dispatch, 'hintLimit'),
    setHintsUsedCount: useFieldSetter(dispatch, 'hintsUsedCount'),
    setActiveHintMove: useFieldSetter(dispatch, 'activeHintMove'),
    setMatchResult: useFieldSetter(dispatch, 'matchResult'),
    setIsResultModalOpen: useFieldSetter(dispatch, 'isResultModalOpen'),
    setMatchMovesList: useFieldSetter(dispatch, 'matchMovesList'),
    setMatchSfenHistory: useFieldSetter(dispatch, 'matchSfenHistory'),
    setIsP2pModalOpen: useFieldSetter(dispatch, 'isP2pModalOpen'),
    setP2pSession: useFieldSetter(dispatch, 'p2pSession'),
    setP2pPendingUndoPly: useFieldSetter(dispatch, 'p2pPendingUndoPly'),
  };
}

export type UseMatchSessionReturn = ReturnType<typeof useMatchSession>;

export interface UseMatchClockOptions {
  isRouteActive: boolean;
  currentTurn: 0 | 1;
  onTimeout: (outcome: 'timeout_win' | 'timeout_loss') => void;
}

/** Runs the 1-second match countdown timer with auto/manual switch, byoyomi, and timeout detection. */
export function useMatchClock(
  session: UseMatchSessionReturn,
  { isRouteActive, currentTurn, onTimeout }: UseMatchClockOptions
): void {
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;

  const latestSessionRef = useRef(session);
  latestSessionRef.current = session;

  useEffect(() => {
    if (!isRouteActive || !session.isMatchActive || session.matchResult !== null) {
      return;
    }

    const tickingTurn = resolveTickingTurn(
      currentTurn,
      session.clockSwitchMode,
      session.isWaitingClockPress
    );
    const { baseTimeMin: activeBaseMin, byoyomiSec: activeByoyomiSec } =
      resolveSideTimeControl(latestSessionRef.current, tickingTurn);
    if (activeBaseMin === 0 && activeByoyomiSec === 0) {
      return;
    }

    let hasTimedOut = false;
    const timer = setInterval(() => {
      if (hasTimedOut) return;
      const { nextState, timedOutOutcome } = computeClockTick(
        latestSessionRef.current,
        tickingTurn
      );
      if (nextState !== latestSessionRef.current) {
        latestSessionRef.current = { ...latestSessionRef.current, ...nextState };
        session.dispatch({
          type: 'PATCH_STATE',
          patch: {
            senteRemainingSec: nextState.senteRemainingSec,
            senteByoyomiRemaining: nextState.senteByoyomiRemaining,
            goteRemainingSec: nextState.goteRemainingSec,
            goteByoyomiRemaining: nextState.goteByoyomiRemaining,
          },
        });
      }
      if (timedOutOutcome) {
        hasTimedOut = true;
        onTimeoutRef.current(timedOutOutcome);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [
    isRouteActive,
    session.isMatchActive,
    session.matchResult,
    session.dispatch,
    currentTurn,
    session.clockSwitchMode,
    session.isWaitingClockPress,
    session.baseTimeMin,
    session.byoyomiSec,
    session.isHandicapTime,
    session.goteBaseTimeMin,
    session.goteByoyomiSec,
    session.matchSentePlayer,
    session.matchGotePlayer,
  ]);
}
