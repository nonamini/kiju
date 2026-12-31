import { describe, it, expect } from 'vitest';
import { buildPositionFactDossier } from './positionCommentaryDossier';
import {
  buildDeterministicFallbackCommentary,
  buildGroundedCommentaryPrompt,
} from './positionAiCommentary';

describe('positionAiCommentary', () => {
  const sampleDossier = buildPositionFactDossier({
    sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1',
    ply: 0,
    evaluation: {
      scoreCp: 50,
      depth: 10,
      bestMove: '7g7f',
      evaluatedAt: '2026-12-31T00:00:00Z',
      candidates: [{ multipv: 1, usi: '7g7f', scoreCp: 50, pv: ['7g7f', '3c3d'] }],
    },
  });

  it('builds strict zero-fabrication prompt containing dossier JSON', () => {
    const { systemPrompt, userPrompt } = buildGroundedCommentaryPrompt(sampleDossier);
    expect(systemPrompt).toContain('STRICT ZERO-FABRICATION RULE');
    expect(userPrompt).toContain('7g7f');
    expect(userPrompt).toContain('"winRateSentePct"');
  });

  it('generates deterministic 3-perspective fallback commentary', () => {
    const res = buildDeterministicFallbackCommentary(sampleDossier);
    expect(res.source).toBe('deterministic-fallback');
    expect(res.overall).toContain('50 cp');
    expect(res.sente).toContain('▲先手向け');
    expect(res.gote).toContain('△後手向け');
  });

  it('generates game-over commentary when position is checkmate', () => {
    const mateDossier = buildPositionFactDossier({
      sfen: '4k4/4G4/4P4/9/9/9/9/9/4K4 w - 1',
      ply: 55,
      evaluation: {
        scoreCp: 30000,
        isMate: true,
        matePly: 0,
        depth: 10,
        evaluatedAt: '2026-12-31T00:00:00Z',
      },
    });
    const res = buildDeterministicFallbackCommentary(mateDossier);
    expect(res.overall).toContain('終局');
    expect(res.overall).toContain('▲先手勝ち');
  });
});
