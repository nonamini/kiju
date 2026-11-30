/**
 * Serverless Kifu Share Link & QR Payload Codec (Issue #32).
 * Compresses USI move sequences + compact game metadata into URL hash tokens (#import=...)
 * so face-to-face / 1-device players can transfer games with zero server round-trip.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { Formats, JKFPlayer } from 'json-kifu-format';
import type { KifuRecord } from '../types/kifuRecord';
import { computeKifuRecordContentHash } from './kifuContentHash';
import { recordToKifString } from './kifuZipExport';
import { createJkfPlayerFromSfen, extractStartSfenFromJkfJson } from './positionEditor';
import { jkfMoveToUsi, JkfMoveData } from './studioQuizExtractor';
import { parseUsiMove } from './usiFormatter';

export interface KifuSharePayload {
  v: 1;
  /** Game title */
  t?: string;
  /** Sente player name */
  s?: string;
  /** Gote player name */
  g?: string;
  /** Match date (YYYY-MM-DD) */
  d?: string;
  /** Custom starting SFEN (omitted for standard Hirate) */
  f?: string;
  /** Space-separated USI mainline moves */
  m: string;
}

/** Safe URL byte budget for QR Version <= 40 M-level scan reliability on mobile screens */
export const MAX_QR_URL_LENGTH = 1800;

const HIRATE_CORE_PREFIX =
  'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded =
    b64url.replace(/-/g, '+').replace(/_/g, '/') +
    '==='.slice((b64url.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deflateRaw(input: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const safeCopy = new Uint8Array(input.byteLength);
  safeCopy.set(input);
  void writer.write(safeCopy);
  void writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(buf);
}

async function inflateRaw(input: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const safeCopy = new Uint8Array(input.byteLength);
  safeCopy.set(input);
  void writer.write(safeCopy);
  void writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buf);
}

function compactPayload(payload: KifuSharePayload): KifuSharePayload {
  const clean: KifuSharePayload = {
    v: 1,
    m: payload.m.trim(),
  };
  if (payload.t?.trim()) clean.t = payload.t.trim();
  if (payload.s?.trim()) clean.s = payload.s.trim();
  if (payload.g?.trim()) clean.g = payload.g.trim();
  if (payload.d?.trim()) clean.d = payload.d.trim();
  if (payload.f?.trim() && !payload.f.trim().startsWith(HIRATE_CORE_PREFIX)) {
    clean.f = payload.f.trim();
  }
  return clean;
}

/**
 * Encodes a UTF-8 string into a compact prefixed base64url token using optional deflate-raw.
 */
export async function encodeCompressedToken(
  plainText: string,
  compressedPrefix: string,
  plainPrefix: string,
  useCompression = true
): Promise<string> {
  const utf8 = new TextEncoder().encode(plainText);

  if (useCompression && typeof CompressionStream === 'function') {
    try {
      const compressed = await deflateRaw(utf8);
      if (compressed.length < utf8.length) {
        return `${compressedPrefix}${bytesToBase64Url(compressed)}`;
      }
    } catch {
      // Fallback to uncompressed token
    }
  }

  return `${plainPrefix}${bytesToBase64Url(utf8)}`;
}

/**
 * Decodes a prefixed base64url token back into UTF-8 text.
 * Returns null if prefix does not match or decompression/decoding fails.
 */
export async function decodeCompressedToken(
  rawToken: string,
  compressedPrefix: string,
  plainPrefix: string
): Promise<string | null> {
  const trimmed = rawToken.trim();
  if (!trimmed) return null;

  try {
    if (trimmed.startsWith(compressedPrefix)) {
      if (typeof DecompressionStream !== 'function') return null;
      const bytes = base64UrlToBytes(trimmed.slice(compressedPrefix.length));
      const inflated = await inflateRaw(bytes);
      return new TextDecoder().decode(inflated);
    }
    if (trimmed.startsWith(plainPrefix)) {
      const bytes = base64UrlToBytes(trimmed.slice(plainPrefix.length));
      return new TextDecoder().decode(bytes);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Encodes a KifuSharePayload into a compact URL-safe token (`z:...` or `p:...`).
 */
export async function encodeKifuSharePayload(
  payload: KifuSharePayload,
  useCompression = true
): Promise<string> {
  const json = JSON.stringify(compactPayload(payload));
  return encodeCompressedToken(json, 'z:', 'p:', useCompression);
}

/**
 * Decodes a share token (`z:...` or `p:...`) back into a validated KifuSharePayload.
 * Returns null if malformed or unsupported version.
 */
export async function decodeKifuSharePayload(
  rawToken: string
): Promise<KifuSharePayload | null> {
  const jsonText = await decodeCompressedToken(rawToken, 'z:', 'p:');
  if (!jsonText) return null;

  try {
    const parsed = JSON.parse(jsonText) as Partial<KifuSharePayload>;
    if (!parsed || parsed.v !== 1 || typeof parsed.m !== 'string') {
      return null;
    }
    return compactPayload({
      v: 1,
      t: typeof parsed.t === 'string' ? parsed.t : undefined,
      s: typeof parsed.s === 'string' ? parsed.s : undefined,
      g: typeof parsed.g === 'string' ? parsed.g : undefined,
      d: typeof parsed.d === 'string' ? parsed.d : undefined,
      f: typeof parsed.f === 'string' ? parsed.f : undefined,
      m: parsed.m,
    });
  } catch {
    return null;
  }
}

/**
 * Builds the full shareable URL (`...#import=<token>`) and flags QR capacity compatibility.
 */
export async function buildKifuShareUrl(
  payload: KifuSharePayload,
  baseUrl?: string
): Promise<{ url: string; encoded: string; isQrCompatible: boolean }> {
  const encoded = await encodeKifuSharePayload(payload, true);
  const resolvedBase =
    baseUrl ??
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://kiju.app/');
  const url = `${resolvedBase}#import=${encoded}`;
  return {
    url,
    encoded,
    isQrCompatible: url.length <= MAX_QR_URL_LENGTH,
  };
}

/**
 * Extracts `#import=<token>` from a URL hash string.
 */
export function extractImportTokenFromHash(hash: string): string | null {
  if (!hash) return null;
  const cleaned = hash.startsWith('#') ? hash.slice(1) : hash;
  const match = cleaned.match(/(?:^|&)import=([^&]+)/);
  if (!match || !match[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * Extracts mainline USI moves from a JSONKifuFormat object.
 */
export function extractUsiMovesFromJkf(kifu: Formats.JSONKifuFormat): string[] {
  const moves: string[] = [];
  const entries = kifu.moves ?? [];
  for (let i = 1; i < entries.length; i++) {
    const mv = entries[i]?.move as JkfMoveData | undefined;
    if (!mv) continue;
    const usi = jkfMoveToUsi(mv);
    if (usi) moves.push(usi);
  }
  return moves;
}

export function buildSharePayloadFromJkf(params: {
  kifu: Formats.JSONKifuFormat;
  title?: string;
  senteName?: string;
  goteName?: string;
  matchDate?: string;
}): KifuSharePayload {
  const usiMoves = extractUsiMovesFromJkf(params.kifu);
  const serialized = JSON.stringify(params.kifu);
  const startSfen = extractStartSfenFromJkfJson(serialized);

  return compactPayload({
    v: 1,
    t: params.title,
    s: params.senteName,
    g: params.goteName,
    d: params.matchDate,
    f: startSfen ?? undefined,
    m: usiMoves.join(' '),
  });
}

export function buildSharePayloadFromRecord(record: KifuRecord): KifuSharePayload {
  let kifu: Formats.JSONKifuFormat | null = null;
  if (record.jkfJson && record.jkfJson !== '{}') {
    try {
      kifu = JSON.parse(record.jkfJson) as Formats.JSONKifuFormat;
    } catch {
      kifu = null;
    }
  }
  if (!kifu && record.rawKif) {
    try {
      const parsed = JKFPlayer.parseKIF(record.rawKif);
      kifu = parsed.kifu;
    } catch {
      kifu = null;
    }
  }

  const usiMoves = kifu ? extractUsiMovesFromJkf(kifu) : [];
  const startSfen = kifu ? extractStartSfenFromJkfJson(JSON.stringify(kifu)) : null;

  return compactPayload({
    v: 1,
    t: record.title,
    s: record.senteName,
    g: record.goteName,
    d: record.matchDate,
    f: startSfen ?? undefined,
    m: usiMoves.join(' '),
  });
}

export interface SharePayloadToRecordOptions {
  importTag?: string;
  fallbackSente?: string;
  fallbackGote?: string;
  fallbackTitle?: string;
}

/**
 * Reconstructs a full KifuRecord from a decoded KifuSharePayload.
 */
export function sharePayloadToKifuRecord(
  payload: KifuSharePayload,
  options?: SharePayloadToRecordOptions
): KifuRecord {
  const senteName = payload.s?.trim() || options?.fallbackSente || 'Sente';
  const goteName = payload.g?.trim() || options?.fallbackGote || 'Gote';
  const title = payload.t?.trim() || `${senteName} vs ${goteName}`;
  const matchDate = payload.d?.trim() || new Date().toISOString().slice(0, 10);

  const header: Record<string, string> = {
    先手: senteName,
    後手: goteName,
    開始日時: matchDate,
  };

  let jkfPlayer: JKFPlayer;
  if (payload.f && payload.f.trim()) {
    try {
      jkfPlayer = createJkfPlayerFromSfen(payload.f.trim(), header);
    } catch {
      jkfPlayer = new JKFPlayer({ header, moves: [{}] });
    }
  } else {
    jkfPlayer = new JKFPlayer({ header, moves: [{}] });
  }

  const tokens = payload.m.split(/\s+/).filter(Boolean);
  for (const usi of tokens) {
    const parsed = parseUsiMove(usi, jkfPlayer.shogi);
    if (!parsed) continue;
    try {
      jkfPlayer.inputMove(parsed);
    } catch {
      // Skip invalid move tokens gracefully
    }
  }

  const totalPlies = jkfPlayer.getMaxTesuu();
  const jkfJson = JSON.stringify(jkfPlayer.kifu);
  const now = new Date().toISOString();
  const id = `share_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const draft: KifuRecord = {
    id,
    title,
    contentHash: '',
    source: 'import',
    senteName,
    goteName,
    matchDate,
    openingId: 'other',
    openingName: '-',
    totalPlies,
    jkfJson,
    tags: options?.importTag ? [options.importTag] : [],
    gameKind: 'self',
    isIncludedInTree: true,
    createdAt: now,
    updatedAt: now,
  };

  const rawKif = recordToKifString(draft) ?? undefined;
  draft.rawKif = rawKif;
  draft.contentHash = computeKifuRecordContentHash({ jkfJson, rawKif });

  return draft;
}
