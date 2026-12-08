import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ShogiEngineBridge } from '../shogiEngineBridge';
import * as localUsiRuntime from '../localUsiRuntime';
import * as engineConfig from '../engineConfig';

describe('ShogiEngineBridge', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('completes USI handshake only after usiok -> isready -> readyok -> usinewgame', async () => {
    const sentCommands: string[] = [];
    let onLineCb: ((line: string) => void) | null = null;

    vi.spyOn(engineConfig, 'getEngineProfile').mockReturnValue({
      id: 'local-test',
      displayName: 'Local Test Engine',
      author: 'Test',
      architecture: 'USI',
      sizeBytes: 0,
      sizeFormatted: '0 B',
      description: 'Test',
      transportType: 'local-exe',
      exePath: 'C:\\engines\\test.exe',
      fvScale: 24,
    });

    vi.spyOn(localUsiRuntime, 'startLocalUsiSession').mockImplementation(
      async (_exePath, onLine) => {
        onLineCb = onLine;
        return {
          sessionId: 'sess-1',
          send: (cmd: string) => {
            sentCommands.push(cmd);
          },
          close: async () => {},
        };
      }
    );

    const bridge = new ShogiEngineBridge();
    await bridge.switchEngine('local-test');

    expect(sentCommands).toEqual(['usi']);
    expect(bridge.getStatus()).toBe('initializing');
    expect(bridge.isReady()).toBe(false);

    // Receiving usiok should send FV_SCALE and isready, but NOT mark ready yet
    onLineCb!('id name TestEngine');
    onLineCb!('usiok');
    expect(sentCommands).toEqual([
      'usi',
      'setoption name FV_SCALE value 24',
      'isready',
    ]);
    expect(bridge.getStatus()).toBe('initializing');
    expect(bridge.isReady()).toBe(false);

    // Receiving readyok should send usinewgame and mark ready
    onLineCb!('readyok');
    expect(sentCommands).toEqual([
      'usi',
      'setoption name FV_SCALE value 24',
      'isready',
      'usinewgame',
    ]);
    expect(bridge.getStatus()).toBe('ready');
    expect(bridge.isReady()).toBe(true);

    bridge.terminate();
  });

  it('rejects search() with timeout when engine never emits bestmove', async () => {
    const sentCommands: string[] = [];
    let onLineCb: ((line: string) => void) | null = null;

    vi.spyOn(engineConfig, 'getEngineProfile').mockReturnValue({
      id: 'local-test',
      displayName: 'Local Test Engine',
      author: 'Test',
      architecture: 'USI',
      sizeBytes: 0,
      sizeFormatted: '0 B',
      description: 'Test',
      transportType: 'local-exe',
      exePath: 'C:\\engines\\test.exe',
    });

    vi.spyOn(localUsiRuntime, 'startLocalUsiSession').mockImplementation(
      async (_exePath, onLine) => {
        onLineCb = onLine;
        return {
          sessionId: 'sess-2',
          send: (cmd: string) => {
            sentCommands.push(cmd);
          },
          close: async () => {},
        };
      }
    );

    const bridge = new ShogiEngineBridge();
    await bridge.switchEngine('local-test');
    onLineCb!('usiok');
    onLineCb!('readyok');
    expect(bridge.isReady()).toBe(true);

    const searchPromise = bridge.search({ movetime: 500 });
    const expectation = expect(searchPromise).rejects.toThrow('Engine search timed out');

    await vi.advanceTimersByTimeAsync(3500);
    await expectation;

    expect(sentCommands).toContain('stop');
    expect(bridge.getStatus()).toBe('ready');

    bridge.terminate();
  });
});
