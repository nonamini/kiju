import { describe, expect, it } from 'vitest';
import type { SavedStudioGame } from '../../utils/studioKifuStorage';
import {
  buildMainlineTreeFromGames,
  filterGamesByKindScope,
  findAncestorIdsInTree,
  layoutOrganicTree,
  pruneTreeForProgressiveExpansion,
} from './JosekiTreeVisualizer';

function makeGame(
  id: string,
  gameKind: SavedStudioGame['gameKind'],
  openingLine: NonNullable<SavedStudioGame['openingLine']>
): SavedStudioGame {
  const now = '2026-11-16T00:00:00.000Z';
  return {
    id,
    title: `Game ${id}`,
    senteName: 'Sente',
    goteName: 'Gote',
    openingId: 'kakugawari',
    openingName: '角換わり',
    totalPlies: openingLine.length,
    forkCount: 0,
    jkfJson: '{}',
    tags: [],
    gameKind,
    openingLine,
    createdAt: now,
    updatedAt: now,
  };
}

describe('JosekiTreeVisualizer gameKind scope & overlay counts (Issue #73)', () => {
  const sharedMove = { usi: '7g7f', japaneseMove: '▲７六歩', sfen: 'sfen-1' };
  const proBranch = { usi: '8c8d', japaneseMove: '△８四歩', sfen: 'sfen-pro' };
  const selfBranch = { usi: '3c3d', japaneseMove: '△３四歩', sfen: 'sfen-self' };

  const games: SavedStudioGame[] = [
    makeGame('pro-1', 'pro', [sharedMove, proBranch]),
    makeGame('self-1', 'self', [sharedMove, selfBranch]),
    makeGame('other-1', 'other', [sharedMove]),
  ];

  it('filters games by scope without mutating source data', () => {
    expect(filterGamesByKindScope(games, 'pro').map((g) => g.id)).toEqual([
      'pro-1',
    ]);
    expect(filterGamesByKindScope(games, 'self').map((g) => g.id)).toEqual([
      'self-1',
    ]);
    expect(filterGamesByKindScope(games, 'all').map((g) => g.id)).toEqual([
      'pro-1',
      'self-1',
      'other-1',
    ]);
  });

  it('tracks proCount, selfCount, and otherCount across shared and diverged nodes', () => {
    const root = buildMainlineTreeFromGames(games, 30);
    expect(root.proCount).toBe(1);
    expect(root.selfCount).toBe(1);
    expect(root.otherCount).toBe(1);

    const node1 = root.children.find((c) => c.usi === '7g7f');
    expect(node1?.proCount).toBe(1);
    expect(node1?.selfCount).toBe(1);
    expect(node1?.otherCount).toBe(1);

    const proNode = node1?.children.find((c) => c.usi === '8c8d');
    expect(proNode?.proCount).toBe(1);
    expect(proNode?.selfCount).toBe(0);
    expect(proNode?.moveHistory).toEqual(['▲７六歩', '△８四歩']);

    const selfNode = node1?.children.find((c) => c.usi === '3c3d');
    expect(selfNode?.proCount).toBe(0);
    expect(selfNode?.selfCount).toBe(1);
  });

  it('lays out nodes left-to-right by ply without vertical sibling overlap (#93)', () => {
    const root = buildMainlineTreeFromGames(games, 30);
    const { nodes } = layoutOrganicTree(root, 1000, 700);
    const ply0 = nodes.find((n) => n.ply === 0);
    const ply1 = nodes.find((n) => n.usi === '7g7f');
    const proLeaf = nodes.find((n) => n.usi === '8c8d');
    const selfLeaf = nodes.find((n) => n.usi === '3c3d');

    expect(ply0?.x).toBeDefined();
    expect(ply1?.x).toBeDefined();
    expect(proLeaf?.x).toBeDefined();
    expect((ply0?.x ?? 0) < (ply1?.x ?? 0)).toBe(true);
    expect((ply1?.x ?? 0) < (proLeaf?.x ?? 0)).toBe(true);
    expect(Math.abs((proLeaf?.y ?? 0) - (selfLeaf?.y ?? 0))).toBeGreaterThanOrEqual(46);
  });

  it('prunes tree for progressive drill-down and expands targeted branches (#94)', () => {
    const root = buildMainlineTreeFromGames(games, 30);
    const collapsed = pruneTreeForProgressiveExpansion(root, new Set(), 1, 2, false);
    const ply1 = collapsed.children.find((c) => c.usi === '7g7f');
    expect(ply1).toBeDefined();
    expect(ply1?.children.length).toBe(0);
    expect(ply1?.hiddenChildCount).toBe(2);

    const expanded = pruneTreeForProgressiveExpansion(
      root,
      new Set(ply1 ? [ply1.id] : []),
      1,
      2,
      false
    );
    const expandedPly1 = expanded.children.find((c) => c.usi === '7g7f');
    expect(expandedPly1?.children.length).toBe(2);
    expect(expandedPly1?.hiddenChildCount).toBe(0);

    const all = pruneTreeForProgressiveExpansion(root, new Set(), 1, 2, true);
    const allPly1 = all.children.find((c) => c.usi === '7g7f');
    expect(allPly1?.children.length).toBe(2);
    expect(allPly1?.hiddenChildCount).toBe(0);
  });

  it('finds ancestor path to target node for bookmark jump (#95)', () => {
    const root = buildMainlineTreeFromGames(games, 30);
    const ply1 = root.children.find((c) => c.usi === '7g7f');
    const proLeaf = ply1?.children.find((c) => c.usi === '8c8d');
    expect(proLeaf).toBeDefined();

    const path = proLeaf ? findAncestorIdsInTree(root, proLeaf.id) : null;
    expect(path).toEqual([root.id, ply1?.id, proLeaf?.id]);
    expect(findAncestorIdsInTree(root, 'non-existent-node')).toBeNull();
  });
});
