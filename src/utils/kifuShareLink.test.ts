import { describe, it, expect } from 'vitest';
import {
  buildKifuShareUrl,
  decodeKifuSharePayload,
  encodeKifuSharePayload,
  extractImportTokenFromHash,
  KifuSharePayload,
  MAX_QR_URL_LENGTH,
  sharePayloadToKifuRecord,
} from './kifuShareLink';

describe('kifuShareLink', () => {
  it('round-trips a payload with plain fallback and compression', async () => {
    const sample: KifuSharePayload = {
      v: 1,
      t: 'Test Match',
      s: 'Player A',
      g: 'Player B',
      d: '2026-11-30',
      m: '7g7f 3c3d 2g2f 8c8d 2f2e 8d8e',
    };

    const plainToken = await encodeKifuSharePayload(sample, false);
    expect(plainToken.startsWith('p:')).toBe(true);
    const decodedPlain = await decodeKifuSharePayload(plainToken);
    expect(decodedPlain).toEqual(sample);

    const autoToken = await encodeKifuSharePayload(sample, true);
    const decodedAuto = await decodeKifuSharePayload(autoToken);
    expect(decodedAuto).toEqual(sample);
  });

  it('detects QR length limit for very long move sequences', async () => {
    const shortMoves = '7g7f 3c3d 2g2f 8c8d';
    const shortResult = await buildKifuShareUrl(
      { v: 1, m: shortMoves },
      'https://example.com/'
    );
    expect(shortResult.isQrCompatible).toBe(true);
    expect(shortResult.url.length).toBeLessThanOrEqual(MAX_QR_URL_LENGTH);

    // Build high-entropy move/metadata sequence so compressed output still exceeds MAX_QR_URL_LENGTH
    const longTokens: string[] = [];
    let seed = 0x12345678;
    const files = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
    const ranks = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
    const promo = ['', '+'];
    for (let i = 0; i < 900; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const f1 = files[seed % 9];
      const r1 = ranks[(seed >>> 4) % 9];
      const f2 = files[(seed >>> 8) % 9];
      const r2 = ranks[(seed >>> 12) % 9];
      const pr = promo[(seed >>> 16) & 1];
      longTokens.push(`${f1}${r1}${f2}${r2}${pr}`);
    }
    const longResult = await buildKifuShareUrl(
      { v: 1, t: 'Ultra Long Match', m: longTokens.join(' ') },
      'https://example.com/'
    );
    expect(longResult.url.length).toBeGreaterThan(MAX_QR_URL_LENGTH);
    expect(longResult.isQrCompatible).toBe(false);
  });

  it('extracts import token from URL hash cleanly', () => {
    expect(extractImportTokenFromHash('#import=z:abc_123-XYZ')).toBe('z:abc_123-XYZ');
    expect(extractImportTokenFromHash('#foo=1&import=p%3Ahello_world')).toBe(
      'p:hello_world'
    );
    expect(extractImportTokenFromHash('#other=1')).toBeNull();
    expect(extractImportTokenFromHash('')).toBeNull();
  });

  it('reconstructs a complete KifuRecord from share payload', () => {
    const payload: KifuSharePayload = {
      v: 1,
      t: 'Friendly Match',
      s: 'SentePlayer',
      g: 'GotePlayer',
      d: '2026-11-30',
      m: '7g7f 3c3d 2g2f',
    };
    const rec = sharePayloadToKifuRecord(payload, { importTag: '#shared' });
    expect(rec.title).toBe('Friendly Match');
    expect(rec.senteName).toBe('SentePlayer');
    expect(rec.goteName).toBe('GotePlayer');
    expect(rec.matchDate).toBe('2026-11-30');
    expect(rec.totalPlies).toBe(3);
    expect(rec.source).toBe('import');
    expect(rec.gameKind).toBe('self');
    expect(rec.tags).toEqual(['#shared']);
    expect(rec.rawKif).toContain('７六歩');
    expect(rec.contentHash.length).toBeGreaterThan(0);
  });
});
