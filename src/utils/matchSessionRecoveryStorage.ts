/**
 * Local storage persistence for active match reload recovery (Issue #102).
 * Saves live clocks, time controls, participants, and JKF state on each move
 * and before unload so accidental reloads can resume cleanly.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { EngineId } from '../engine/engineConfig';
import { MatchMoveEntry } from '../hooks/useMatchSession';
import { getSafeStorage } from './matchHistoryStorage';

export const MATCH_RECOVERY_STORAGE_KEY = 'joseki_tree_active_match_recovery_v1';

export interface MatchRecoverySnapshot {
  version: 1;
  savedAt: string;
  jkfJson: string;
  currentPly: number;
  wasP2pMatch: boolean;
  senteRemainingSec: number;
  senteByoyomiRemaining: number;
  goteRemainingSec: number;
  goteByoyomiRemaining: number;
  matchSentePlayer: 'human' | EngineId;
  matchGotePlayer: 'human' | EngineId;
  customSenteName: string;
  customGoteName: string;
  matchPlayerSide: 0 | 1;
  matchAiThinkTime: number;
  baseTimeMin: number;
  byoyomiSec: number;
  fischerSec: number;
  isHandicapTime: boolean;
  goteBaseTimeMin: number;
  goteByoyomiSec: number;
  goteFischerSec: number;
  clockSwitchMode: 'auto' | 'manual';
  hintLimit: number;
  hintsUsedCount: number;
  matchMovesList: MatchMoveEntry[];
  matchSfenHistory: string[];
}

export function saveMatchRecoverySnapshot(snapshot: MatchRecoverySnapshot): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(MATCH_RECOVERY_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadMatchRecoverySnapshot(): MatchRecoverySnapshot | null {
  const storage = getSafeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(MATCH_RECOVERY_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      (parsed as MatchRecoverySnapshot).version !== 1 ||
      typeof (parsed as MatchRecoverySnapshot).jkfJson !== 'string' ||
      typeof (parsed as MatchRecoverySnapshot).currentPly !== 'number'
    ) {
      return null;
    }
    return parsed as MatchRecoverySnapshot;
  } catch {
    return null;
  }
}

export function clearMatchRecoverySnapshot(): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.removeItem(MATCH_RECOVERY_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
