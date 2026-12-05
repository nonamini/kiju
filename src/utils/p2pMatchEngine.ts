/**
 * Serverless WebRTC DataChannel P2P Match Engine (Issue #33).
 * Connects two devices directly using manually/QR-exchanged compressed SDP signals
 * with zero dedicated lobby or relay server.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { decodeCompressedToken, encodeCompressedToken } from './kifuShareLink';

export interface P2pTimeControl {
  baseTimeMin: number;
  byoyomiSec: number;
  fischerSec: number;
}

export interface P2pLobbyRules {
  hostSide: 0 | 1;
  timeControl: P2pTimeControl;
  hintLimit: number;
  allowUndo: boolean;
}

export const DEFAULT_P2P_LOBBY_RULES: P2pLobbyRules = {
  hostSide: 0,
  timeControl: { baseTimeMin: 5, byoyomiSec: 10, fischerSec: 0 },
  hintLimit: 0,
  allowUndo: true,
};

export interface P2pSignalPayload {
  v: 1;
  type: 'offer' | 'answer';
  sdp: string;
  hostName?: string;
  guestName?: string;
  hostSide?: 0 | 1;
  timeControl?: P2pTimeControl;
}

export type P2pMatchMessage =
  | { kind: 'hello'; name: string; side: 0 | 1 }
  | { kind: 'rules_update'; rules: P2pLobbyRules }
  | { kind: 'ready_state'; ready: boolean }
  | { kind: 'start_game'; rules: P2pLobbyRules }
  | { kind: 'move'; usi: string; ply: number }
  | { kind: 'resign' }
  | { kind: 'undo_request'; ply: number }
  | { kind: 'undo_response'; accepted: boolean }
  | { kind: 'rematch_request' }
  | { kind: 'rematch_accept' };

export type P2pConnectionState =
  | 'idle'
  | 'creating_offer'
  | 'awaiting_answer'
  | 'creating_answer'
  | 'awaiting_open'
  | 'connected'
  | 'closed'
  | 'error';

const SIGNAL_PREFIX_COMPRESSED = 'p2p1z:';
const SIGNAL_PREFIX_PLAIN = 'p2p1p:';
const SIGNAL_PREFIX_V2_COMPRESSED = 'p2p2z:';
const SIGNAL_PREFIX_V2_PLAIN = 'p2p2p:';
const DATA_CHANNEL_LABEL = 'kiju-p2p-v1';
const ICE_GATHER_TIMEOUT_MS = 4000;
const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export const MAX_P2P_QR_LENGTH = 900;

export interface CompactDataChannelSdp {
  /** ice-ufrag */
  u: string;
  /** ice-pwd */
  p: string;
  /** sha-256 fingerprint hex without colons */
  f: string;
  /** setup role: a=actpass, c=active, p=passive */
  s: 'a' | 'c' | 'p';
  /** Up to 4 prioritized UDP candidate lines (compact) */
  c: string[];
}

interface CompactP2pSignalV2 {
  v: 2;
  t: 'o' | 'a';
  d: CompactDataChannelSdp;
  hn?: string;
  gn?: string;
  hs?: 0 | 1;
  tc?: P2pTimeControl;
}

/**
 * Extracts only the dynamic ICE/DTLS fields needed for a WebRTC DataChannel SDP.
 * Returns null if required fields (ice-ufrag, ice-pwd, sha-256 fingerprint) are missing.
 */
export function minifyDataChannelSdp(sdp: string): CompactDataChannelSdp | null {
  const lines = sdp.split(/\r?\n/);
  let ufrag = '';
  let pwd = '';
  let fingerprint = '';
  let setup: 'a' | 'c' | 'p' = 'a';
  const rawCandidates: Array<{ compact: string; ipPort: string; priority: number }> = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('a=ice-ufrag:')) {
      ufrag = line.slice('a=ice-ufrag:'.length).trim();
    } else if (line.startsWith('a=ice-pwd:')) {
      pwd = line.slice('a=ice-pwd:'.length).trim();
    } else if (line.startsWith('a=fingerprint:sha-256 ')) {
      fingerprint = line.slice('a=fingerprint:sha-256 '.length).replace(/:/g, '').trim().toLowerCase();
    } else if (line.startsWith('a=setup:')) {
      const role = line.slice('a=setup:'.length).trim();
      setup = role === 'active' ? 'c' : role === 'passive' ? 'p' : 'a';
    } else if (line.startsWith('a=candidate:')) {
      const body = line.slice('a=candidate:'.length).trim();
      const parts = body.split(/\s+/);
      // Standard ICE candidate: foundation component protocol priority ip port typ type ...
      if (parts.length < 8) continue;
      const protocol = (parts[2] ?? '').toLowerCase();
      if (protocol !== 'udp') continue;
      const ip = parts[4] ?? '';
      const port = parts[5] ?? '';
      const typIdx = parts.indexOf('typ');
      const candType = typIdx >= 0 ? (parts[typIdx + 1] ?? '').toLowerCase() : '';
      const isIpv4 = /^\d+\.\d+\.\d+\.\d+$/.test(ip);
      const priorityRank =
        candType === 'srflx' ? (isIpv4 ? 0 : 1) : candType === 'host' ? (isIpv4 ? 2 : 3) : 4;

      // Strip trailing generation/network-id/network-cost extensions to keep token compact
      const genIdx = parts.indexOf('generation');
      const trimmedParts = genIdx > 0 ? parts.slice(0, genIdx) : parts.slice(0, 12);
      rawCandidates.push({
        compact: trimmedParts.join(' '),
        ipPort: `${ip}:${port}`,
        priority: priorityRank,
      });
    }
  }

  if (!ufrag || !pwd || !fingerprint) {
    return null;
  }

  rawCandidates.sort((a, b) => a.priority - b.priority);
  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const cand of rawCandidates) {
    if (seen.has(cand.ipPort)) continue;
    seen.add(cand.ipPort);
    candidates.push(cand.compact);
    if (candidates.length >= 4) break;
  }

  return {
    u: ufrag,
    p: pwd,
    f: fingerprint,
    s: setup,
    c: candidates,
  };
}

/**
 * Reconstructs a valid RFC WebRTC DataChannel SDP from a CompactDataChannelSdp.
 */
export function expandDataChannelSdp(compact: CompactDataChannelSdp): string {
  const hex = compact.f.toUpperCase();
  const colonFingerprint = hex.match(/.{1,2}/g)?.join(':') ?? hex;
  const setupRole = compact.s === 'c' ? 'active' : compact.s === 'p' ? 'passive' : 'actpass';

  const lines = [
    'v=0',
    'o=- 0 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${compact.u}`,
    `a=ice-pwd:${compact.p}`,
    'a=ice-options:trickle',
    `a=fingerprint:sha-256 ${colonFingerprint}`,
    `a=setup:${setupRole}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
    ...compact.c.map((cand) => `a=candidate:${cand}`),
  ];

  return `${lines.join('\r\n')}\r\n`;
}

function isValidTimeControl(tc: unknown): tc is P2pTimeControl {
  if (!tc || typeof tc !== 'object') return false;
  const obj = tc as Partial<P2pTimeControl>;
  return (
    typeof obj.baseTimeMin === 'number' &&
    Number.isFinite(obj.baseTimeMin) &&
    typeof obj.byoyomiSec === 'number' &&
    Number.isFinite(obj.byoyomiSec) &&
    typeof obj.fischerSec === 'number' &&
    Number.isFinite(obj.fischerSec)
  );
}

function isValidLobbyRules(rules: unknown): rules is P2pLobbyRules {
  if (!rules || typeof rules !== 'object') return false;
  const r = rules as Partial<P2pLobbyRules>;
  return (
    (r.hostSide === 0 || r.hostSide === 1) &&
    isValidTimeControl(r.timeControl) &&
    typeof r.hintLimit === 'number' &&
    Number.isFinite(r.hintLimit) &&
    r.hintLimit >= 0 &&
    typeof r.allowUndo === 'boolean'
  );
}

/**
 * Encodes a WebRTC SDP offer/answer signal into a compact shareable string.
 */
export async function encodeP2pSignal(
  payload: P2pSignalPayload,
  useCompression = true
): Promise<string> {
  const compactSdp = minifyDataChannelSdp(payload.sdp);
  if (compactSdp) {
    const v2: CompactP2pSignalV2 = {
      v: 2,
      t: payload.type === 'offer' ? 'o' : 'a',
      d: compactSdp,
    };
    if (payload.hostName) v2.hn = payload.hostName;
    if (payload.guestName) v2.gn = payload.guestName;
    if (payload.hostSide === 0 || payload.hostSide === 1) v2.hs = payload.hostSide;
    if (payload.timeControl) v2.tc = payload.timeControl;

    return encodeCompressedToken(
      JSON.stringify(v2),
      SIGNAL_PREFIX_V2_COMPRESSED,
      SIGNAL_PREFIX_V2_PLAIN,
      useCompression
    );
  }

  return encodeCompressedToken(
    JSON.stringify(payload),
    SIGNAL_PREFIX_COMPRESSED,
    SIGNAL_PREFIX_PLAIN,
    useCompression
  );
}

/**
 * Decodes and validates a WebRTC SDP offer/answer token. Returns null if malformed.
 */
export async function decodeP2pSignal(
  rawToken: string
): Promise<P2pSignalPayload | null> {
  const v2Json = await decodeCompressedToken(
    rawToken,
    SIGNAL_PREFIX_V2_COMPRESSED,
    SIGNAL_PREFIX_V2_PLAIN
  );
  if (v2Json) {
    try {
      const parsed = JSON.parse(v2Json) as Partial<CompactP2pSignalV2>;
      if (
        parsed &&
        parsed.v === 2 &&
        (parsed.t === 'o' || parsed.t === 'a') &&
        parsed.d &&
        typeof parsed.d.u === 'string' &&
        typeof parsed.d.p === 'string' &&
        typeof parsed.d.f === 'string' &&
        Array.isArray(parsed.d.c)
      ) {
        return {
          v: 1,
          type: parsed.t === 'o' ? 'offer' : 'answer',
          sdp: expandDataChannelSdp(parsed.d),
          hostName: typeof parsed.hn === 'string' ? parsed.hn : undefined,
          guestName: typeof parsed.gn === 'string' ? parsed.gn : undefined,
          hostSide: parsed.hs === 0 || parsed.hs === 1 ? parsed.hs : undefined,
          timeControl: isValidTimeControl(parsed.tc) ? parsed.tc : undefined,
        };
      }
    } catch {
      return null;
    }
  }

  const jsonText = await decodeCompressedToken(
    rawToken,
    SIGNAL_PREFIX_COMPRESSED,
    SIGNAL_PREFIX_PLAIN
  );
  if (!jsonText) return null;

  try {
    const parsed = JSON.parse(jsonText) as Partial<P2pSignalPayload>;
    if (
      !parsed ||
      parsed.v !== 1 ||
      (parsed.type !== 'offer' && parsed.type !== 'answer') ||
      typeof parsed.sdp !== 'string' ||
      parsed.sdp.trim().length === 0
    ) {
      return null;
    }

    return {
      v: 1,
      type: parsed.type,
      sdp: parsed.sdp,
      hostName: typeof parsed.hostName === 'string' ? parsed.hostName : undefined,
      guestName: typeof parsed.guestName === 'string' ? parsed.guestName : undefined,
      hostSide: parsed.hostSide === 0 || parsed.hostSide === 1 ? parsed.hostSide : undefined,
      timeControl: isValidTimeControl(parsed.timeControl) ? parsed.timeControl : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Validates and parses a JSON string received over RTCDataChannel.
 */
export function parseP2pMessage(raw: string): P2pMatchMessage | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.kind !== 'string') {
      return null;
    }

    switch (parsed.kind) {
      case 'hello':
        if (
          typeof parsed.name === 'string' &&
          (parsed.side === 0 || parsed.side === 1)
        ) {
          return { kind: 'hello', name: parsed.name, side: parsed.side };
        }
        return null;
      case 'rules_update':
        if (isValidLobbyRules(parsed.rules)) {
          return { kind: 'rules_update', rules: parsed.rules };
        }
        return null;
      case 'ready_state':
        if (typeof parsed.ready === 'boolean') {
          return { kind: 'ready_state', ready: parsed.ready };
        }
        return null;
      case 'start_game':
        if (isValidLobbyRules(parsed.rules)) {
          return { kind: 'start_game', rules: parsed.rules };
        }
        return null;
      case 'move':
        if (
          typeof parsed.usi === 'string' &&
          parsed.usi.trim().length > 0 &&
          typeof parsed.ply === 'number' &&
          Number.isInteger(parsed.ply) &&
          parsed.ply >= 1
        ) {
          return { kind: 'move', usi: parsed.usi.trim(), ply: parsed.ply };
        }
        return null;
      case 'resign':
        return { kind: 'resign' };
      case 'undo_request':
        if (typeof parsed.ply === 'number' && Number.isInteger(parsed.ply)) {
          return { kind: 'undo_request', ply: parsed.ply };
        }
        return null;
      case 'undo_response':
        if (typeof parsed.accepted === 'boolean') {
          return { kind: 'undo_response', accepted: parsed.accepted };
        }
        return null;
      case 'rematch_request':
        return { kind: 'rematch_request' };
      case 'rematch_accept':
        return { kind: 'rematch_accept' };
      default:
        return null;
    }
  } catch {
    return null;
  }
}

function waitForIceGatheringComplete(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onStateChange);
      window.clearTimeout(timer);
      resolve();
    };
    const onStateChange = () => {
      if (pc.iceGatheringState === 'complete') {
        finish();
      }
    };
    const timer = window.setTimeout(finish, ICE_GATHER_TIMEOUT_MS);
    pc.addEventListener('icegatheringstatechange', onStateChange);
  });
}

export interface P2pConnectionCallbacks {
  onStateChange?: (state: P2pConnectionState) => void;
  onMessage?: (msg: P2pMatchMessage) => void;
}

/**
 * Stateful WebRTC DataChannel session wrapper for 2-device serverless Shogi matches.
 */
export class P2pMatchConnection {
  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private state: P2pConnectionState = 'idle';
  private callbacks: P2pConnectionCallbacks;

  constructor(callbacks: P2pConnectionCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: P2pConnectionCallbacks): void {
    this.callbacks = callbacks;
  }

  public getState(): P2pConnectionState {
    return this.state;
  }

  private updateState(next: P2pConnectionState): void {
    this.state = next;
    this.callbacks.onStateChange?.(next);
  }

  private createPeerConnection(): RTCPeerConnection {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC is not supported in this browser.');
    }
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pc.onconnectionstatechange = () => {
      if (
        pc.connectionState === 'disconnected' ||
        pc.connectionState === 'failed' ||
        pc.connectionState === 'closed'
      ) {
        if (this.state !== 'closed') {
          this.updateState('closed');
        }
      }
    };
    this.pc = pc;
    return pc;
  }

  private bindDataChannel(
    ch: RTCDataChannel,
    resolveOpen?: () => void
  ): void {
    this.channel = ch;
    ch.onopen = () => {
      this.updateState('connected');
      resolveOpen?.();
    };
    ch.onmessage = (evt) => {
      if (typeof evt.data !== 'string') return;
      const parsed = parseP2pMessage(evt.data);
      if (parsed) {
        this.callbacks.onMessage?.(parsed);
      }
    };
    ch.onclose = () => {
      if (this.state !== 'closed') {
        this.updateState('closed');
      }
    };
    ch.onerror = () => {
      this.updateState('error');
    };
  }

  /**
   * Host step 1: generates a compact encoded offer token containing SDP + host name.
   */
  public async createOffer(meta: { hostName: string }): Promise<string> {
    this.updateState('creating_offer');
    const pc = this.createPeerConnection();
    const ch = pc.createDataChannel(DATA_CHANNEL_LABEL, { ordered: true });
    this.bindDataChannel(ch);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGatheringComplete(pc);

    const sdp = pc.localDescription?.sdp;
    if (!sdp) {
      this.updateState('error');
      throw new Error('Failed to generate WebRTC offer SDP.');
    }

    this.updateState('awaiting_answer');
    return encodeP2pSignal({
      v: 1,
      type: 'offer',
      sdp,
      hostName: meta.hostName,
    });
  }

  /**
   * Host step 2: accepts the guest's answer token and resolves when the DataChannel opens.
   */
  public async acceptAnswer(answerToken: string): Promise<{ guestName?: string }> {
    if (!this.pc) {
      throw new Error('Offer has not been created yet.');
    }
    const decoded = await decodeP2pSignal(answerToken);
    if (!decoded || decoded.type !== 'answer') {
      throw new Error('Invalid answer signal.');
    }

    this.updateState('awaiting_open');

    const openPromise = new Promise<void>((resolve, reject) => {
      if (this.channel?.readyState === 'open') {
        this.updateState('connected');
        resolve();
        return;
      }
      const timer = window.setTimeout(() => {
        reject(new Error('Timed out waiting for P2P DataChannel to open.'));
      }, 15000);
      const prevCh = this.channel;
      if (prevCh) {
        this.bindDataChannel(prevCh, () => {
          window.clearTimeout(timer);
          resolve();
        });
      }
    });

    await this.pc.setRemoteDescription({ type: 'answer', sdp: decoded.sdp });
    await openPromise;
    return { guestName: decoded.guestName };
  }

  /**
   * Guest flow: imports host's offer token, produces an answer token, and prepares DataChannel.
   */
  public async acceptOfferAndCreateAnswer(
    offerToken: string,
    guestName: string
  ): Promise<{
    answerToken: string;
    hostName: string;
  }> {
    const decoded = await decodeP2pSignal(offerToken);
    if (!decoded || decoded.type !== 'offer') {
      throw new Error('Invalid offer signal.');
    }

    this.updateState('creating_answer');
    const pc = this.createPeerConnection();
    pc.ondatachannel = (evt) => {
      this.bindDataChannel(evt.channel);
    };

    await pc.setRemoteDescription({ type: 'offer', sdp: decoded.sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceGatheringComplete(pc);

    const sdp = pc.localDescription?.sdp;
    if (!sdp) {
      this.updateState('error');
      throw new Error('Failed to generate WebRTC answer SDP.');
    }

    const answerToken = await encodeP2pSignal({
      v: 1,
      type: 'answer',
      sdp,
      guestName,
    });

    this.updateState('awaiting_open');
    return {
      answerToken,
      hostName: decoded.hostName || 'Host',
    };
  }

  public send(msg: P2pMatchMessage): boolean {
    if (!this.channel || this.channel.readyState !== 'open') {
      return false;
    }
    try {
      this.channel.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  public close(): void {
    this.updateState('closed');
    try {
      this.channel?.close();
    } catch {
      // Ignore close errors
    }
    try {
      this.pc?.close();
    } catch {
      // Ignore close errors
    }
    this.channel = null;
    this.pc = null;
  }
}
