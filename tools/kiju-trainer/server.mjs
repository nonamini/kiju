import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const MODELS_DIR = path.join(__dirname, 'models');
const INDEX_HTML_PATH = path.join(__dirname, 'index.html');

const PORT = Number(process.env.PORT || 5180);
const EXE_NAME = process.platform === 'win32' ? 'DennoKiju-Type0.exe' : 'DennoKiju-Type0';
const EXE_PATH = path.join(ROOT_DIR, 'engines', 'kiju-engine', 'target', 'release', EXE_NAME);

fs.mkdirSync(MODELS_DIR, { recursive: true });

let activeChild = null;
let currentConfig = null;
let history = [];
let logs = [];
const sseClients = new Set();

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function appendLog(line) {
  logs.push(line);
  if (logs.length > 300) {
    logs = logs.slice(-300);
  }
  broadcast('log', { line });

  const m = line.match(
    /\[selfplay-loop\]\s+gen=(\d+)\/(\d+)\s+train_games=(\d+)\s+pos=(\d+)\s+mse=([0-9.]+)\s+wins=(\d+)\s+losses=(\d+)\s+draws=(\d+)\s+win_rate=([0-9.]+)\s+->\s+(PROMOTED|REJECTED)/
  );
  if (m) {
    const entry = {
      gen: Number(m[1]),
      totalGens: Number(m[2]),
      trainGames: Number(m[3]),
      pos: Number(m[4]),
      mse: Number(m[5]),
      wins: Number(m[6]),
      losses: Number(m[7]),
      draws: Number(m[8]),
      winRate: Number(m[9]),
      promoted: m[10] === 'PROMOTED',
    };
    history.push(entry);
    broadcast('gen', entry);
  }

  const sm = line.match(
    /\[sprt\]\s+games=(\d+)\s+W=(\d+)\s+L=(\d+)\s+D=(\d+)\s+win_rate=([0-9.]+)\s+elo=([0-9.-]+)\s+\(\+\/-([0-9.]+)\)\s+los=([0-9.]+)\s+llr=([0-9.-]+)\s+bounds=\[([0-9.-]+),([0-9.-]+)\]\s+status=(\S+)/
  );
  if (sm) {
    broadcast('sprt', {
      games: Number(sm[1]),
      wins: Number(sm[2]),
      losses: Number(sm[3]),
      draws: Number(sm[4]),
      winRate: Number(sm[5]),
      elo: Number(sm[6]),
      eloError: Number(sm[7]),
      los: Number(sm[8]),
      llr: Number(sm[9]),
      lowerBound: Number(sm[10]),
      upperBound: Number(sm[11]),
      status: sm[12],
    });
  }
}

function sanitizeModelName(raw) {
  const base = path.basename(String(raw || 'kiju.kiju-nnue')).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!base) return 'kiju.kiju-nnue';
  return base.endsWith('.kiju-nnue') || base.endsWith('.nnue') ? base : `${base}.kiju-nnue`;
}

function listModels() {
  try {
    return fs
      .readdirSync(MODELS_DIR)
      .filter((f) => f.endsWith('.kiju-nnue') || f.endsWith('.nnue'))
      .map((name) => {
        const st = fs.statSync(path.join(MODELS_DIR, name));
        return {
          name,
          sizeBytes: st.size,
          updatedAt: st.mtime.toISOString(),
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1024 * 64) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const pathname = url.pathname;

  if (req.method === 'GET' && pathname === '/') {
    const html = fs.readFileSync(INDEX_HTML_PATH, 'utf-8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }

  if (req.method === 'GET' && pathname === '/api/status') {
    sendJson(res, 200, {
      running: Boolean(activeChild),
      exeExists: fs.existsSync(EXE_PATH),
      exePath: EXE_PATH,
      config: currentConfig,
      history,
      logs,
    });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`event: status\ndata: ${JSON.stringify({ running: Boolean(activeChild) })}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (req.method === 'POST' && pathname === '/api/start') {
    if (activeChild) {
      sendJson(res, 409, { error: 'Training is already running' });
      return;
    }
    if (!fs.existsSync(EXE_PATH)) {
      sendJson(res, 400, { error: `Native binary not found: ${EXE_PATH}` });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const generations = Math.max(1, Math.min(200, Number(body.generations) || 10));
      const games = Math.max(2, Math.min(200, Number(body.games) || 20));
      const evalGames = Math.max(2, Math.min(100, Number(body.evalGames) || 10));
      const depth = Math.max(1, Math.min(6, Number(body.depth) || 2));
      const threshold = Math.max(0.5, Math.min(0.9, Number(body.threshold) || 0.52));
      const outName = sanitizeModelName(body.outName || 'kiju.kiju-nnue');
      const outPath = path.join(MODELS_DIR, outName);

      currentConfig = { generations, games, evalGames, depth, threshold, outName };
      history = [];
      logs = [];

      const args = [
        '--selfplay-loop',
        '--generations',
        String(generations),
        '--games',
        String(games),
        '--eval-games',
        String(evalGames),
        '--depth',
        String(depth),
        '--threshold',
        String(threshold),
        '--out',
        outPath,
      ];

      activeChild = spawn(EXE_PATH, args, { cwd: ROOT_DIR });
      broadcast('status', { running: true, config: currentConfig });
      appendLog(`[trainer] Started: ${EXE_NAME} ${args.join(' ')}`);

      let stdoutBuf = '';
      activeChild.stdout.on('data', (chunk) => {
        stdoutBuf += chunk.toString('utf-8');
        const parts = stdoutBuf.split(/\r?\n/);
        stdoutBuf = parts.pop() || '';
        for (const line of parts) {
          if (line.trim()) appendLog(line);
        }
      });

      activeChild.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf-8').trim();
        if (text) appendLog(`[stderr] ${text}`);
      });

      activeChild.on('close', (code) => {
        if (stdoutBuf.trim()) appendLog(stdoutBuf.trim());
        appendLog(`[trainer] Process exited with code ${code}`);
        activeChild = null;
        broadcast('done', { code, running: false });
        broadcast('status', { running: false });
      });

      sendJson(res, 200, { ok: true, config: currentConfig });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/sprt/start') {
    if (activeChild) {
      sendJson(res, 409, { error: 'Another process is already running' });
      return;
    }
    if (!fs.existsSync(EXE_PATH)) {
      sendJson(res, 400, { error: `Native binary not found: ${EXE_PATH}` });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const games = Math.max(4, Math.min(1000, Number(body.games) || 40));
      const depth = Math.max(1, Math.min(6, Number(body.depth) || 2));
      const elo0 = Number.isFinite(Number(body.elo0)) ? Number(body.elo0) : 0;
      const elo1 = Number.isFinite(Number(body.elo1)) ? Number(body.elo1) : 10;
      const args = [
        '--match-sprt',
        '--games',
        String(games),
        '--depth',
        String(depth),
        '--elo0',
        String(elo0),
        '--elo1',
        String(elo1),
      ];
      if (body.candidate) {
        args.push('--candidate', path.join(MODELS_DIR, sanitizeModelName(body.candidate)));
      }
      if (body.baseline) {
        args.push('--baseline', path.join(MODELS_DIR, sanitizeModelName(body.baseline)));
      }

      logs = [];
      activeChild = spawn(EXE_PATH, args, { cwd: ROOT_DIR });
      broadcast('status', { running: true });
      appendLog(`[sprt] Started: ${EXE_NAME} ${args.join(' ')}`);

      let stdoutBuf = '';
      activeChild.stdout.on('data', (chunk) => {
        stdoutBuf += chunk.toString('utf-8');
        const parts = stdoutBuf.split(/\r?\n/);
        stdoutBuf = parts.pop() || '';
        for (const line of parts) {
          if (line.trim()) appendLog(line);
        }
      });
      activeChild.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf-8').trim();
        if (text) appendLog(`[stderr] ${text}`);
      });
      activeChild.on('close', (code) => {
        if (stdoutBuf.trim()) appendLog(stdoutBuf.trim());
        appendLog(`[sprt] Process exited with code ${code}`);
        activeChild = null;
        broadcast('done', { code, running: false });
        broadcast('status', { running: false });
      });

      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/hybrid-train/start') {
    if (activeChild) {
      sendJson(res, 409, { error: 'Another process is already running' });
      return;
    }
    if (!fs.existsSync(EXE_PATH)) {
      sendJson(res, 400, { error: `Native binary not found: ${EXE_PATH}` });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const bookPath = String(body.bookPath || '').trim();
      const maxSamples = Math.max(100, Math.min(2500000, Number(body.maxSamples) || 100000));
      const minDepth = Math.max(1, Math.min(60, Number(body.minDepth) || 10));
      const epochs = Math.max(1, Math.min(20, Number(body.epochs) || 3));
      const outName = sanitizeModelName(body.outName || 'hybrid_trained.kiju-nnue');
      const outPath = path.join(MODELS_DIR, outName);

      const phases = [];
      if (bookPath && fs.existsSync(bookPath)) {
        phases.push({
          label: 'phase1:train-book',
          args: [
            '--train-book',
            bookPath,
            '--max-samples',
            String(maxSamples),
            '--min-depth',
            String(minDepth),
            '--epochs',
            String(epochs),
            '--out',
            outPath,
          ],
        });
      }
      phases.push({
        label: 'phase2:selfplay-loop',
        args: [
          '--selfplay-loop',
          '--generations',
          '2',
          '--games',
          '8',
          '--eval-games',
          '6',
          '--depth',
          '2',
          '--out',
          outPath,
        ],
      });
      phases.push({
        label: 'phase3:match-sprt',
        args: ['--match-sprt', '--candidate', outPath, '--games', '20', '--depth', '2'],
      });

      logs = [];
      broadcast('status', { running: true });
      sendJson(res, 200, { ok: true });

      const runPhase = (idx) => {
        if (idx >= phases.length) {
          appendLog('[hybrid-train] All phases completed.');
          activeChild = null;
          broadcast('done', { code: 0, running: false });
          broadcast('status', { running: false });
          return;
        }
        const phase = phases[idx];
        appendLog(`[hybrid-train] Starting ${phase.label}: ${EXE_NAME} ${phase.args.join(' ')}`);
        activeChild = spawn(EXE_PATH, phase.args, { cwd: ROOT_DIR });
        let stdoutBuf = '';
        activeChild.stdout.on('data', (chunk) => {
          stdoutBuf += chunk.toString('utf-8');
          const parts = stdoutBuf.split(/\r?\n/);
          stdoutBuf = parts.pop() || '';
          for (const line of parts) {
            if (line.trim()) appendLog(line);
          }
        });
        activeChild.stderr.on('data', (chunk) => {
          const text = chunk.toString('utf-8').trim();
          if (text) appendLog(`[stderr] ${text}`);
        });
        activeChild.on('close', (code) => {
          if (stdoutBuf.trim()) appendLog(stdoutBuf.trim());
          appendLog(`[hybrid-train] ${phase.label} exited with code ${code}`);
          if (code !== 0) {
            activeChild = null;
            broadcast('done', { code, running: false });
            broadcast('status', { running: false });
            return;
          }
          runPhase(idx + 1);
        });
      };
      runPhase(0);
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/train-book/start') {
    if (activeChild) {
      sendJson(res, 409, { error: 'Another process is already running' });
      return;
    }
    if (!fs.existsSync(EXE_PATH)) {
      sendJson(res, 400, { error: `Native binary not found: ${EXE_PATH}` });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const bookPath = String(body.bookPath || '').trim();
      if (!bookPath || !fs.existsSync(bookPath)) {
        sendJson(res, 400, { error: `Opening book file not found: ${bookPath || '(empty)'}` });
        return;
      }
      const maxSamples = Math.max(100, Math.min(2500000, Number(body.maxSamples) || 100000));
      const minDepth = Math.max(1, Math.min(60, Number(body.minDepth) || 10));
      const epochs = Math.max(1, Math.min(20, Number(body.epochs) || 3));
      const outName = sanitizeModelName(body.outName || 'book_trained.kiju-nnue');
      const outPath = path.join(MODELS_DIR, outName);
      const args = [
        '--train-book',
        bookPath,
        '--max-samples',
        String(maxSamples),
        '--min-depth',
        String(minDepth),
        '--epochs',
        String(epochs),
        '--out',
        outPath,
      ];
      logs = [];
      activeChild = spawn(EXE_PATH, args, { cwd: ROOT_DIR });
      broadcast('status', { running: true });
      appendLog(`[train-book] Started: ${EXE_NAME} ${args.join(' ')}`);

      let stdoutBuf = '';
      activeChild.stdout.on('data', (chunk) => {
        stdoutBuf += chunk.toString('utf-8');
        const parts = stdoutBuf.split(/\r?\n/);
        stdoutBuf = parts.pop() || '';
        for (const line of parts) {
          if (line.trim()) appendLog(line);
        }
      });
      activeChild.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf-8').trim();
        if (text) appendLog(`[stderr] ${text}`);
      });
      activeChild.on('close', (code) => {
        if (stdoutBuf.trim()) appendLog(stdoutBuf.trim());
        appendLog(`[train-book] Process exited with code ${code}`);
        activeChild = null;
        broadcast('done', { code, running: false });
        broadcast('status', { running: false });
      });
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/hybrid-train/start') {
    if (activeChild) {
      sendJson(res, 409, { error: 'Another process is already running' });
      return;
    }
    if (!fs.existsSync(EXE_PATH)) {
      sendJson(res, 400, { error: `Native binary not found: ${EXE_PATH}` });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const bookPath = String(body.bookPath || '').trim();
      const maxSamples = Math.max(100, Math.min(2500000, Number(body.maxSamples) || 100000));
      const minDepth = Math.max(1, Math.min(60, Number(body.minDepth) || 10));
      const epochs = Math.max(1, Math.min(20, Number(body.epochs) || 3));
      const outName = sanitizeModelName(body.outName || 'hybrid_trained.kiju-nnue');
      const outPath = path.join(MODELS_DIR, outName);

      const phases = [];
      if (bookPath && fs.existsSync(bookPath)) {
        phases.push({
          label: 'phase1:train-book',
          args: [
            '--train-book',
            bookPath,
            '--max-samples',
            String(maxSamples),
            '--min-depth',
            String(minDepth),
            '--epochs',
            String(epochs),
            '--out',
            outPath,
          ],
        });
      }
      phases.push({
        label: 'phase2:selfplay-loop',
        args: [
          '--selfplay-loop',
          '--generations',
          '2',
          '--games',
          '8',
          '--eval-games',
          '6',
          '--depth',
          '2',
          '--out',
          outPath,
        ],
      });
      phases.push({
        label: 'phase3:match-sprt',
        args: ['--match-sprt', '--candidate', outPath, '--games', '20', '--depth', '2'],
      });

      logs = [];
      broadcast('status', { running: true });
      sendJson(res, 200, { ok: true });

      const runPhase = (idx) => {
        if (idx >= phases.length) {
          appendLog('[hybrid-train] All phases completed.');
          activeChild = null;
          broadcast('done', { code: 0, running: false });
          broadcast('status', { running: false });
          return;
        }
        const phase = phases[idx];
        appendLog(`[hybrid-train] Starting ${phase.label}: ${EXE_NAME} ${phase.args.join(' ')}`);
        activeChild = spawn(EXE_PATH, phase.args, { cwd: ROOT_DIR });
        let stdoutBuf = '';
        activeChild.stdout.on('data', (chunk) => {
          stdoutBuf += chunk.toString('utf-8');
          const parts = stdoutBuf.split(/\r?\n/);
          stdoutBuf = parts.pop() || '';
          for (const line of parts) {
            if (line.trim()) appendLog(line);
          }
        });
        activeChild.stderr.on('data', (chunk) => {
          const text = chunk.toString('utf-8').trim();
          if (text) appendLog(`[stderr] ${text}`);
        });
        activeChild.on('close', (code) => {
          if (stdoutBuf.trim()) appendLog(stdoutBuf.trim());
          appendLog(`[hybrid-train] ${phase.label} exited with code ${code}`);
          if (code !== 0) {
            activeChild = null;
            broadcast('done', { code, running: false });
            broadcast('status', { running: false });
            return;
          }
          runPhase(idx + 1);
        });
      };
      runPhase(0);
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/distill/start') {
    if (activeChild) {
      sendJson(res, 409, { error: 'Another process is already running' });
      return;
    }
    if (!fs.existsSync(EXE_PATH)) {
      sendJson(res, 400, { error: `Native binary not found: ${EXE_PATH}` });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const games = Math.max(1, Math.min(100, Number(body.games) || 6));
      const shallow = Math.max(1, Math.min(4, Number(body.shallow) || 2));
      const deep = Math.max(shallow + 1, Math.min(8, Number(body.deep) || 4));
      const outName = sanitizeModelName(body.outName || 'kiju.kiju-nnue');
      const outPath = path.join(MODELS_DIR, outName);
      const args = [
        '--distill-mine',
        '--games',
        String(games),
        '--shallow',
        String(shallow),
        '--deep',
        String(deep),
        '--out',
        outPath,
      ];
      logs = [];
      activeChild = spawn(EXE_PATH, args, { cwd: ROOT_DIR });
      broadcast('status', { running: true });
      appendLog(`[distill] Started: ${EXE_NAME} ${args.join(' ')}`);

      let stdoutBuf = '';
      activeChild.stdout.on('data', (chunk) => {
        stdoutBuf += chunk.toString('utf-8');
        const parts = stdoutBuf.split(/\r?\n/);
        stdoutBuf = parts.pop() || '';
        for (const line of parts) {
          if (line.trim()) appendLog(line);
        }
      });
      activeChild.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf-8').trim();
        if (text) appendLog(`[stderr] ${text}`);
      });
      activeChild.on('close', (code) => {
        if (stdoutBuf.trim()) appendLog(stdoutBuf.trim());
        appendLog(`[distill] Process exited with code ${code}`);
        activeChild = null;
        broadcast('done', { code, running: false });
        broadcast('status', { running: false });
      });
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/hybrid-train/start') {
    if (activeChild) {
      sendJson(res, 409, { error: 'Another process is already running' });
      return;
    }
    if (!fs.existsSync(EXE_PATH)) {
      sendJson(res, 400, { error: `Native binary not found: ${EXE_PATH}` });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const bookPath = String(body.bookPath || '').trim();
      const maxSamples = Math.max(100, Math.min(2500000, Number(body.maxSamples) || 100000));
      const minDepth = Math.max(1, Math.min(60, Number(body.minDepth) || 10));
      const epochs = Math.max(1, Math.min(20, Number(body.epochs) || 3));
      const outName = sanitizeModelName(body.outName || 'hybrid_trained.kiju-nnue');
      const outPath = path.join(MODELS_DIR, outName);

      const phases = [];
      if (bookPath && fs.existsSync(bookPath)) {
        phases.push({
          label: 'phase1:train-book',
          args: [
            '--train-book',
            bookPath,
            '--max-samples',
            String(maxSamples),
            '--min-depth',
            String(minDepth),
            '--epochs',
            String(epochs),
            '--out',
            outPath,
          ],
        });
      }
      phases.push({
        label: 'phase2:selfplay-loop',
        args: [
          '--selfplay-loop',
          '--generations',
          '2',
          '--games',
          '8',
          '--eval-games',
          '6',
          '--depth',
          '2',
          '--out',
          outPath,
        ],
      });
      phases.push({
        label: 'phase3:match-sprt',
        args: ['--match-sprt', '--candidate', outPath, '--games', '20', '--depth', '2'],
      });

      logs = [];
      broadcast('status', { running: true });
      sendJson(res, 200, { ok: true });

      const runPhase = (idx) => {
        if (idx >= phases.length) {
          appendLog('[hybrid-train] All phases completed.');
          activeChild = null;
          broadcast('done', { code: 0, running: false });
          broadcast('status', { running: false });
          return;
        }
        const phase = phases[idx];
        appendLog(`[hybrid-train] Starting ${phase.label}: ${EXE_NAME} ${phase.args.join(' ')}`);
        activeChild = spawn(EXE_PATH, phase.args, { cwd: ROOT_DIR });
        let stdoutBuf = '';
        activeChild.stdout.on('data', (chunk) => {
          stdoutBuf += chunk.toString('utf-8');
          const parts = stdoutBuf.split(/\r?\n/);
          stdoutBuf = parts.pop() || '';
          for (const line of parts) {
            if (line.trim()) appendLog(line);
          }
        });
        activeChild.stderr.on('data', (chunk) => {
          const text = chunk.toString('utf-8').trim();
          if (text) appendLog(`[stderr] ${text}`);
        });
        activeChild.on('close', (code) => {
          if (stdoutBuf.trim()) appendLog(stdoutBuf.trim());
          appendLog(`[hybrid-train] ${phase.label} exited with code ${code}`);
          if (code !== 0) {
            activeChild = null;
            broadcast('done', { code, running: false });
            broadcast('status', { running: false });
            return;
          }
          runPhase(idx + 1);
        });
      };
      runPhase(0);
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/train-book/start') {
    if (activeChild) {
      sendJson(res, 409, { error: 'Another process is already running' });
      return;
    }
    if (!fs.existsSync(EXE_PATH)) {
      sendJson(res, 400, { error: `Native binary not found: ${EXE_PATH}` });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const bookPath = String(body.bookPath || '').trim();
      if (!bookPath || !fs.existsSync(bookPath)) {
        sendJson(res, 400, { error: `Opening book file not found: ${bookPath || '(empty)'}` });
        return;
      }
      const maxSamples = Math.max(100, Math.min(2500000, Number(body.maxSamples) || 100000));
      const minDepth = Math.max(1, Math.min(60, Number(body.minDepth) || 10));
      const epochs = Math.max(1, Math.min(20, Number(body.epochs) || 3));
      const outName = sanitizeModelName(body.outName || 'book_trained.kiju-nnue');
      const outPath = path.join(MODELS_DIR, outName);
      const args = [
        '--train-book',
        bookPath,
        '--max-samples',
        String(maxSamples),
        '--min-depth',
        String(minDepth),
        '--epochs',
        String(epochs),
        '--out',
        outPath,
      ];
      logs = [];
      activeChild = spawn(EXE_PATH, args, { cwd: ROOT_DIR });
      broadcast('status', { running: true });
      appendLog(`[train-book] Started: ${EXE_NAME} ${args.join(' ')}`);

      let stdoutBuf = '';
      activeChild.stdout.on('data', (chunk) => {
        stdoutBuf += chunk.toString('utf-8');
        const parts = stdoutBuf.split(/\r?\n/);
        stdoutBuf = parts.pop() || '';
        for (const line of parts) {
          if (line.trim()) appendLog(line);
        }
      });
      activeChild.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf-8').trim();
        if (text) appendLog(`[stderr] ${text}`);
      });
      activeChild.on('close', (code) => {
        if (stdoutBuf.trim()) appendLog(stdoutBuf.trim());
        appendLog(`[train-book] Process exited with code ${code}`);
        activeChild = null;
        broadcast('done', { code, running: false });
        broadcast('status', { running: false });
      });
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/hybrid-train/start') {
    if (activeChild) {
      sendJson(res, 409, { error: 'Another process is already running' });
      return;
    }
    if (!fs.existsSync(EXE_PATH)) {
      sendJson(res, 400, { error: `Native binary not found: ${EXE_PATH}` });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const bookPath = String(body.bookPath || '').trim();
      const maxSamples = Math.max(100, Math.min(2500000, Number(body.maxSamples) || 100000));
      const minDepth = Math.max(1, Math.min(60, Number(body.minDepth) || 10));
      const epochs = Math.max(1, Math.min(20, Number(body.epochs) || 3));
      const outName = sanitizeModelName(body.outName || 'hybrid_trained.kiju-nnue');
      const outPath = path.join(MODELS_DIR, outName);

      const phases = [];
      if (bookPath && fs.existsSync(bookPath)) {
        phases.push({
          label: 'phase1:train-book',
          args: [
            '--train-book',
            bookPath,
            '--max-samples',
            String(maxSamples),
            '--min-depth',
            String(minDepth),
            '--epochs',
            String(epochs),
            '--out',
            outPath,
          ],
        });
      }
      phases.push({
        label: 'phase2:selfplay-loop',
        args: [
          '--selfplay-loop',
          '--generations',
          '2',
          '--games',
          '8',
          '--eval-games',
          '6',
          '--depth',
          '2',
          '--out',
          outPath,
        ],
      });
      phases.push({
        label: 'phase3:match-sprt',
        args: ['--match-sprt', '--candidate', outPath, '--games', '20', '--depth', '2'],
      });

      logs = [];
      broadcast('status', { running: true });
      sendJson(res, 200, { ok: true });

      const runPhase = (idx) => {
        if (idx >= phases.length) {
          appendLog('[hybrid-train] All phases completed.');
          activeChild = null;
          broadcast('done', { code: 0, running: false });
          broadcast('status', { running: false });
          return;
        }
        const phase = phases[idx];
        appendLog(`[hybrid-train] Starting ${phase.label}: ${EXE_NAME} ${phase.args.join(' ')}`);
        activeChild = spawn(EXE_PATH, phase.args, { cwd: ROOT_DIR });
        let stdoutBuf = '';
        activeChild.stdout.on('data', (chunk) => {
          stdoutBuf += chunk.toString('utf-8');
          const parts = stdoutBuf.split(/\r?\n/);
          stdoutBuf = parts.pop() || '';
          for (const line of parts) {
            if (line.trim()) appendLog(line);
          }
        });
        activeChild.stderr.on('data', (chunk) => {
          const text = chunk.toString('utf-8').trim();
          if (text) appendLog(`[stderr] ${text}`);
        });
        activeChild.on('close', (code) => {
          if (stdoutBuf.trim()) appendLog(stdoutBuf.trim());
          appendLog(`[hybrid-train] ${phase.label} exited with code ${code}`);
          if (code !== 0) {
            activeChild = null;
            broadcast('done', { code, running: false });
            broadcast('status', { running: false });
            return;
          }
          runPhase(idx + 1);
        });
      };
      runPhase(0);
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/stop') {
    if (activeChild) {
      activeChild.kill();
      appendLog('[trainer] Stop requested by user.');
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/models') {
    sendJson(res, 200, { models: listModels() });
    return;
  }

  if (req.method === 'GET' && pathname.startsWith('/api/models/')) {
    const rawName = decodeURIComponent(pathname.slice('/api/models/'.length));
    const safeName = sanitizeModelName(rawName);
    const fullPath = path.join(MODELS_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      sendJson(res, 404, { error: 'Model not found' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeName}"`,
    });
    fs.createReadStream(fullPath).pipe(res);
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`DennoKiju-Type0 Training GUI running at http://127.0.0.1:${PORT}`);
});
