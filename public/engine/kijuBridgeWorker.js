/**
 * Dedicated Web Worker Bridge for DennoKiju-Type0 (kiju_wasm.wasm).
 * Runs in a background thread to guarantee zero UI thread blocking.
 * Communicates with main thread via EngineCommand / EngineMessage protocols.
 */

/* eslint-disable no-undef */

const DEFAULT_WASM_URL = new URL('kiju_wasm.wasm', self.location.href).href;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

let wasmExports = null;
let engineHandle = 0;
let isReady = false;
let currentSideToMove = 'b';
let lastEvaluation = null;
let lastBreakdown = null;
let currentMultiPvMap = new Map();
let workerIsSearching = false;
let ignoreCurrentSearch = false;
let stepTimerId = null;
let queuedOptions = [];
let queuedProfileJson = null;
let queuedBookData = null;
let queuedNnueBuffer = null;
let queuedPositionCmd = null;
let queuedGoCmd = null;

function determineSideToMove(sfen, moves) {
  let turn = 'b';
  if (sfen && sfen !== 'startpos') {
    const parts = sfen.trim().split(/\s+/);
    if (parts[1] === 'w' || parts[1] === 'b') {
      turn = parts[1];
    }
  }
  if (moves && moves.length % 2 === 1) {
    turn = turn === 'b' ? 'w' : 'b';
  }
  return turn;
}

function resolveDefaultHashMb() {
  const mem = typeof navigator !== 'undefined' && typeof navigator.deviceMemory === 'number'
    ? navigator.deviceMemory
    : 4;
  return mem <= 2 ? 16 : 64;
}

function sendWasmCommand(cmdStr) {
  if (!wasmExports || !engineHandle) return;
  const bytes = textEncoder.encode(cmdStr);
  const ptr = wasmExports.kiju_alloc(bytes.length);
  if (ptr) {
    const mem = new Uint8Array(wasmExports.memory.buffer, ptr, bytes.length);
    mem.set(bytes);
    wasmExports.kiju_command(engineHandle, ptr, bytes.length, performance.now());
    wasmExports.kiju_dealloc(ptr, bytes.length);
  }
  drainWasmOutput();
}

function drainWasmOutput() {
  if (!wasmExports || !engineHandle) return;
  const ptr = wasmExports.kiju_output_ptr(engineHandle);
  const len = wasmExports.kiju_output_len(engineHandle);
  if (!ptr || !len) return;
  const slice = new Uint8Array(wasmExports.memory.buffer, ptr, len);
  const text = textDecoder.decode(slice);
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line) {
      handleEngineLine(line);
    }
  }
}

function parseInfoLine(line, sideToMove) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('info ')) return null;
  const tokens = trimmed.split(/\s+/);
  let depth = 0;
  let seldepth;
  let scoreCp;
  let isMate;
  let matePly;
  let nodes;
  let nps;
  let timeMs;
  let multipv;
  const pv = [];
  let inPv = false;

  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token) continue;
    if (inPv) {
      pv.push(token);
      continue;
    }
    if (token === 'depth' && i + 1 < tokens.length) depth = parseInt(tokens[++i], 10);
    else if (token === 'seldepth' && i + 1 < tokens.length) seldepth = parseInt(tokens[++i], 10);
    else if (token === 'multipv' && i + 1 < tokens.length) multipv = parseInt(tokens[++i], 10);
    else if (token === 'nodes' && i + 1 < tokens.length) nodes = parseInt(tokens[++i], 10);
    else if (token === 'nps' && i + 1 < tokens.length) nps = parseInt(tokens[++i], 10);
    else if (token === 'time' && i + 1 < tokens.length) timeMs = parseInt(tokens[++i], 10);
    else if (token === 'score' && i + 2 < tokens.length) {
      const scoreType = tokens[++i];
      const scoreVal = parseInt(tokens[++i], 10);
      if (scoreType === 'cp') {
        scoreCp = sideToMove === 'w' ? -scoreVal : scoreVal;
      } else if (scoreType === 'mate') {
        isMate = true;
        matePly = Math.abs(scoreVal);
        let isSenteMating = false;
        if (scoreVal === 0) isSenteMating = sideToMove === 'w';
        else if (sideToMove === 'b') isSenteMating = scoreVal > 0;
        else isSenteMating = scoreVal < 0;
        scoreCp = isSenteMating ? 30000 : -30000;
      }
    } else if (token === 'pv') {
      inPv = true;
    }
  }

  if (depth === 0 && pv.length === 0 && scoreCp === undefined) return null;
  return {
    depth,
    seldepth,
    scoreCp,
    isMate,
    matePly,
    nodes,
    nps,
    timeMs,
    multipv,
    pv: pv.length > 0 ? pv : undefined,
    bestMove: pv[0],
    rawLine: trimmed,
  };
}

function parseBreakdownLine(line, sideToMove) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('info string breakdown ')) return null;
  const sign = sideToMove === 'w' ? -1 : 1;
  const map = new Map();
  for (const token of trimmed.slice('info string breakdown '.length).split(/\s+/)) {
    const eqIdx = token.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = token.slice(0, eqIdx);
    const val = parseInt(token.slice(eqIdx + 1), 10);
    if (Number.isFinite(val)) map.set(key, val);
  }
  if (!map.has('material')) return null;
  const norm = (v) => {
    const s = v * sign;
    return s === 0 ? 0 : s;
  };
  return {
    material: norm(map.get('material') ?? 0),
    positional: norm(map.get('positional') ?? 0),
    kingSafety: norm(map.get('king_safety') ?? 0),
    attack: norm(map.get('attack') ?? 0),
    mobility: norm(map.get('mobility') ?? 0),
    connectivity: norm(map.get('connectivity') ?? 0),
    uncertainty: Math.max(0, map.get('uncertainty') ?? 0),
    ease: Math.max(0, Math.min(100, map.get('ease') ?? 100)),
  };
}

function handleEngineLine(line) {
  self.postMessage({ type: 'RAW_OUTPUT', line });

  if (line === 'usiok') {
    sendWasmCommand(`setoption name USI_Hash value ${resolveDefaultHashMb()}`);
    sendWasmCommand('isready');
    return;
  }

  if (line === 'readyok') {
    if (!isReady) {
      isReady = true;
      self.postMessage({ type: 'READY_OK', engineName: 'DennoKiju-Type0 0.1.0' });
      self.postMessage({ type: 'PROGRESS', percent: 100, message: 'DennoKiju-Type0 ready' });
      for (const opt of queuedOptions) {
        sendWasmCommand(`setoption name ${opt.name} value ${opt.value}`);
      }
      queuedOptions = [];
      if (queuedProfileJson !== null) {
        loadWasmProfileJson(queuedProfileJson);
        queuedProfileJson = null;
      }
      if (queuedBookData !== null) {
        loadWasmBookData(queuedBookData);
        queuedBookData = null;
      }
      if (queuedNnueBuffer !== null) {
        loadWasmNnueWeights(queuedNnueBuffer);
        queuedNnueBuffer = null;
      }
      if (queuedPositionCmd) {
        applyPositionCmd(queuedPositionCmd);
        queuedPositionCmd = null;
      }
      if (queuedGoCmd) {
        startGoCmd(queuedGoCmd);
        queuedGoCmd = null;
      }
    }
    return;
  }

  if (line.startsWith('info string breakdown ')) {
    if (ignoreCurrentSearch) return;
    const bd = parseBreakdownLine(line, currentSideToMove);
    if (bd) {
      lastBreakdown = bd;
      if (lastEvaluation) {
        lastEvaluation.breakdown = bd;
      }
      self.postMessage({
        type: 'INFO',
        info: {
          depth: lastEvaluation ? lastEvaluation.depth : 0,
          scoreCp: lastEvaluation ? lastEvaluation.scoreCp : undefined,
          isMate: lastEvaluation ? lastEvaluation.isMate : undefined,
          matePly: lastEvaluation ? lastEvaluation.matePly : undefined,
          pv: lastEvaluation ? lastEvaluation.pv : undefined,
          bestMove: lastEvaluation && lastEvaluation.pv ? lastEvaluation.pv[0] : undefined,
          breakdown: bd,
          rawLine: line,
        },
      });
    }
    return;
  }

  if (line.startsWith('info ')) {
    if (ignoreCurrentSearch) return;
    const info = parseInfoLine(line, currentSideToMove);
    if (info) {
      const mpRank = info.multipv || 1;
      if (info.scoreCp !== undefined) {
        const candUsi = info.bestMove || (info.pv ? info.pv[0] : undefined);
        if (candUsi) {
          currentMultiPvMap.set(mpRank, {
            multipv: mpRank,
            usi: candUsi,
            scoreCp: info.scoreCp,
            isMate: info.isMate,
            matePly: info.matePly,
            pv: info.pv,
          });
        }
      }
      if (mpRank === 1) {
        if (info.scoreCp !== undefined) {
          const candidates = Array.from(currentMultiPvMap.values()).sort((a, b) => a.multipv - b.multipv);
          lastEvaluation = {
            scoreCp: info.scoreCp,
            isMate: info.isMate,
            matePly: info.matePly,
            depth: info.depth,
            pv: info.pv,
            candidates: candidates.length > 0 ? candidates : undefined,
            breakdown: lastBreakdown || undefined,
          };
        }
        self.postMessage({ type: 'INFO', info });
      } else {
        self.postMessage({ type: 'INFO', info });
      }
    }
    return;
  }

  if (line.startsWith('bestmove ')) {
    workerIsSearching = false;
    if (stepTimerId !== null) {
      clearTimeout(stepTimerId);
      stepTimerId = null;
    }
    if (ignoreCurrentSearch) {
      ignoreCurrentSearch = false;
      return;
    }
    const parts = line.split(/\s+/);
    const bestMove = parts[1] || '';
    const ponderIdx = parts.indexOf('ponder');
    const ponder = ponderIdx !== -1 ? parts[ponderIdx + 1] : undefined;
    self.postMessage({
      type: 'BESTMOVE',
      result: {
        bestMove,
        ponder,
        evaluation: lastEvaluation || undefined,
      },
    });
  }
}

function cancelActiveSearch() {
  if (stepTimerId !== null) {
    clearTimeout(stepTimerId);
    stepTimerId = null;
  }
  if (workerIsSearching) {
    workerIsSearching = false;
    ignoreCurrentSearch = true;
    sendWasmCommand('stop');
    if (wasmExports && engineHandle) {
      wasmExports.kiju_step(engineHandle, 1, performance.now());
      drainWasmOutput();
    }
    ignoreCurrentSearch = false;
  }
}

function applyPositionCmd(cmd) {
  cancelActiveSearch();
  currentSideToMove = determineSideToMove(cmd.sfen, cmd.moves);
  lastEvaluation = null;
  lastBreakdown = null;
  currentMultiPvMap.clear();
  let posStr = cmd.sfen && cmd.sfen !== 'startpos' ? `position sfen ${cmd.sfen}` : 'position startpos';
  if (cmd.moves && cmd.moves.length > 0) {
    posStr += ` moves ${cmd.moves.join(' ')}`;
  }
  sendWasmCommand(posStr);
}

function loadWasmProfileJson(jsonStr) {
  if (!wasmExports || !engineHandle || !wasmExports.kiju_load_profile_json) return;
  const bytes = textEncoder.encode(jsonStr);
  const ptr = wasmExports.kiju_alloc(bytes.length);
  if (ptr) {
    const mem = new Uint8Array(wasmExports.memory.buffer, ptr, bytes.length);
    mem.set(bytes);
    wasmExports.kiju_load_profile_json(engineHandle, ptr, bytes.length);
    wasmExports.kiju_dealloc(ptr, bytes.length);
  }
  drainWasmOutput();
}

function loadWasmBookData(bookStr) {
  if (!wasmExports || !engineHandle || !wasmExports.kiju_load_book_data) return;
  const bytes = textEncoder.encode(bookStr);
  const ptr = wasmExports.kiju_alloc(bytes.length);
  if (ptr) {
    const mem = new Uint8Array(wasmExports.memory.buffer, ptr, bytes.length);
    mem.set(bytes);
    wasmExports.kiju_load_book_data(engineHandle, ptr, bytes.length);
    wasmExports.kiju_dealloc(ptr, bytes.length);
  }
  drainWasmOutput();
}

function loadWasmNnueWeights(nnueBuffer) {
  if (!wasmExports || !engineHandle || !wasmExports.kiju_load_nnue_bytes || !nnueBuffer) return;
  const bytes = new Uint8Array(nnueBuffer);
  const ptr = wasmExports.kiju_alloc(bytes.length);
  if (ptr) {
    const mem = new Uint8Array(wasmExports.memory.buffer, ptr, bytes.length);
    mem.set(bytes);
    wasmExports.kiju_load_nnue_bytes(engineHandle, ptr, bytes.length);
    wasmExports.kiju_dealloc(ptr, bytes.length);
  }
  drainWasmOutput();
}

function stepLoop() {
  stepTimerId = null;
  if (!wasmExports || !engineHandle || !workerIsSearching) return;
  const sliceDeadline = performance.now() + 12;
  let stillSearching = 1;
  while (stillSearching && workerIsSearching) {
    stillSearching = wasmExports.kiju_step(engineHandle, 1024, performance.now());
    drainWasmOutput();
    if (performance.now() >= sliceDeadline) {
      break;
    }
  }
  if (stillSearching && workerIsSearching) {
    stepTimerId = setTimeout(stepLoop, 0);
  }
}

function startGoCmd(cmd) {
  cancelActiveSearch();
  workerIsSearching = true;
  ignoreCurrentSearch = false;
  self.postMessage({ type: 'STATUS_CHANGE', status: 'searching' });

  const tokens = ['go'];
  const hasDepth = cmd.depth && cmd.depth > 0;
  const hasMovetime = cmd.movetime && cmd.movetime > 0;
  const hasByoyomi = cmd.byoyomi && cmd.byoyomi > 0;
  const hasTimeControl = (cmd.btime && cmd.btime > 0) || (cmd.wtime && cmd.wtime > 0);

  if (hasDepth) tokens.push(`depth ${cmd.depth}`);
  if (hasMovetime) tokens.push(`movetime ${cmd.movetime}`);
  else if (hasByoyomi) tokens.push(`byoyomi ${cmd.byoyomi}`);
  if (!hasDepth && !hasMovetime && !hasByoyomi && !hasTimeControl) {
    tokens.push('depth 8');
  }

  if (cmd.btime && cmd.btime > 0) tokens.push(`btime ${cmd.btime}`);
  if (cmd.wtime && cmd.wtime > 0) tokens.push(`wtime ${cmd.wtime}`);
  if (cmd.binc && cmd.binc > 0) tokens.push(`binc ${cmd.binc}`);
  if (cmd.winc && cmd.winc > 0) tokens.push(`winc ${cmd.winc}`);

  sendWasmCommand(tokens.join(' '));
  if (workerIsSearching && stepTimerId === null) {
    stepTimerId = setTimeout(stepLoop, 0);
  }
}

async function initWasm(wasmPath) {
  self.postMessage({ type: 'STATUS_CHANGE', status: 'initializing' });
  self.postMessage({ type: 'PROGRESS', percent: 20, message: 'Loading DennoKiju-Type0 Wasm...' });
  const url = wasmPath || DEFAULT_WASM_URL;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch kiju_wasm.wasm: ${res.status}`);
  }
  const bytes = await res.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  wasmExports = instance.exports;
  engineHandle = wasmExports.kiju_create();
  self.postMessage({ type: 'PROGRESS', percent: 70, message: 'Initializing USI handshake...' });
  sendWasmCommand('usi');
}

self.onmessage = function (event) {
  const cmd = event.data;
  if (!cmd || !cmd.type) return;

  switch (cmd.type) {
    case 'INIT':
      initWasm(cmd.wasmPath).catch((err) => {
        self.postMessage({
          type: 'ERROR',
          error: err instanceof Error ? err.message : String(err),
        });
      });
      break;

    case 'ISREADY':
      if (isReady) {
        sendWasmCommand('isready');
      }
      break;

    case 'SET_OPTION':
      if (!isReady) {
        queuedOptions.push({ name: cmd.name, value: cmd.value });
      } else {
        sendWasmCommand(`setoption name ${cmd.name} value ${cmd.value}`);
      }
      break;

    case 'POSITION':
      if (!isReady) {
        queuedPositionCmd = cmd;
      } else {
        applyPositionCmd(cmd);
      }
      break;

    case 'GO':
      if (!isReady) {
        queuedGoCmd = cmd;
      } else {
        startGoCmd(cmd);
      }
      break;

    case 'STOP':
      if (workerIsSearching) {
        cancelActiveSearch();
        self.postMessage({ type: 'STATUS_CHANGE', status: 'ready' });
      }
      break;

    case 'SWITCH_ENGINE':
      self.postMessage({
        type: 'ENGINE_SWITCHED',
        engineId: cmd.engineId || 'denno-kiju-type0',
        engineName: cmd.engineName || 'DennoKiju-Type0',
      });
      self.postMessage({ type: 'STATUS_CHANGE', status: 'ready' });
      break;

    case 'RAW_COMMAND':
      sendWasmCommand(cmd.command);
      break;

    case 'LOAD_PROFILE_JSON':
      if (!isReady) {
        queuedProfileJson = cmd.profileJson;
      } else {
        loadWasmProfileJson(cmd.profileJson);
      }
      break;

    case 'LOAD_BOOK_DATA':
      if (!isReady) {
        queuedBookData = cmd.bookData;
      } else {
        loadWasmBookData(cmd.bookData);
      }
      break;

    case 'LOAD_NNUE_WEIGHTS':
      if (!isReady) {
        queuedNnueBuffer = cmd.nnueBuffer;
      } else {
        loadWasmNnueWeights(cmd.nnueBuffer);
      }
      break;

    case 'RESET_NNUE_DEFAULT':
      queuedNnueBuffer = null;
      if (isReady && wasmExports && engineHandle && wasmExports.kiju_reset_nnue_default) {
        wasmExports.kiju_reset_nnue_default(engineHandle);
      }
      break;

    case 'TRAIN_ON_GAME': {
      if (!wasmExports || !engineHandle || !wasmExports.kiju_train_on_game || !wasmExports.kiju_export_nnue) {
        self.postMessage({
          type: 'TRAIN_ON_GAME_RESULT',
          requestId: cmd.requestId,
          positionsLearned: 0,
          nnueBuffer: null,
        });
        break;
      }
      const enc = new TextEncoder();
      const sfenBytes = enc.encode(cmd.startSfen || 'startpos');
      const movesBytes = enc.encode((cmd.moves || []).join(' '));
      const sfenPtr = sfenBytes.length > 0 ? wasmExports.kiju_alloc(sfenBytes.length) : 0;
      const movesPtr = movesBytes.length > 0 ? wasmExports.kiju_alloc(movesBytes.length) : 0;
      try {
        if (sfenPtr) {
          new Uint8Array(wasmExports.memory.buffer, sfenPtr, sfenBytes.length).set(sfenBytes);
        }
        if (movesPtr) {
          new Uint8Array(wasmExports.memory.buffer, movesPtr, movesBytes.length).set(movesBytes);
        }
        const positionsLearned = wasmExports.kiju_train_on_game(
          engineHandle,
          sfenPtr,
          sfenBytes.length,
          movesPtr,
          movesBytes.length,
          typeof cmd.outcomeBlack === 'number' ? cmd.outcomeBlack : 0.5,
          typeof cmd.lr === 'number' ? cmd.lr : 0.008,
        );
        const outLen = wasmExports.kiju_export_nnue(engineHandle);
        let nnueBuffer = null;
        if (outLen > 0) {
          const outPtr = wasmExports.kiju_output_ptr(engineHandle);
          const copy = new Uint8Array(outLen);
          copy.set(new Uint8Array(wasmExports.memory.buffer, outPtr, outLen));
          nnueBuffer = copy.buffer;
        }
        self.postMessage(
          {
            type: 'TRAIN_ON_GAME_RESULT',
            requestId: cmd.requestId,
            positionsLearned,
            nnueBuffer,
          },
          nnueBuffer ? [nnueBuffer] : [],
        );
      } finally {
        if (sfenPtr) wasmExports.kiju_dealloc(sfenPtr, sfenBytes.length);
        if (movesPtr) wasmExports.kiju_dealloc(movesPtr, movesBytes.length);
      }
      break;
    }

    case 'TRAIN_ON_KIFU_BATCH': {
      if (!wasmExports || !engineHandle || !wasmExports.kiju_train_on_kifu_batch || !wasmExports.kiju_export_nnue) {
        self.postMessage({
          type: 'TRAIN_ON_KIFU_BATCH_RESULT',
          requestId: cmd.requestId,
          positionsLearned: 0,
          nnueBuffer: null,
        });
        break;
      }
      const enc = new TextEncoder();
      const tsvBytes = enc.encode(cmd.batchTsv || '');
      const tsvPtr = tsvBytes.length > 0 ? wasmExports.kiju_alloc(tsvBytes.length) : 0;
      try {
        if (tsvPtr) {
          new Uint8Array(wasmExports.memory.buffer, tsvPtr, tsvBytes.length).set(tsvBytes);
        }
        const positionsLearned = tsvPtr
          ? wasmExports.kiju_train_on_kifu_batch(
              engineHandle,
              tsvPtr,
              tsvBytes.length,
              typeof cmd.baseLr === 'number' ? cmd.baseLr : 0.008,
              typeof cmd.endgameBoost === 'number' ? cmd.endgameBoost : 2.0,
              cmd.resetToDefault ? 1 : 0,
            )
          : 0;
        const outLen = wasmExports.kiju_export_nnue(engineHandle);
        let nnueBuffer = null;
        if (outLen > 0) {
          const outPtr = wasmExports.kiju_output_ptr(engineHandle);
          const copy = new Uint8Array(outLen);
          copy.set(new Uint8Array(wasmExports.memory.buffer, outPtr, outLen));
          nnueBuffer = copy.buffer;
        }
        self.postMessage(
          {
            type: 'TRAIN_ON_KIFU_BATCH_RESULT',
            requestId: cmd.requestId,
            positionsLearned,
            nnueBuffer,
          },
          nnueBuffer ? [nnueBuffer] : [],
        );
      } finally {
        if (tsvPtr) wasmExports.kiju_dealloc(tsvPtr, tsvBytes.length);
      }
      break;
    }

    case 'QUIT':
      if (stepTimerId !== null) {
        clearTimeout(stepTimerId);
        stepTimerId = null;
      }
      if (wasmExports && engineHandle) {
        wasmExports.kiju_destroy(engineHandle);
        engineHandle = 0;
      }
      self.close();
      break;
  }
};
