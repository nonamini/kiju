import { beforeEach, describe, expect, it } from 'vitest';
import {
  canAttemptFirestoreOp,
  getFirestoreSyncDiagnostics,
  isQuotaExceededError,
  recordFirestoreError,
  recordFirestoreRead,
  recordFirestoreSuccess,
  resetFirestoreQuotaGuard,
  SESSION_READ_BUDGET,
} from './firestoreQuotaGuard';

describe('firestoreQuotaGuard', () => {
  beforeEach(() => {
    resetFirestoreQuotaGuard();
  });

  it('detects quota exceeded errors by code, status, or message', () => {
    expect(isQuotaExceededError({ code: 'resource-exhausted' })).toBe(true);
    expect(isQuotaExceededError({ status: 429 })).toBe(true);
    expect(
      isQuotaExceededError(new Error('Request failed with error: Quota exceeded.'))
    ).toBe(true);
    expect(isQuotaExceededError(new Error('Network timeout'))).toBe(false);
  });

  it('activates exponential backoff on quota errors and recovers on success', () => {
    const t0 = 1_000_000;
    recordFirestoreError('players', { code: 'resource-exhausted' }, t0);
    const gate1 = canAttemptFirestoreOp(t0 + 1000);
    expect(gate1.allowed).toBe(false);
    expect(gate1.reason).toBe('quota_backoff');
    expect(gate1.retryAfterMs).toBe(59_000);

    recordFirestoreError('games', { status: 429 }, t0 + 60_000);
    const gate2 = canAttemptFirestoreOp(t0 + 60_000);
    expect(gate2.allowed).toBe(false);
    expect(gate2.retryAfterMs).toBe(120_000);

    recordFirestoreSuccess();
    expect(canAttemptFirestoreOp(t0 + 60_000).allowed).toBe(true);
  });

  it('blocks operations when session read budget is reached and records diagnostics', () => {
    recordFirestoreRead(SESSION_READ_BUDGET);
    const gate = canAttemptFirestoreOp();
    expect(gate.allowed).toBe(false);
    expect(gate.reason).toBe('session_budget');

    recordFirestoreError('tactics', new Error('Permission denied'));
    const diag = getFirestoreSyncDiagnostics();
    expect(diag.sessionReads).toBe(SESSION_READ_BUDGET);
    expect(diag.isBlocked).toBe(true);
    expect(diag.recentErrors).toHaveLength(1);
    expect(diag.recentErrors[0]?.collection).toBe('tactics');
  });
});
