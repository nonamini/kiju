export type PerfCategory = 'startup' | 'auth' | 'route' | 'engine' | 'storage';

export interface PerfEntry {
  id: string;
  category: PerfCategory;
  label: string;
  startMs: number;
  durationMs: number;
  detail?: string;
}

const MAX_ENTRIES = 100;
let entries: PerfEntry[] = [];
let seq = 0;

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function recordPerfEntry(
  category: PerfCategory,
  label: string,
  startMs: number,
  durationMs: number,
  detail?: string
): void {
  seq += 1;
  entries.push({
    id: `perf-${seq}`,
    category,
    label,
    startMs: Math.max(0, Math.round(startMs)),
    durationMs: Math.max(0, Math.round(durationMs)),
    detail,
  });
  entries.sort((a, b) => a.startMs - b.startMs);
  if (entries.length > MAX_ENTRIES) {
    entries = entries.slice(entries.length - MAX_ENTRIES);
  }
}

export function startPerfSpan(
  category: PerfCategory,
  label: string,
  detail?: string
): () => number {
  const start = nowMs();
  let ended = false;
  return () => {
    if (ended) {
      return 0;
    }
    ended = true;
    const duration = Math.max(0, nowMs() - start);
    recordPerfEntry(category, label, start, duration, detail);
    return Math.round(duration);
  };
}

export function getPerfEntries(): PerfEntry[] {
  return [...entries];
}

export function clearPerfEntries(): void {
  entries = [];
}

export function formatPerfReport(targetEntries: PerfEntry[] = entries): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'node';
  const lines: string[] = [
    '=== Kiju Performance Report ===',
    `UserAgent: ${ua}`,
  ];

  if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
    const nav = performance.getEntriesByType('navigation')[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (nav) {
      lines.push(
        `Navigation: domInteractive=${Math.round(nav.domInteractive)}ms, loadEventEnd=${Math.round(nav.loadEventEnd)}ms`
      );
    }
  }

  if (targetEntries.length === 0) {
    lines.push('(no entries recorded)');
    return lines.join('\n');
  }

  for (const e of targetEntries) {
    const detailPart = e.detail ? ` (${e.detail})` : '';
    lines.push(
      `[${e.category}] ${e.label}${detailPart}: ${e.durationMs}ms (start +${e.startMs}ms)`
    );
  }
  return lines.join('\n');
}
