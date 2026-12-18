import { describe, expect, it } from 'vitest';
import { useOnlineStatus } from './useOnlineStatus';

describe('useOnlineStatus', () => {
  it('exports a function hook', () => {
    expect(typeof useOnlineStatus).toBe('function');
  });
});
