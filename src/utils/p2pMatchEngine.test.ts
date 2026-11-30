import { describe, it, expect } from 'vitest';
import {
  decodeP2pSignal,
  encodeP2pSignal,
  P2pSignalPayload,
  parseP2pMessage,
} from './p2pMatchEngine';

describe('p2pMatchEngine', () => {
  it('round-trips WebRTC offer and answer signals (compressed & plain)', async () => {
    const offer: P2pSignalPayload = {
      v: 1,
      type: 'offer',
      sdp: 'v=0\r\no=- 123456 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n',
      hostName: 'HostPlayer',
      hostSide: 0,
      timeControl: { baseTimeMin: 5, byoyomiSec: 10, fischerSec: 0 },
    };

    const plain = await encodeP2pSignal(offer, false);
    expect(plain.startsWith('p2p1p:')).toBe(true);
    expect(await decodeP2pSignal(plain)).toEqual(offer);

    const compressed = await encodeP2pSignal(offer, true);
    expect(await decodeP2pSignal(compressed)).toEqual(offer);

    const answer: P2pSignalPayload = {
      v: 1,
      type: 'answer',
      sdp: 'v=0\r\no=- 7890 2 IN IP4 127.0.0.1\r\n',
      guestName: 'GuestPlayer',
    };
    const encodedAnswer = await encodeP2pSignal(answer, true);
    expect(await decodeP2pSignal(encodedAnswer)).toEqual(answer);
  });

  it('rejects malformed or wrong-prefix signal tokens', async () => {
    expect(await decodeP2pSignal('')).toBeNull();
    expect(await decodeP2pSignal('p2p1p:not-valid-base64!!!')).toBeNull();
    expect(await decodeP2pSignal('z:different_prefix')).toBeNull();
  });

  it('validates incoming P2P DataChannel messages strictly', () => {
    expect(parseP2pMessage(JSON.stringify({ kind: 'hello', name: 'Alice', side: 0 }))).toEqual({
      kind: 'hello',
      name: 'Alice',
      side: 0,
    });
    expect(parseP2pMessage(JSON.stringify({ kind: 'move', usi: '7g7f', ply: 1 }))).toEqual({
      kind: 'move',
      usi: '7g7f',
      ply: 1,
    });
    expect(parseP2pMessage(JSON.stringify({ kind: 'resign' }))).toEqual({ kind: 'resign' });
    expect(parseP2pMessage(JSON.stringify({ kind: 'undo_request', ply: 4 }))).toEqual({
      kind: 'undo_request',
      ply: 4,
    });
    expect(parseP2pMessage(JSON.stringify({ kind: 'undo_response', accepted: true }))).toEqual({
      kind: 'undo_response',
      accepted: true,
    });
    expect(parseP2pMessage(JSON.stringify({ kind: 'rematch_request' }))).toEqual({
      kind: 'rematch_request',
    });
    expect(parseP2pMessage(JSON.stringify({ kind: 'rematch_accept' }))).toEqual({
      kind: 'rematch_accept',
    });

    // Invalid cases
    expect(parseP2pMessage('not json')).toBeNull();
    expect(parseP2pMessage(JSON.stringify({ kind: 'move', usi: '', ply: 1 }))).toBeNull();
    expect(parseP2pMessage(JSON.stringify({ kind: 'move', usi: '7g7f', ply: 0 }))).toBeNull();
    expect(parseP2pMessage(JSON.stringify({ kind: 'unknown' }))).toBeNull();
  });
});
