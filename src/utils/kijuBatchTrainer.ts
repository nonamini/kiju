/**
 * Batch TSV extractor and Web Worker runner for DennoKiju-Type0
 * Kifu Library & Player-Specific NNUE training (#339).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict without any (Rule 2).
 */

import { Formats, JKFPlayer } from 'json-kifu-format';
import type { KifuRecord } from '../types/kifuRecord';

export interface KijuBatchExtractResult {
  lines: string[];
  gameCount: number;
  analyzedGameCount: number;
  totalMoves: number;
}

const PIECE_TO_USI: Record<string, string> = {
  FU: 'P',
  KY: 'L',
  KE: 'N',
  GI: 'S',
  KI: 'G',
  KA: 'B',
  HI: 'R',
};

function moveFormatToUsi(mv: Formats.MoveFormat): string | null {
  if (!mv.move) return null;
  const toFile = mv.move.to.x;
  const toRank = String.fromCharCode('a'.charCodeAt(0) + (mv.move.to.y - 1));
  if (mv.move.from) {
    const fromFile = mv.move.from.x;
    const fromRank = String.fromCharCode('a'.charCodeAt(0) + (mv.move.from.y - 1));
    return `${fromFile}${fromRank}${toFile}${toRank}${mv.move.promote ? '+' : ''}`;
  }
  const p = PIECE_TO_USI[mv.move.piece];
  if (!p) return null;
  return `${p}*${toFile}${toRank}`;
}

function resolveOutcomeBlack(rec: KifuRecord): number {
  if (rec.winner === 'sente') return 1.0;
  if (rec.winner === 'gote') return 0.0;
  if (rec.winner === 'draw') return 0.5;
  if (rec.evaluations) {
    const keys = Object.keys(rec.evaluations)
      .map(Number)
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => b - a);
    if (keys.length > 0) {
      const lastKey = keys[0];
      const lastEval = lastKey !== undefined ? rec.evaluations[lastKey] : undefined;
      if (lastEval) {
        if (lastEval.isMate) {
          return (lastEval.matePly ?? 1) > 0 || lastEval.scoreCp >= 0 ? 1.0 : 0.0;
        }
        if (lastEval.scoreCp >= 600) return 1.0;
        if (lastEval.scoreCp <= -600) return 0.0;
      }
    }
  }
  return 0.5;
}

export function extractKijuTrainingLines(
  records: ReadonlyArray<KifuRecord>,
  filter?: { playerId?: string; playerName?: string },
): KijuBatchExtractResult {
  const lines: string[] = [];
  let analyzedGameCount = 0;
  let totalMoves = 0;

  for (const rec of records) {
    if (rec.deletedAt) continue;

    if (filter?.playerId || filter?.playerName) {
      const idMatch =
        Boolean(filter.playerId) &&
        (rec.sentePlayerId === filter.playerId || rec.gotePlayerId === filter.playerId);
      const nameMatch =
        Boolean(filter.playerName) &&
        (rec.senteName === filter.playerName || rec.goteName === filter.playerName);
      if (!idMatch && !nameMatch) continue;
    }

    let jkf: Formats.JSONKifuFormat;
    try {
      jkf = JSON.parse(rec.jkfJson) as Formats.JSONKifuFormat;
    } catch {
      continue;
    }

    if (!Array.isArray(jkf.moves) || jkf.moves.length < 7) {
      continue;
    }

    let startSfen = 'startpos';
    if (jkf.initial && jkf.initial.preset && jkf.initial.preset !== 'HIRATE') {
      try {
        const player = new JKFPlayer(jkf);
        startSfen = player.shogi.toSFENString(1);
      } catch {
        continue;
      }
    }

    let hasEval = false;
    const tokens: string[] = [];
    const mainline = jkf.moves.slice(1);
    for (let i = 0; i < mainline.length; i++) {
      const mv = mainline[i];
      if (!mv) break;
      const usi = moveFormatToUsi(mv);
      if (!usi) break;
      const ply = i + 1;
      const ev = rec.evaluations?.[ply];
      if (ev) {
        hasEval = true;
        const cp = ev.isMate
          ? (ev.matePly ?? 1) > 0 || ev.scoreCp >= 0
            ? 10000
            : -10000
          : Math.round(Math.max(-10000, Math.min(10000, ev.scoreCp)));
        tokens.push(`${usi}@${cp}`);
      } else {
        tokens.push(usi);
      }
    }

    if (tokens.length < 6) continue;

    const outcomeBlack = resolveOutcomeBlack(rec);
    lines.push(`${startSfen}\t${outcomeBlack.toFixed(2)}\t${tokens.join(' ')}`);
    if (hasEval) analyzedGameCount += 1;
    totalMoves += tokens.length;
  }

  return {
    lines,
    gameCount: lines.length,
    analyzedGameCount,
    totalMoves,
  };
}

export interface BatchTrainWorkerOptions {
  initialNnue?: ArrayBuffer | null;
  resetToDefault: boolean;
  baseLr: number;
  endgameBoost: number;
  chunkSize?: number;
  onProgress?: (doneGames: number, totalGames: number, positionsLearned: number) => void;
}

export async function runKijuBatchTrainingInWorker(
  lines: string[],
  options: BatchTrainWorkerOptions,
): Promise<{ positionsLearned: number; nnueBuffer: ArrayBuffer }> {
  if (lines.length === 0) {
    throw new Error('No training games available');
  }

  const baseUrl = import.meta.env.BASE_URL || '/';
  const workerUrl = `${baseUrl}engine/kijuBridgeWorker.js`;
  const worker = new Worker(workerUrl);

  const waitForMessage = <T extends { type: string }>(
    predicate: (msg: T) => boolean,
    timeoutMs = 30000,
  ): Promise<T> => {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        worker.removeEventListener('message', onMsg);
        reject(new Error('Batch training worker timed out'));
      }, timeoutMs);
      const onMsg = (ev: MessageEvent) => {
        const data = ev.data as T;
        if (!data || typeof data.type !== 'string') return;
        if (data.type === 'ERROR') {
          clearTimeout(timer);
          worker.removeEventListener('message', onMsg);
          reject(new Error((data as unknown as { error?: string }).error || 'Worker error'));
          return;
        }
        if (predicate(data)) {
          clearTimeout(timer);
          worker.removeEventListener('message', onMsg);
          resolve(data);
        }
      };
      worker.addEventListener('message', onMsg);
    });
  };

  try {
    const readyPromise = waitForMessage<{ type: string }>((m) => m.type === 'READY_OK', 20000);
    worker.postMessage({ type: 'INIT' });
    await readyPromise;

    if (options.initialNnue && !options.resetToDefault) {
      const copy = options.initialNnue.slice(0);
      worker.postMessage({ type: 'LOAD_NNUE_WEIGHTS', nnueBuffer: copy }, [copy]);
    }

    const chunkSize = Math.max(1, options.chunkSize ?? 40);
    let totalPositions = 0;
    let latestBuffer: ArrayBuffer | null = null;

    for (let offset = 0; offset < lines.length; offset += chunkSize) {
      const chunk = lines.slice(offset, offset + chunkSize);
      const requestId = `batch_${Date.now()}_${offset}`;
      const resultPromise = waitForMessage<{
        type: string;
        requestId: string;
        positionsLearned: number;
        nnueBuffer: ArrayBuffer | null;
      }>((m) => m.type === 'TRAIN_ON_KIFU_BATCH_RESULT' && m.requestId === requestId, 60000);

      worker.postMessage({
        type: 'TRAIN_ON_KIFU_BATCH',
        requestId,
        batchTsv: chunk.join('\n'),
        baseLr: options.baseLr,
        endgameBoost: options.endgameBoost,
        resetToDefault: options.resetToDefault && offset === 0,
      });

      const res = await resultPromise;
      totalPositions += res.positionsLearned;
      if (res.nnueBuffer) {
        latestBuffer = res.nnueBuffer;
      }
      options.onProgress?.(Math.min(offset + chunk.length, lines.length), lines.length, totalPositions);
    }

    if (!latestBuffer) {
      throw new Error('Batch training produced no NNUE buffer');
    }

    return { positionsLearned: totalPositions, nnueBuffer: latestBuffer };
  } finally {
    try {
      worker.postMessage({ type: 'QUIT' });
    } catch {
      // Ignore
    }
    worker.terminate();
  }
}
