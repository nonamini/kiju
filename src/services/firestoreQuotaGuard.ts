/**
 * Firestore Quota Guard, Exponential Backoff Circuit Breaker, and Sync Diagnostics (Issue #200).
 * Protects against runaway read loops (429 Too Many Requests / resource-exhausted)
 * and tracks per-collection sync errors for UI diagnostics.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

export const SESSION_READ_BUDGET = 2000;
const BASE_BACKOFF_MS = 60_000;
const MAX_BACKOFF_MS = 30 * 60_000;
const MAX_RECENT_ERRORS = 5;

export interface SyncCollectionError {
  collection: string;
  message: string;
  isQuota: boolean;
  occurredAt: string;
}

export interface FirestoreSyncDiagnostics {
  sessionReads: number;
  sessionBudget: number;
  isBlocked: boolean;
  blockReason?: 'quota_backoff' | 'session_budget';
  retryAfterMs: number;
  consecutiveQuotaFailures: number;
  recentErrors: SyncCollectionError[];
}

export class FirestoreQuotaBlockedError extends Error {
  readonly code = 'resource-exhausted';
  readonly retryAfterMs: number;
  readonly reason: 'quota_backoff' | 'session_budget';

  constructor(
    reason: 'quota_backoff' | 'session_budget',
    retryAfterMs: number
  ) {
    super(
      reason === 'session_budget'
        ? 'Firestore session read budget exceeded.'
        : `Firestore quota backoff active (${Math.ceil(retryAfterMs / 1000)}s remaining).`
    );
    this.name = 'FirestoreQuotaBlockedError';
    this.reason = reason;
    this.retryAfterMs = retryAfterMs;
  }
}

let sessionReads = 0;
let consecutiveQuotaFailures = 0;
let blockedUntilMs = 0;
let recentErrors: SyncCollectionError[] = [];

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    if (typeof err === 'string') {
      return /quota exceeded|resource-exhausted|429/i.test(err);
    }
    return false;
  }
  const obj = err as { code?: unknown; status?: unknown; message?: unknown };
  if (obj.code === 'resource-exhausted' || obj.status === 429) {
    return true;
  }
  if (
    typeof obj.message === 'string' &&
    /quota exceeded|resource-exhausted|429/i.test(obj.message)
  ) {
    return true;
  }
  return false;
}

export function recordFirestoreRead(count = 1): void {
  if (count > 0) {
    sessionReads += count;
  }
}

export function recordFirestoreSuccess(): void {
  consecutiveQuotaFailures = 0;
  blockedUntilMs = 0;
}

export function recordFirestoreError(
  collection: string,
  err: unknown,
  now = Date.now()
): void {
  const isQuota = isQuotaExceededError(err);
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'Unknown sync error';

  recentErrors = [
    {
      collection,
      message,
      isQuota,
      occurredAt: new Date(now).toISOString(),
    },
    ...recentErrors,
  ].slice(0, MAX_RECENT_ERRORS);

  if (isQuota) {
    consecutiveQuotaFailures += 1;
    const backoffMs = Math.min(
      MAX_BACKOFF_MS,
      BASE_BACKOFF_MS * Math.pow(2, consecutiveQuotaFailures - 1)
    );
    blockedUntilMs = Math.max(blockedUntilMs, now + backoffMs);
  }
}

export function canAttemptFirestoreOp(now = Date.now()): {
  allowed: boolean;
  retryAfterMs: number;
  reason?: 'quota_backoff' | 'session_budget';
} {
  if (sessionReads >= SESSION_READ_BUDGET) {
    return {
      allowed: false,
      retryAfterMs: 0,
      reason: 'session_budget',
    };
  }
  if (blockedUntilMs > now) {
    return {
      allowed: false,
      retryAfterMs: blockedUntilMs - now,
      reason: 'quota_backoff',
    };
  }
  return { allowed: true, retryAfterMs: 0 };
}

export function getFirestoreSyncDiagnostics(
  now = Date.now()
): FirestoreSyncDiagnostics {
  const gate = canAttemptFirestoreOp(now);
  return {
    sessionReads,
    sessionBudget: SESSION_READ_BUDGET,
    isBlocked: !gate.allowed,
    blockReason: gate.reason,
    retryAfterMs: gate.retryAfterMs,
    consecutiveQuotaFailures,
    recentErrors: [...recentErrors],
  };
}

export function resetFirestoreQuotaGuard(): void {
  sessionReads = 0;
  consecutiveQuotaFailures = 0;
  blockedUntilMs = 0;
  recentErrors = [];
}
