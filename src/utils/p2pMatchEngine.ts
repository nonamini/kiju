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
const DATA_CHANNEL_LABEL = 'kiju-p2p-v1';
const ICE_GATHER_TIMEOUT_MS = 4000;
const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export const MAX_P2P_QR_LENGTH = 1800;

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
