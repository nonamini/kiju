import { describe, it, expect } from 'vitest';
import {
  decodeP2pSignal,
  DEFAULT_P2P_LOBBY_RULES,
  encodeP2pSignal,
  expandDataChannelSdp,
  minifyDataChannelSdp,
  P2pLobbyRules,
  P2pSignalPayload,
  parseP2pMessage,
} from './p2pMatchEngine';

describe('p2pMatchEngine', () => {
  it('round-trips simplified WebRTC offer and answer signals (compressed & plain)', async () => {
    const offer: P2pSignalPayload = {
      v: 1,
      type: 'offer',
      sdp: 'v=0\r\no=- 123456 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n',
      hostName: 'HostPlayer',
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

  it('minifies and expands realistic WebRTC DataChannel SDP into compact p2p2z tokens', async () => {
    const realisticSdp = [
      'v=0',
      'o=- 8123456789012345 2 IN IP4 127.0.0.1',
      's=-',
      't=0 0',
      'a=group:BUNDLE 0',
      'a=extmap-allow-mixed',
      'a=msid-semantic: WMS',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
      'c=IN IP4 0.0.0.0',
      'a=ice-ufrag:AbCdEfGh',
      'a=ice-pwd:1234567890abcdefghijklmn',
      'a=ice-options:trickle',
      'a=fingerprint:sha-256 AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
      'a=setup:actpass',
      'a=mid:0',
      'a=sctp-port:5000',
      'a=max-message-size:262144',
      'a=candidate:111 1 tcp 1518280447 192.168.1.10 9 typ host tcptype active generation 0',
      'a=candidate:222 1 udp 2113937151 192.168.1.10 54321 typ host generation 0 network-id 1',
      'a=candidate:333 1 udp 1677729535 203.0.113.5 60000 typ srflx raddr 192.168.1.10 rport 54321 generation 0',
      '',
    ].join('\r\n');

    const minified = minifyDataChannelSdp(realisticSdp);
    expect(minified).not.toBeNull();
    expect(minified?.c.length).toBe(2); // TCP candidate dropped, 2 UDP candidates kept
    expect(minified?.c[0]).toContain('typ srflx'); // srflx prioritized first

    const expanded = minified ? expandDataChannelSdp(minified) : '';
    expect(expanded).toContain('a=ice-ufrag:AbCdEfGh');
    expect(expanded).toContain('a=ice-pwd:1234567890abcdefghijklmn');
    expect(expanded).toContain('a=fingerprint:sha-256 AA:BB:CC:DD:');

    const token = await encodeP2pSignal({
      v: 1,
      type: 'offer',
      sdp: realisticSdp,
      hostName: 'Host',
    });
    expect(token.startsWith('p2p2z:')).toBe(true);
    expect(token.length).toBeLessThan(350);

    const decoded = await decodeP2pSignal(token);
    expect(decoded?.type).toBe('offer');
    expect(decoded?.hostName).toBe('Host');
    expect(decoded?.sdp).toContain('a=ice-ufrag:AbCdEfGh');
    expect(decoded?.sdp).toContain('typ srflx');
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

    // Lobby rule agreement messages
    const customRules: P2pLobbyRules = {
      ...DEFAULT_P2P_LOBBY_RULES,
      hostSide: 1,
      hintLimit: 3,
      allowUndo: false,
    };
    expect(parseP2pMessage(JSON.stringify({ kind: 'rules_update', rules: customRules }))).toEqual({
      kind: 'rules_update',
      rules: customRules,
    });
    expect(parseP2pMessage(JSON.stringify({ kind: 'ready_state', ready: true }))).toEqual({
      kind: 'ready_state',
      ready: true,
    });
    expect(parseP2pMessage(JSON.stringify({ kind: 'start_game', rules: customRules }))).toEqual({
      kind: 'start_game',
      rules: customRules,
    });

    // Invalid cases
    expect(parseP2pMessage('not json')).toBeNull();
    expect(parseP2pMessage(JSON.stringify({ kind: 'move', usi: '', ply: 1 }))).toBeNull();
    expect(parseP2pMessage(JSON.stringify({ kind: 'move', usi: '7g7f', ply: 0 }))).toBeNull();
    expect(parseP2pMessage(JSON.stringify({ kind: 'rules_update', rules: { hostSide: 2 } }))).toBeNull();
    expect(parseP2pMessage(JSON.stringify({ kind: 'ready_state', ready: 'yes' }))).toBeNull();
    expect(parseP2pMessage(JSON.stringify({ kind: 'unknown' }))).toBeNull();
  });
});
