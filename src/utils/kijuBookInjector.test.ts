import { describe, expect, it } from 'vitest';
import {
  buildKijuBookFromOpeningTree,
  buildKijuBookFromTacticsNotes,
} from './kijuBookInjector';
import { OpeningTreeIndex } from './openingTreeIndex';
import { TacticsNoteItem } from '../types/tacticsNote';

describe('kijuBookInjector', () => {
  it('converts TacticsNoteItem into YaneuraOu #YANEURAOU-DB2016 1.00 book text', () => {
    const item: TacticsNoteItem = {
      id: 'tactic-1',
      title: 'Test Tactic',
      tag: 'test',
      summary: 'test',
      category: 'custom',
      moves: ['▲7六歩', '△3四歩', '▲2六歩'],
      jkfJson: JSON.stringify({
        header: {},
        moves: [
          {},
          { move: { from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, color: 0, piece: 'FU' } },
          { move: { from: { x: 3, y: 3 }, to: { x: 3, y: 4 }, color: 1, piece: 'FU' } },
          { move: { from: { x: 2, y: 7 }, to: { x: 2, y: 6 }, color: 0, piece: 'FU' } },
        ],
      }),
      updatedAt: '2026-12-25T00:00:00.000Z',
    };
    const db = buildKijuBookFromTacticsNotes([item]);
    expect(db).toContain('#YANEURAOU-DB2016 1.00');
    expect(db).toContain('sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1');
    expect(db).toContain('7g7f none 0 1 100');
    expect(db).toContain('3c3d none 0 1 100');
    expect(db).toContain('2g2f none 0 1 100');
  });

  it('converts OpeningTreeIndex with standard or inverse (unexplored-first) weights', () => {
    const index: OpeningTreeIndex = {
      version: 1,
      indexedGameIds: ['g1', 'g2', 'g3', 'g4'],
      root: {
        ply: 0,
        usi: 'root',
        japaneseMove: '平手初期局面',
        sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1',
        gameIds: ['g1', 'g2', 'g3', 'g4'],
        children: [
          {
            ply: 1,
            usi: '7g7f',
            japaneseMove: '▲７六歩',
            sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2',
            gameIds: ['g1', 'g2', 'g3'],
            children: [],
          },
          {
            ply: 1,
            usi: '5g5f',
            japaneseMove: '▲５六歩',
            sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/4P4/PPPP1PPPP/1B5R1/LNSGKGSNL w - 2',
            gameIds: ['g4'],
            children: [],
          },
        ],
      },
    };

    const normalDb = buildKijuBookFromOpeningTree(index);
    expect(normalDb).toContain('7g7f none 0 1 3');
    expect(normalDb).toContain('5g5f none 0 1 1');

    const weakFirstDb = buildKijuBookFromOpeningTree(index, {
      preferWeakOrUnexplored: true,
    });
    expect(weakFirstDb).toContain('7g7f none 0 1 1');
    expect(weakFirstDb).toContain('5g5f none 0 1 3');
  });
});
