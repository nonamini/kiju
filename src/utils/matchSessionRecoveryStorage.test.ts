import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MATCH_RECOVERY_STORAGE_KEY,
  MatchRecoverySnapshot,
  clearMatchRecoverySnapshot,
  loadMatchRecoverySnapshot,
  saveMatchRecoverySnapshot,
} from './matchSessionRecoveryStorage';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('matchSessionRecoveryStorage (#102)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns null when storage is empty or corrupt', () => {
    expect(loadMatchRecoverySnapshot()).toBeNull();
    localStorage.setItem(MATCH_RECOVERY_STORAGE_KEY, '{bad-json');
    expect(loadMatchRecoverySnapshot()).toBeNull();
  });

  it('saves, loads, and clears a match recovery snapshot', () => {
    const sample: MatchRecoverySnapshot = {
      version: 1,
      savedAt: '2026-12-07T00:00:00.000Z',
      jkfJson: '{"moves":[]}',
      currentPly: 14,
      wasP2pMatch: false,
      senteRemainingSec: 120,
      senteByoyomiRemaining: 30,
      goteRemainingSec: 180,
      goteByoyomiRemaining: 30,
      matchSentePlayer: 'human',
      matchGotePlayer: 'fairy-stockfish',
      customSenteName: 'Player',
      customGoteName: 'AI',
      matchPlayerSide: 0,
      matchAiThinkTime: 1000,
      baseTimeMin: 5,
      byoyomiSec: 30,
      fischerSec: 0,
      isHandicapTime: false,
      goteBaseTimeMin: 5,
      goteByoyomiSec: 30,
      goteFischerSec: 0,
      clockSwitchMode: 'auto',
      hintLimit: 3,
      hintsUsedCount: 1,
      matchMovesList: [{ ply: 1, moveText: '▲７六歩' }],
      matchSfenHistory: ['sfen-0', 'sfen-1'],
    };

    saveMatchRecoverySnapshot(sample);
    expect(loadMatchRecoverySnapshot()).toEqual(sample);

    clearMatchRecoverySnapshot();
    expect(loadMatchRecoverySnapshot()).toBeNull();
  });
});
