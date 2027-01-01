import { describe, it, expect } from 'vitest';
import { buildPositionFactDossier } from './positionCommentaryDossier';

describe('buildPositionFactDossier', () => {
  it('builds dossier with Multi-PV candidates and null-move opponent threat', () => {
    const dossier = buildPositionFactDossier({
      sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1',
      ply: 0,
      evaluation: {
        scoreCp: 45,
        depth: 10,
        bestMove: '7g7f',
        evaluatedAt: '2026-12-31T00:00:00Z',
        candidates: [
          { multipv: 1, usi: '7g7f', scoreCp: 45, pv: ['7g7f', '3c3d'] },
          { multipv: 2, usi: '2g2f', scoreCp: 35, pv: ['2g2f', '8c8d'] },
        ],
      },
      nullMoveEval: {
        scoreCp: -60,
        depth: 6,
        bestMove: '3c3d',
        pv: ['3c3d', '2g2f'],
        evaluatedAt: '2026-12-31T00:00:00Z',
      },
    });

    expect(dossier.sideToMove).toBe('b');
    expect(dossier.inCheck).toBe(false);
    expect(dossier.topCandidates.length).toBe(2);
    expect(dossier.topCandidates[0]?.moveJp).toContain('７六歩');
    expect(dossier.opponentThreat.skippedInCheck).toBe(false);
    expect(dossier.opponentThreat.threatMoveJp).toContain('３四歩');
  });

  it('skips null-move threat safely when side to move is in check', () => {
    const dossier = buildPositionFactDossier({
      sfen: '4k4/9/9/9/9/9/9/4r4/4K4 b - 1',
      ply: 40,
      evaluation: {
        scoreCp: -300,
        depth: 8,
        bestMove: '5i5h',
        evaluatedAt: '2026-12-31T00:00:00Z',
      },
      nullMoveEval: {
        scoreCp: -30000,
        isMate: true,
        matePly: 1,
        depth: 4,
        bestMove: '5h5i',
        evaluatedAt: '2026-12-31T00:00:00Z',
      },
    });

    expect(dossier.inCheck).toBe(true);
    expect(dossier.opponentThreat.skippedInCheck).toBe(true);
    expect(dossier.opponentThreat.threatMoveJp).toBeUndefined();
  });

  it('detects checkmate game-over position cleanly even without evaluation', () => {
    const dossier = buildPositionFactDossier({
      sfen: '4k4/4G4/4P4/9/9/9/9/9/4K4 w - 1',
      ply: 55,
    });
    expect(dossier.isGameOver).toBe(true);
    expect(dossier.winner).toBe('sente');
    expect(dossier.focalFacts.some((f) => f.includes('終局局面'))).toBe(true);
  });

  it('extracts keyMoments (blunders and good swings) from evalHistory', () => {
    const evalHistory = new Map([
      [9, { scoreCp: 100, depth: 8, evaluatedAt: '2026-12-31T00:00:00Z' }],
      [10, { scoreCp: 650, depth: 8, evaluatedAt: '2026-12-31T00:00:00Z' }],
    ]);
    const dossier = buildPositionFactDossier({
      sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1',
      ply: 10,
      evalHistory,
    });
    expect(dossier.keyMoments.length).toBe(1);
    expect(dossier.keyMoments[0]?.ply).toBe(10);
    expect(dossier.keyMoments[0]?.kind).toBe('blunder');
  });
});
