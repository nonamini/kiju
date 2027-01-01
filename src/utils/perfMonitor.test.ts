import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearPerfEntries,
  formatPerfReport,
  getPerfEntries,
  recordPerfEntry,
  startPerfSpan,
} from './perfMonitor';

describe('perfMonitor', () => {
  beforeEach(() => {
    clearPerfEntries();
  });

  it('records entries sorted by startMs and formats report', () => {
    recordPerfEntry('auth', 'auth_init', 120, 45);
    recordPerfEntry('startup', 'react_mount', 0, 85);

    const list = getPerfEntries();
    expect(list).toHaveLength(2);
    expect(list[0]?.label).toBe('react_mount');
    expect(list[1]?.label).toBe('auth_init');

    const report = formatPerfReport(list);
    expect(report).toContain('[startup] react_mount: 85ms (start +0ms)');
    expect(report).toContain('[auth] auth_init: 45ms (start +120ms)');
  });

  it('startPerfSpan is idempotent when ended multiple times', () => {
    const end = startPerfSpan('route', 'suspense_fallback', '/studio');
    const d1 = end();
    const d2 = end();
    expect(d1).toBeGreaterThanOrEqual(0);
    expect(d2).toBe(0);
    expect(getPerfEntries()).toHaveLength(1);
    expect(getPerfEntries()[0]?.detail).toBe('/studio');
  });

  it('clearPerfEntries empties the list', () => {
    recordPerfEntry('engine', 'engine_init', 10, 200, 'kiju');
    expect(getPerfEntries()).toHaveLength(1);
    clearPerfEntries();
    expect(getPerfEntries()).toHaveLength(0);
  });
});
