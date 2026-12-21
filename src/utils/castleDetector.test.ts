import { describe, it, expect } from 'vitest';
import {
  detectCastleCompletionPlies,
  detectCastlesFromSfen,
} from './castleDetector';

const INITIAL_SFEN =
  'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';

describe('castleDetector', () => {
  it('returns null for both sides on initial position', () => {
    const res = detectCastlesFromSfen(INITIAL_SFEN);
    expect(res.sente).toBeNull();
    expect(res.gote).toBeNull();
  });

  it('detects Sente Mino castle', () => {
    // Sente: K@2h, S@3h, G@4i
    const sfen = '9/9/9/9/9/9/9/6SK1/5G3 b - 1';
    const res = detectCastlesFromSfen(sfen);
    expect(res.sente?.id).toBe('mino');
    expect(res.gote).toBeNull();
  });

  it('detects Gote Mino castle via 180-degree symmetry', () => {
    // Gote: k@8b, s@7b, g@6a
    const sfen = '3g5/1ks6/9/9/9/9/9/9/9 w - 1';
    const res = detectCastlesFromSfen(sfen);
    expect(res.sente).toBeNull();
    expect(res.gote?.id).toBe('mino');
  });

  it('prioritizes Takamino and Ginkanmuri over base Mino', () => {
    // Takamino: K@2h, S@3h, G@3g, G@4i
    const takaminoSfen = '9/9/9/9/9/9/6G2/6SK1/5G3 b - 1';
    expect(detectCastlesFromSfen(takaminoSfen).sente?.id).toBe('takamino');

    // Ginkanmuri: K@2h, S@2g, G@3h
    const ginkanmuriSfen = '9/9/9/9/9/9/7S1/6GK1/5G3 b - 1';
    expect(detectCastlesFromSfen(ginkanmuriSfen).sente?.id).toBe('ginkanmuri');
  });

  it('detects Kin-Yagura and Kata-Yagura', () => {
    const kinYagura = '9/9/9/9/9/9/2SG5/1KG6/9 b - 1';
    expect(detectCastlesFromSfen(kinYagura).sente?.id).toBe('kin_yagura');

    const kataYagura = '9/9/9/9/9/9/2S6/1KG6/9 b - 1';
    expect(detectCastlesFromSfen(kataYagura).sente?.id).toBe('kata_yagura');
  });

  it('detects Ibisha Anaguma, Furibisha Anaguma, Elmo, Funa, Gangi, and Nakazumai', () => {
    expect(
      detectCastlesFromSfen('9/9/9/9/9/9/9/7S1/6G1K b - 1').sente?.id
    ).toBe('anaguma_ibisha');
    expect(
      detectCastlesFromSfen('9/9/9/9/9/9/9/1S7/K1G6 b - 1').sente?.id
    ).toBe('anaguma_furibisha');
    expect(
      detectCastlesFromSfen('9/9/9/9/9/9/9/2SG5/2K6 b - 1').sente?.id
    ).toBe('elmo');
    expect(
      detectCastlesFromSfen('9/9/9/9/9/9/9/2K1G4/2SG5 b - 1').sente?.id
    ).toBe('funa');
    expect(
      detectCastlesFromSfen('9/9/9/9/9/9/3S5/2G1G4/3K5 b - 1').sente?.id
    ).toBe('gangi');
    expect(
      detectCastlesFromSfen('9/9/9/9/9/9/9/3GKG3/9 b - 1').sente?.id
    ).toBe('nakazumai');
  });

  it('detectCastleCompletionPlies returns first completion ply', () => {
    const sfens = [
      INITIAL_SFEN,
      '9/9/9/9/9/9/9/6SK1/5G3 b - 1', // ply 1: Sente Mino
      '3g5/1ks6/9/9/9/9/9/6SK1/5G3 w - 1', // ply 2: Gote Mino
    ];
    const res = detectCastleCompletionPlies(sfens);
    expect(res.sente?.ply).toBe(1);
    expect(res.sente?.castle.id).toBe('mino');
    expect(res.gote?.ply).toBe(2);
    expect(res.gote?.castle.id).toBe('mino');
  });
});
