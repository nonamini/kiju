import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ShogiEngineBridge } from '../shogiEngineBridge';
import { formatGoCommand } from '../engineProtocolParser';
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

    onLineCb!('id name TestEngine');
    onLineCb!('usiok');
    expect(sentCommands).toEqual([
      'usi',
      'setoption name FV_SCALE value 24',
      'isready',
    ]);
    expect(bridge.getStatus()).toBe('initializing');
    expect(bridge.isReady()).toBe(false);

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

  it('waits for bestmove after stop before sending next position and go', async () => {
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
          sessionId: 'sess-queue',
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
    sentCommands.length = 0;

    bridge.setPosition('startpos');
    const search1 = bridge.search({ depth: 8 });
    expect(sentCommands).toEqual(['position startpos', 'go depth 8']);
    sentCommands.length = 0;

    bridge.interruptSearch();
    await expect(search1).resolves.toEqual({ bestMove: '' });
    bridge.setPosition('startpos', ['7g7f']);
    const search2 = bridge.search({ depth: 10 });

    expect(sentCommands).toEqual(['stop']);
    sentCommands.length = 0;

    onLineCb!('info depth 5 score cp 100 pv 7g7f');
    onLineCb!('bestmove 7g7f');
    expect(sentCommands).toEqual(['position startpos moves 7g7f', 'go depth 10']);

    onLineCb!('info depth 10 score cp 42 pv 2g2f');
    onLineCb!('bestmove 2g2f');
    const res2 = await search2;
    expect(res2.bestMove).toBe('2g2f');
    expect(res2.evaluation?.scoreCp).toBe(-42);

    bridge.terminate();
  });

  it('waits cleanly when switching engines between turns in AI-vs-AI', async () => {
    let onLineA: ((line: string) => void) | null = null;
    let onLineB: ((line: string) => void) | null = null;

    vi.spyOn(engineConfig, 'getEngineProfile').mockImplementation((id) => ({
      id,
      displayName: id,
      author: 'Test',
      architecture: 'USI',
      sizeBytes: 0,
      sizeFormatted: '0 B',
      transportType: 'local-exe',
      exePath: `C:\\engines\\${id}.exe`,
    }));

    vi.spyOn(localUsiRuntime, 'startLocalUsiSession').mockImplementation(
      async (exePath, onLine) => {
        if (exePath.includes('engine-a')) {
          onLineA = onLine;
        } else {
          onLineB = onLine;
        }
        return {
          sessionId: exePath,
          send: () => {},
          close: async () => {},
        };
      }
    );

    const bridge = new ShogiEngineBridge();
    void bridge.switchEngine('engine-a');
    await Promise.resolve();
    expect(bridge.getStatus()).toBe('initializing');

    let readyResolved = false;
    const waitPromise = bridge.waitUntilReady().then(() => {
      readyResolved = true;
    });

    onLineA!('usiok');
    onLineA!('readyok');
    await waitPromise;
    expect(readyResolved).toBe(true);
    expect(bridge.getActiveEngineId()).toBe('engine-a');

    void bridge.switchEngine('engine-b');
    await Promise.resolve();
    expect(bridge.getStatus()).toBe('initializing');
    onLineB!('usiok');
    onLineB!('readyok');
    await bridge.waitUntilReady();
    expect(bridge.getActiveEngineId()).toBe('engine-b');
    expect(bridge.getStatus()).toBe('ready');

    bridge.terminate();
  });

  it('formats simultaneous depth and movetime bounds in formatGoCommand', () => {
    expect(formatGoCommand({ depth: 12, movetime: 600 })).toBe('go depth 12 movetime 600');
    expect(formatGoCommand({ depth: 8 })).toBe('go depth 8');
    expect(formatGoCommand({ movetime: 500 })).toBe('go movetime 500');
  });
});
