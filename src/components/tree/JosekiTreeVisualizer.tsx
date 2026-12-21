/**
 * Joseki Tree Visualizer (大樹ビジュアライザー).
 * Displays games branching out upwards like a real organic tree from the initial Hirate root (◇).
 * Strictly mainline only, cut off at maxPly (default 30) or when single-game leaf is reached.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useEffect, useMemo, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useDeviceLayout } from '../../hooks/useDeviceLayout';
import { auth } from '../../services/firebase';
import { ensureKifuRecordPayload } from '../../services/firestoreKifuSync';
import { loadAppSettings } from '../../utils/appSettingsStorage';
import { extractOpeningLineFromJkf } from '../../utils/kifuOpeningLine';
import { updateKifuRecord } from '../../utils/kifuRecordStorage';
import { SavedStudioGame } from '../../utils/studioKifuStorage';
import {
  buildOrSyncOpeningTreeIndex,
  OpeningTreeIndexNode,
} from '../../utils/openingTreeIndex';
import { CastleMatch, detectCastlesFromSfen } from '../../utils/castleDetector';
import { buildTranspositionMap } from '../../utils/treeTranspositionLinks';
import {
  deleteTreeNodeBookmark,
  loadTreeNodeBookmarks,
  saveTreeNodeBookmark,
  TreeNodeBookmark,
} from '../../utils/treeBookmarkStorage';
import { loadKifuRecords } from '../../utils/kifuRecordStorage';
import {
  buildBlunderCountMap,
  computeNodeHeatmapStyle,
  type TreeHeatmapMode,
} from '../../utils/treeHeatmap';

export interface VisualTreeNode {
  id: string;
  ply: number;
  usi: string;
  japaneseMove: string;
  sfen: string;
  gameCount: number;
  gameTitles: string[];
  gameIds: string[];
  senteWins: number;
  goteWins: number;
  draws: number;
  proCount: number;
  selfCount: number;
  otherCount: number;
  children: VisualTreeNode[];
  // History flow from root to this node (e.g. ["▲７六歩", "△３四歩", ...])
  moveHistory?: string[];
  // Path sequence between the parent branch node and this node (compressed moves)
  pathSegmentMoves?: string[];
  // Layout coordinates for SVG rendering
  x?: number;
  y?: number;
  isMainline?: boolean;
  // Node categorization
  isBranchPoint?: boolean;
  isLeaf?: boolean;
  hiddenChildCount?: number;
  castleBadge?: { sente?: CastleMatch; gote?: CastleMatch };
}

export type TreeGameKindScope = 'pro' | 'self' | 'all';

export function filterGamesByKindScope(
  games: SavedStudioGame[],
  scope: TreeGameKindScope
): SavedStudioGame[] {
  if (scope === 'all') return games;
  return games.filter((g) => (g.gameKind ?? 'other') === scope);
}

export interface JosekiTreeVisualizerProps {
  games: SavedStudioGame[];
  maxPlyLimit?: number;
  onSelectPosition?: (sfen: string, gameId?: string, ply?: number) => void;
  onOpenGame?: (game: SavedStudioGame, initialPly?: number) => void;
  onClose?: () => void;
}

/**
 * Extracts strictly the mainline moves from each saved game and merges them
 * into an organic tree branching upwards from root (ply 0).
 */
export function buildMainlineTreeFromGames(
  games: SavedStudioGame[],
  maxPly: number = 30
): VisualTreeNode {
  const index = buildOrSyncOpeningTreeIndex(games);
  const gamesMap = new Map<string, SavedStudioGame>();
  for (const g of games) {
    gamesMap.set(g.id, g);
  }

  const convertNode = (
    idxNode: OpeningTreeIndexNode,
    history: string[],
    parentSenteCastle?: string,
    parentGoteCastle?: string
  ): VisualTreeNode => {
    const scopedGames: SavedStudioGame[] = [];
    for (const gid of idxNode.gameIds) {
      const g = gamesMap.get(gid);
      if (g) scopedGames.push(g);
    }
    const nextHistory = idxNode.ply === 0 ? history : [...history, idxNode.japaneseMove || idxNode.usi];
    const detected = idxNode.ply > 0 ? detectCastlesFromSfen(idxNode.sfen) : { sente: null, gote: null };
    const newlySente = detected.sente && detected.sente.id !== parentSenteCastle ? detected.sente : undefined;
    const newlyGote = detected.gote && detected.gote.id !== parentGoteCastle ? detected.gote : undefined;
    const nextSenteId = detected.sente?.id ?? parentSenteCastle;
    const nextGoteId = detected.gote?.id ?? parentGoteCastle;
    const children =
      idxNode.ply >= maxPly
        ? []
        : idxNode.children
            .map((c) => convertNode(c, nextHistory, nextSenteId, nextGoteId))
            .filter((c) => c.gameCount > 0);

    return {
      id: idxNode.ply === 0 ? 'root-hirate' : `node-${idxNode.ply}-${idxNode.usi}`,
      ply: idxNode.ply,
      usi: idxNode.ply === 0 ? '' : idxNode.usi,
      japaneseMove: idxNode.japaneseMove,
      sfen: idxNode.sfen,
      gameCount: scopedGames.length,
      gameTitles: scopedGames.map((g) => g.title),
      gameIds: scopedGames.map((g) => g.id),
      senteWins: scopedGames.filter((g) => g.winner === 'sente').length,
      goteWins: scopedGames.filter((g) => g.winner === 'gote').length,
      draws: scopedGames.filter((g) => g.winner === 'draw' || g.winner === 'unknown').length,
      proCount: scopedGames.filter((g) => (g.gameKind ?? 'other') === 'pro').length,
      selfCount: scopedGames.filter((g) => (g.gameKind ?? 'other') === 'self').length,
      otherCount: scopedGames.filter((g) => (g.gameKind ?? 'other') === 'other').length,
      moveHistory: nextHistory,
      castleBadge: newlySente || newlyGote ? { sente: newlySente, gote: newlyGote } : undefined,
      children,
    };
  };

  return convertNode(index.root, []);
}


/**
 * Compresses the full unbranching linear paths into a Branch-Only Tree (Radix/Patricia style).
 * Only:
 * 1. Root (ply 0)
 * 2. Nodes where children.length > 1 (Actual branch divergence point)
 * 3. Terminal leaf nodes (when a branch ends or reaches depth limit)
 * are kept as visible nodes. All intermediate single-child steps are compressed into the edge/path.
 */
export function compressTreeToBranchPoints(
  fullRoot: VisualTreeNode,
  minBranchGames: number = 2
): VisualTreeNode {
  function buildCompressedNode(
    rawNode: VisualTreeNode,
    accumulatedSegmentMoves: string[]
  ): VisualTreeNode {
    // If rawNode has exactly 1 child, and it is not the root node,
    // we bypass this node and compress into child until a branch point (children > 1) or leaf (children === 0) is found
    if (rawNode.ply > 0 && rawNode.children.length === 1 && rawNode.children[0]) {
      const singleChild = rawNode.children[0];
      return buildCompressedNode(singleChild, [...accumulatedSegmentMoves, rawNode.japaneseMove]);
    }

    const currentSegmentMoves = rawNode.ply === 0 
      ? [] 
      : [...accumulatedSegmentMoves, rawNode.japaneseMove];

    const compressed: VisualTreeNode = {
      id: rawNode.id,
      ply: rawNode.ply,
      usi: rawNode.usi,
      japaneseMove: rawNode.japaneseMove,
      sfen: rawNode.sfen,
      gameCount: rawNode.gameCount,
      gameTitles: [...rawNode.gameTitles],
      gameIds: [...rawNode.gameIds],
      senteWins: rawNode.senteWins,
      goteWins: rawNode.goteWins,
      draws: rawNode.draws,
      proCount: rawNode.proCount,
      selfCount: rawNode.selfCount,
      otherCount: rawNode.otherCount,
      isMainline: rawNode.isMainline,
      isBranchPoint: rawNode.children.length > 1,
      isLeaf: rawNode.children.length === 0,
      moveHistory: rawNode.moveHistory || [],
      pathSegmentMoves: currentSegmentMoves,
      castleBadge: rawNode.castleBadge,
      children: [],
    };

    // Recursively compress children meeting minBranchGames (2 for pro/all, 1 for personal study)
    compressed.children = rawNode.children
      .filter((child) => child.gameCount >= minBranchGames)
      .map((child) => buildCompressedNode(child, []));
    compressed.isBranchPoint = compressed.children.length > 1;
    compressed.isLeaf = compressed.children.length === 0;

    return compressed;
  }

  return buildCompressedNode(fullRoot, []);
}

/**
 * Prunes a compressed tree for progressive drill-down expansion.
 * Limits initial visible depth and expands only branches whose ancestor IDs are in expandedNodeIds.
 */
export function pruneTreeForProgressiveExpansion(
  root: VisualTreeNode,
  expandedNodeIds: ReadonlySet<string>,
  initialDepth: number,
  expandStep: number,
  expandAll: boolean
): VisualTreeNode {
  const clonePruned = (node: VisualTreeNode, remainingDepth: number): VisualTreeNode => {
    const isExpandedHere = expandedNodeIds.has(node.id);
    const effectiveDepth = isExpandedHere
      ? Math.max(remainingDepth, expandStep)
      : remainingDepth;

    if (!expandAll && effectiveDepth <= 0 && node.children.length > 0) {
      return {
        ...node,
        children: [],
        hiddenChildCount: node.children.length,
      };
    }

    return {
      ...node,
      hiddenChildCount: 0,
      children: node.children.map((child) => clonePruned(child, effectiveDepth - 1)),
    };
  };

  return clonePruned(root, initialDepth);
}

/**
 * Computes 2D horizontal tree coordinates (Root on the left, branches growing right)
 * with collision-free leaf spacing for branch-point compressed trees.
 */
export function findAncestorIdsInTree(
  root: VisualTreeNode,
  targetId: string
): string[] | null {
  if (root.id === targetId) return [root.id];
  for (const child of root.children) {
    const subPath = findAncestorIdsInTree(child, targetId);
    if (subPath) {
      return [root.id, ...subPath];
    }
  }
  return null;
}

export function layoutOrganicTree(
  root: VisualTreeNode,
  viewWidth: number = 1000,
  viewHeight: number = 700
): { nodes: VisualTreeNode[]; links: Array<{ source: VisualTreeNode; target: VisualTreeNode }> } {
  const allNodes: VisualTreeNode[] = [];
  const allLinks: Array<{ source: VisualTreeNode; target: VisualTreeNode }> = [];

  const leftMargin = viewWidth < 700 ? 48 : 80;
  const rightMargin = viewWidth < 700 ? 64 : 100;
  const topMargin = 56;
  const bottomMargin = 56;
  const usableWidth = Math.max(120, viewWidth - leftMargin - rightMargin);
  const usableHeight = Math.max(120, viewHeight - topMargin - bottomMargin);

  let maxPlyFound = 0;
  const countLeaves = (node: VisualTreeNode): number => {
    if (node.ply > maxPlyFound) maxPlyFound = node.ply;
    if (node.children.length === 0) return 1;
    return node.children.reduce((sum, child) => sum + countLeaves(child), 0);
  };
  const leafCount = Math.max(1, countLeaves(root));

  const getX = (ply: number): number => {
    if (maxPlyFound === 0) return leftMargin;
    return leftMargin + (ply / maxPlyFound) * usableWidth;
  };

  const minNodeGapY = 46;
  const stepY =
    leafCount > 1 ? Math.max(minNodeGapY, usableHeight / (leafCount - 1)) : 0;

  let leafIndex = 0;
  const assignCoords = (node: VisualTreeNode) => {
    node.x = getX(node.ply);
    allNodes.push(node);

    if (node.children.length === 0) {
      node.y = leafIndex * stepY;
      leafIndex += 1;
      return;
    }

    node.children.forEach((child) => {
      allLinks.push({ source: node, target: child });
      assignCoords(child);
    });

    const firstChild = node.children[0];
    const lastChild = node.children[node.children.length - 1];
    if (firstChild?.y !== undefined && lastChild?.y !== undefined) {
      node.y = (firstChild.y + lastChild.y) / 2;
    } else {
      node.y = 0;
    }
  };

  assignCoords(root);

  const totalSpanY = (leafCount - 1) * stepY;
  const yOffset = viewHeight / 2 - totalSpanY / 2;
  allNodes.forEach((node) => {
    node.y = (node.y ?? 0) + yOffset;
  });

  return { nodes: allNodes, links: allLinks };
}

export const JosekiTreeVisualizer: React.FC<JosekiTreeVisualizerProps> = ({
  games,
  maxPlyLimit = 30,
  onSelectPosition,
  onOpenGame,
  onClose,
}) => {
  const { t } = useTranslation();
  const [depthLimit, setDepthLimit] = useState<number>(maxPlyLimit);
  const [scope, setScope] = useState<TreeGameKindScope>(
    () => loadAppSettings().treeDefaultGameKindScope ?? 'pro'
  );
  const [heatmapMode, setHeatmapMode] = useState<TreeHeatmapMode>('default');
  const [showWantedBadges, setShowWantedBadges] = useState<boolean>(true);
  const blunderCountByGameId = useMemo(
    () => buildBlunderCountMap(loadKifuRecords()),
    [games]
  );
  const [selectedNode, setSelectedNode] = useState<VisualTreeNode | null>(null);
  const [hoveredNode, setHoveredNode] = useState<VisualTreeNode | null>(null);
  const [hydratedGames, setHydratedGames] = useState<SavedStudioGame[]>(games);
  const [isHydrating, setIsHydrating] = useState<boolean>(false);

  useEffect(() => {
    setHydratedGames(games);
    const missing = games.filter(
      (g) =>
        (!g.openingLine || g.openingLine.length === 0) &&
        (!g.jkfJson || g.jkfJson === '{}')
    );
    if (missing.length === 0) {
      setIsHydrating(false);
      return;
    }

    let cancelled = false;
    setIsHydrating(true);
    const uid = auth?.currentUser?.uid;

    void (async () => {
      const updates = new Map<string, SavedStudioGame>();
      for (const g of missing) {
        if (cancelled) break;
        const full = await ensureKifuRecordPayload(uid, g.id);
        if (!full || !full.jkfJson || full.jkfJson === '{}') continue;
        const openingLine =
          full.openingLine && full.openingLine.length > 0
            ? full.openingLine
            : extractOpeningLineFromJkf(full.jkfJson);
        if (openingLine.length > 0 && (!full.openingLine || full.openingLine.length === 0)) {
          updateKifuRecord(g.id, { openingLine });
        }
        updates.set(g.id, {
          ...g,
          jkfJson: full.jkfJson,
          openingLine,
        });
      }
      if (!cancelled && updates.size > 0) {
        setHydratedGames((prev) => prev.map((g) => updates.get(g.id) ?? g));
      }
      if (!cancelled) {
        setIsHydrating(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [games]);

  const scopeCounts = useMemo(
    () => ({
      pro: hydratedGames.filter((g) => (g.gameKind ?? 'other') === 'pro').length,
      self: hydratedGames.filter((g) => (g.gameKind ?? 'other') === 'self').length,
      all: hydratedGames.length,
    }),
    [hydratedGames]
  );

  const scopedGames = useMemo(
    () => filterGamesByKindScope(hydratedGames, scope),
    [hydratedGames, scope]
  );

  // Pan and Zoom transform state
  const { device } = useDeviceLayout();
  const isMobile = device === 'mobile';
  const initialExpandDepth = isMobile ? 2 : 3;
  const expandStep = isMobile ? 2 : 3;
  const [expandedNodeIds, setExpandedNodeIds] = useState<Set<string>>(() => new Set());
  const [expandAll, setExpandAll] = useState<boolean>(false);
  const [bookmarks, setBookmarks] = useState<TreeNodeBookmark[]>(() => loadTreeNodeBookmarks());
  const bookmarksById = useMemo(
    () => new Map(bookmarks.map((b) => [b.nodeId, b])),
    [bookmarks]
  );
  const [isEditingBookmark, setIsEditingBookmark] = useState<boolean>(false);
  const [bookmarkNameDraft, setBookmarkNameDraft] = useState<string>('');
  const [bookmarkMemoDraft, setBookmarkMemoDraft] = useState<string>('');
  const [pendingJumpNodeId, setPendingJumpNodeId] = useState<string | null>(null);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    setExpandedNodeIds(new Set());
    setExpandAll(false);
  }, [scope, depthLimit]);

  const compressedTreeRoot = useMemo(() => {
    const fullTree = buildMainlineTreeFromGames(scopedGames, depthLimit);
    const minBranchGames = scope === 'self' ? 1 : 2;
    return compressTreeToBranchPoints(fullTree, minBranchGames);
  }, [scopedGames, depthLimit, scope]);

  const treeRoot = useMemo(
    () =>
      pruneTreeForProgressiveExpansion(
        compressedTreeRoot,
        expandedNodeIds,
        initialExpandDepth,
        expandStep,
        expandAll
      ),
    [compressedTreeRoot, expandedNodeIds, initialExpandDepth, expandStep, expandAll]
  );

  const viewWidth = isMobile ? 560 : 1200;
  const viewHeight = isMobile ? 820 : 750;

  const { nodes, links } = useMemo(() => {
    return layoutOrganicTree(treeRoot, viewWidth, viewHeight);
  }, [treeRoot, viewWidth, viewHeight]);

  const transpositionMap = useMemo(() => buildTranspositionMap(nodes), [nodes]);

  useEffect(() => {
    setIsEditingBookmark(false);
  }, [selectedNode?.id]);

  const handleJumpToBookmark = (bookmark: TreeNodeBookmark) => {
    if (bookmark.ply > depthLimit) {
      const nextDepth = [15, 25, 35, 50].find((p) => p >= bookmark.ply) ?? 50;
      setDepthLimit(nextDepth);
    }
    const ancestorIds = findAncestorIdsInTree(compressedTreeRoot, bookmark.nodeId);
    if (ancestorIds) {
      setExpandedNodeIds((prev) => {
        const next = new Set(prev);
        ancestorIds.forEach((id) => next.add(id));
        return next;
      });
    } else if (scope !== 'all') {
      setScope('all');
    }
    setPendingJumpNodeId(bookmark.nodeId);
  };

  useEffect(() => {
    if (!pendingJumpNodeId) return;
    const ancestorIds = findAncestorIdsInTree(compressedTreeRoot, pendingJumpNodeId);
    if (ancestorIds) {
      const missing = ancestorIds.some((id) => !expandedNodeIds.has(id));
      if (missing) {
        setExpandedNodeIds((prev) => {
          const next = new Set(prev);
          ancestorIds.forEach((id) => next.add(id));
          return next;
        });
        return;
      }
    }
    const targetNode = nodes.find((n) => n.id === pendingJumpNodeId);
    if (targetNode && targetNode.x !== undefined && targetNode.y !== undefined) {
      setSelectedNode(targetNode);
      setHoveredNode(null);
      setPan({
        x: viewWidth / 2 - targetNode.x * zoom,
        y: viewHeight / 2 - targetNode.y * zoom,
      });
      setPendingJumpNodeId(null);
    }
  }, [pendingJumpNodeId, compressedTreeRoot, expandedNodeIds, nodes, zoom, viewWidth, viewHeight]);

  // Handle Drag / Pan
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPan({
      x: e.clientX - dragStartRef.current.x,
      y: e.clientY - dragStartRef.current.y,
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
    setZoom((prev) => Math.min(Math.max(0.4, prev * zoomFactor), 3.0));
  };

  const resetView = () => {
    setPan({ x: 0, y: 0 });
    setZoom(1);
  };

  // Touch event support for mobile drag / pan
  const touchStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const touchDistanceRef = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1 && e.touches[0]) {
      setIsDragging(true);
      touchStartRef.current = {
        x: e.touches[0].clientX - pan.x,
        y: e.touches[0].clientY - pan.y,
      };
      touchDistanceRef.current = null;
    } else if (e.touches.length === 2 && e.touches[0] && e.touches[1]) {
      // Pinch to zoom initialization
      setIsDragging(false);
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      touchDistanceRef.current = Math.hypot(dx, dy);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 1 && isDragging && e.touches[0]) {
      setPan({
        x: e.touches[0].clientX - touchStartRef.current.x,
        y: e.touches[0].clientY - touchStartRef.current.y,
      });
    } else if (e.touches.length === 2 && e.touches[0] && e.touches[1] && touchDistanceRef.current !== null) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const factor = dist / touchDistanceRef.current;
      if (Math.abs(factor - 1) > 0.02) {
        setZoom((prev) => Math.min(Math.max(0.4, prev * factor), 3.0));
        touchDistanceRef.current = dist;
      }
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
    touchDistanceRef.current = null;
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 select-none overflow-hidden relative font-sans">
      {/* Top Toolbar: Responsive layout for mobile & desktop */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between px-3 sm:px-4 py-2 sm:py-3 bg-slate-900/95 border-b border-amber-950/40 z-20 shrink-0 gap-2">
        <div className="flex items-center justify-between w-full sm:w-auto">
          <div className="flex items-center gap-2">
            <span className="text-lg sm:text-xl">🌳</span>
            <div>
              <h2 className="text-xs sm:text-sm font-bold bg-gradient-to-r from-amber-200 to-amber-500 bg-clip-text text-transparent truncate max-w-[200px] sm:max-w-none">
                棋樹 (Joseki Tree) 総合大樹ビジュアライザー
              </h2>
              <p className="text-[10px] sm:text-[11px] text-slate-400">
                {t('tree.visualizer.games_count', '表示中 {{shown}} 局 / 全 {{total}} 局の本譜枝分かれ展開', {
                  shown: scopedGames.length,
                  total: hydratedGames.length,
                })}
                {isHydrating && (
                  <span className="ml-2 text-amber-300">
                    ⏳ {t('tree.visualizer.loading_kifu_data', '棋譜データ読込中...')}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Close button for mobile at header corner */}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="sm:hidden px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-bold transition"
            >
              ✕
            </button>
          )}
        </div>

        {/* Scope Selector, Depth Limit & Zoom Controls */}
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 text-xs w-full sm:w-auto pb-0.5 sm:pb-0">
          <div
            role="group"
            aria-label="Tree Game Kind Scope"
            className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 shrink-0"
          >
            {(
              [
                { id: 'pro', label: '🏯 プロのみ', count: scopeCounts.pro },
                { id: 'self', label: '👤 自分のみ', count: scopeCounts.self },
                { id: 'all', label: '🔀 すべて', count: scopeCounts.all },
              ] as const
            ).map((item) => {
              const active = scope === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setScope(item.id);
                    setSelectedNode(null);
                    setHoveredNode(null);
                  }}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-bold transition ${
                    active
                      ? 'bg-amber-600 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  {item.label} ({item.count})
                </button>
              );
            })}
          </div>

          {scope === 'all' && (
            <div className="flex items-center gap-2 text-[10px] text-slate-300 bg-slate-950/80 px-2.5 py-1 rounded-xl border border-slate-800 shrink-0">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                一致
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-sky-400" />
                プロ
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                自分
              </span>
            </div>
          )}

          <div className="flex items-center gap-1 bg-slate-950/90 px-1.5 py-1 rounded-xl border border-slate-800 shrink-0">
            {(
              [
                { id: 'default', label: t('tree_heatmap.mode_default') },
                { id: 'win_rate', label: t('tree_heatmap.mode_win_rate') },
                { id: 'mastery', label: t('tree_heatmap.mode_mastery') },
                { id: 'blunder_rate', label: t('tree_heatmap.mode_blunder_rate') },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setHeatmapMode(m.id)}
                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                  heatmapMode === m.id
                    ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowWantedBadges((v) => !v)}
              className={`ml-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                showWantedBadges
                  ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                  : 'border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              ! {t('tree_heatmap.wanted_badge_toggle')}
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 bg-slate-950 px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl border border-slate-800 shrink-0">
            <span className="text-slate-400 font-semibold text-[11px] sm:text-xs">
              {t('tree.visualizer.display_label', '表示:')}
            </span>
            {[15, 25, 35, 50].map((ply) => (
              <button
                type="button"
                key={`ply-${ply}`}
                onClick={() => setDepthLimit(ply)}
                className={`px-1.5 sm:px-2 py-0.5 rounded text-[11px] sm:text-xs font-bold transition ${
                  depthLimit === ply
                    ? 'bg-amber-600 text-slate-950 shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
              >
                {t('studio.match.plies_count', '{{count}} 手', { count: ply })}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, z * 1.15))}
              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
              title={t('tree.visualizer.zoom_in_title', '拡大')}
            >
              ＋
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, z * 0.85))}
              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
              title={t('tree.visualizer.zoom_out_title', '縮小')}
            >
              －
            </button>
            <button
              type="button"
              onClick={resetView}
              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
              title={t('tree.visualizer.reset_view_title', '表示位置リセット')}
            >
              {t('tree.visualizer.reset_btn', 'リセット')}
            </button>
            <button
              type="button"
              onClick={() => {
                setExpandAll((prev) => !prev);
                setExpandedNodeIds(new Set());
              }}
              className={`px-2 py-0.5 rounded text-xs font-semibold transition ${
                expandAll
                  ? 'bg-emerald-600/30 border border-emerald-400/60 text-emerald-200'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
              }`}
            >
              {expandAll
                ? t('tree_page.collapse_btn')
                : t('tree_page.expand_all_btn')}
            </button>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="hidden sm:inline-flex px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-bold transition shrink-0"
            >
              閉じる ✕
            </button>
          )}
        </div>
      </div>

      {/* Top Bookmark Jump Bar (#95) */}
      {bookmarks.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto px-3 sm:px-4 py-1.5 bg-slate-900/80 border-b border-slate-800/80 z-20 shrink-0">
          <span className="text-[11px] font-bold text-amber-300 shrink-0">
            🏷️ {t('tree_page.bookmarks_label')}
          </span>
          {bookmarks.map((bm) => (
            <button
              key={bm.nodeId}
              type="button"
              onClick={() => handleJumpToBookmark(bm)}
              title={bm.memo || bm.japaneseMove}
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border transition shrink-0 flex items-center gap-1 ${
                selectedNode?.id === bm.nodeId
                  ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                  : 'bg-slate-950/80 border-slate-700 text-slate-300 hover:border-amber-500/60 hover:text-amber-200'
              }`}
            >
              <span>{bm.name}</span>
              <span className="text-[10px] font-mono text-slate-400">
                {bm.ply}
                {t('tree_page.ply_suffix')}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Main Interactive Canvas / SVG Area */}
      <div
        className="flex-1 relative cursor-grab active:cursor-grabbing overflow-hidden bg-radial from-slate-900 to-slate-950 touch-none"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <svg
          className="w-full h-full pointer-events-auto"
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          preserveAspectRatio="xMidYMid meet"
          onClick={() => {
            setSelectedNode(null);
            setHoveredNode(null);
          }}
        >
          <defs>
            {/* Linear gradients for tree branch links */}
            <linearGradient id="trunkGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#d97706" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#fbbf24" stopOpacity="0.9" />
            </linearGradient>
            <linearGradient id="branchGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#475569" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#64748b" stopOpacity="0.7" />
            </linearGradient>
            <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
          </defs>

          {/* Root Transform Group for Pan & Zoom */}
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Tree Branch Links (Curved Beziers from bottom to top) */}
            {links.map((link, idx) => {
              const sx = link.source.x ?? 0;
              const sy = link.source.y ?? 0;
              const tx = link.target.x ?? 0;
              const ty = link.target.y ?? 0;
              const isMain = link.target.isMainline;

              // Cubic bezier left-to-right curve
              const midX = (sx + tx) / 2;
              const d = `M ${sx} ${sy} C ${midX} ${sy}, ${midX} ${ty}, ${tx} ${ty}`;

              // Stroke width proportional to gameCount
              const strokeWidth = Math.max(
                1.5,
                Math.min(8, (link.target.gameCount / Math.max(1, scopedGames.length)) * 12)
              );

              const targetHasPro = link.target.proCount > 0;
              const targetHasSelf = link.target.selfCount > 0;
              const linkStroke =
                scope === 'all'
                  ? targetHasPro && targetHasSelf
                    ? '#10b981'
                    : targetHasPro
                      ? '#38bdf8'
                      : targetHasSelf
                        ? '#f59e0b'
                        : '#475569'
                  : isMain
                    ? Math.abs(sy - ty) < 1
                      ? '#f59e0b'
                      : 'url(#trunkGrad)'
                    : '#64748b';

              return (
                <path
                  key={`link-${idx}`}
                  d={d}
                  fill="none"
                  stroke={linkStroke}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  className="transition-all duration-300 hover:stroke-amber-400"
                />
              );
            })}

            {/* Tree Nodes (Circles & Diamonds) */}
            {(() => {
              const focusNode = hoveredNode ?? selectedNode;
              const group = focusNode ? transpositionMap.get(focusNode.id) : undefined;
              if (!focusNode || !group) return null;
              const fx = focusNode.x ?? 0;
              const fy = focusNode.y ?? 0;
              return group.nodeIds
                .filter((id) => id !== focusNode.id)
                .map((peerId) => {
                  const peer = nodes.find((n) => n.id === peerId);
                  if (!peer) return null;
                  const px = peer.x ?? 0;
                  const py = peer.y ?? 0;
                  const mx = (fx + px) / 2;
                  const my = Math.min(fy, py) - 40;
                  return (
                    <path
                      key={`tp-arc-${focusNode.id}-${peerId}`}
                      d={`M ${fx} ${fy} Q ${mx} ${my} ${px} ${py}`}
                      fill="none"
                      stroke="#c084fc"
                      strokeWidth={2}
                      strokeDasharray="5,4"
                      opacity={0.85}
                      className="pointer-events-none"
                    />
                  );
                });
            })()}
            {nodes.map((node) => {
              const nx = node.x ?? 0;
              const ny = node.y ?? 0;
              const isRoot = node.ply === 0;
              const isBranch = node.isBranchPoint;
              const isHovered = hoveredNode?.id === node.id;
              const isSelected = selectedNode?.id === node.id;

              // Size based on adoption frequency & role (branch points are emphasized)
              const ratio = node.gameCount / Math.max(1, scopedGames.length);
              const radius = isRoot
                ? 14
                : isBranch
                ? Math.max(12, Math.min(26, 10 + ratio * 24))
                : Math.max(8, Math.min(18, 6 + ratio * 16));

              // Sente vs Gote win coloring (sente wins = warm amber, gote wins = cool cyan)
              const sentePct = node.gameCount > 0 ? (node.senteWins / node.gameCount) : 0.5;
              const hasPro = node.proCount > 0;
              const hasSelf = node.selfCount > 0;
              const overlayFill =
                hasPro && hasSelf
                  ? '#047857'
                  : hasPro
                    ? '#0369a1'
                    : hasSelf
                      ? '#b45309'
                      : '#64748b';
              const overlayStroke =
                hasPro && hasSelf
                  ? '#34d399'
                  : hasPro
                    ? '#38bdf8'
                    : hasSelf
                      ? '#fbbf24'
                      : '#64748b';

              return (
                <g
                  key={node.id}
                  transform={`translate(${nx}, ${ny})`}
                  className="cursor-pointer transition-transform duration-200"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedNode(node);
                    // Single click selects node to view details / select candidate games
                  }}
                  onMouseEnter={() => setHoveredNode(node)}
                  onMouseLeave={() => setHoveredNode(null)}
                >
                  {/* Outer pulse circle for selected/hovered */}
                  {(isSelected || isHovered) && (
                    <circle
                      r={radius + 6}
                      fill="none"
                      stroke="#fbbf24"
                      strokeWidth={2}
                      className="animate-pulse"
                    />
                  )}

                  {/* Node Shape: Root is Diamond (◇), others are Circles (○) */}
                  {transpositionMap.has(node.id) && (
                    <text
                      x={radius + 6}
                      y={-radius + 2}
                      textAnchor="middle"
                      className="text-[11px] font-bold fill-purple-300 select-none pointer-events-none"
                    >
                      ⇄
                    </text>
                  )}
                  {(node.castleBadge?.sente || node.castleBadge?.gote) && (
                    <text
                      y={radius + 14}
                      textAnchor="middle"
                      className="text-[10px] font-bold fill-amber-300 select-none pointer-events-none"
                    >
                      {node.castleBadge.sente
                        ? `${node.castleBadge.sente.icon}▲${t(node.castleBadge.sente.nameKey)}`
                        : `${node.castleBadge.gote?.icon ?? '🏯'}△${t(node.castleBadge.gote?.nameKey ?? '')}`}
                    </text>
                  )}
                  {isRoot ? (
                    <polygon
                      points="0,-14 14,0 0,14 -14,0"
                      fill="#d97706"
                      stroke="#fef3c7"
                      strokeWidth={2}
                      filter="url(#glow)"
                    />
                  ) : (
                    (() => {
                      const heatmapStyle = computeNodeHeatmapStyle(
                        node,
                        heatmapMode,
                        blunderCountByGameId
                      );
                      const defaultFill =
                        scope === 'all'
                          ? overlayFill
                          : sentePct > 0.6
                            ? '#b45309'
                            : sentePct < 0.4
                              ? '#0369a1'
                              : '#1e293b';
                      const defaultStroke =
                        scope === 'all'
                          ? overlayStroke
                          : isBranch
                            ? '#fbbf24'
                            : '#64748b';

                      return (
                        <>
                          <circle
                            r={radius}
                            fill={
                              heatmapMode !== 'default'
                                ? heatmapStyle.fill
                                : defaultFill
                            }
                            stroke={
                              isSelected
                                ? '#f59e0b'
                                : heatmapMode !== 'default'
                                  ? heatmapStyle.stroke
                                  : defaultStroke
                            }
                            strokeWidth={
                              isHovered || isSelected ? 3 : isBranch ? 2.5 : 1.5
                            }
                            filter={
                              isBranch || node.isMainline
                                ? 'url(#glow)'
                                : undefined
                            }
                          />
                          {showWantedBadges && heatmapStyle.isWanted && (
                            <g transform={`translate(${radius}, ${-radius})`}>
                              <circle
                                r={6}
                                fill="#e11d48"
                                stroke="#fff1f2"
                                strokeWidth={1.2}
                              />
                              <text
                                textAnchor="middle"
                                dy="0.35em"
                                fill="#ffffff"
                                fontSize={8}
                                fontWeight="bold"
                              >
                                !
                              </text>
                            </g>
                          )}
                        </>
                      );
                    })()
                  )}

                  {/* Node Label: Move Kanji Text */}
                  <text
                    y={isRoot ? 24 : radius + 12}
                    textAnchor="middle"
                    className={`text-[10px] font-bold select-none pointer-events-none ${
                      isSelected
                        ? 'fill-amber-300 font-extrabold'
                        : isHovered
                        ? 'fill-white'
                        : isBranch
                        ? 'fill-amber-200 font-bold'
                        : 'fill-slate-400'
                    }`}
                  >
                    {isRoot ? '◇ 平手' : node.japaneseMove}
                  </text>

                  {/* Branch indicator or Game count badge */}
                  {!isRoot && (
                    <text
                      y={3}
                      textAnchor="middle"
                      className="text-[9px] font-mono font-bold fill-white/90 select-none pointer-events-none"
                    >
                      {node.gameCount > 1 ? node.gameCount : isBranch ? '★' : ''}
                    </text>
                  )}

                  {/* Bookmark tag icon only on node (#95) */}
                  {bookmarksById.has(node.id) && (
                    <g transform={`translate(${-radius - 4}, ${-radius - 4})`} className="pointer-events-none">
                      <title>{bookmarksById.get(node.id)?.name}</title>
                      <circle cx={0} cy={0} r={8} fill="#78350f" stroke="#fbbf24" strokeWidth={1.2} />
                      <text y={3} textAnchor="middle" className="text-[9px] select-none">
                        🏷️
                      </text>
                    </g>
                  )}

                  {/* Progressive drill-down +N branch badge */}
                  {(node.hiddenChildCount ?? 0) > 0 && (
                    <g
                      transform={`translate(${radius + 18}, 0)`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedNodeIds((prev) => {
                          const next = new Set(prev);
                          next.add(node.id);
                          return next;
                        });
                      }}
                    >
                      <title>
                        {t('tree_page.expand_branch_tooltip', {
                          count: node.hiddenChildCount ?? 0,
                        })}
                      </title>
                      <rect
                        x={-13}
                        y={-10}
                        width={26}
                        height={20}
                        rx={10}
                        fill="#065f46"
                        stroke="#34d399"
                        strokeWidth={1.5}
                      />
                      <text
                        y={3.5}
                        textAnchor="middle"
                        className="text-[10px] font-mono font-extrabold fill-emerald-200 select-none pointer-events-none"
                      >
                        +{node.hiddenChildCount}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
        </svg>

        {/* Floating Detail Tooltip Card (Hover or Selected) */}
        {(hoveredNode || selectedNode) && (
          <div
            onWheel={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className="absolute left-2 right-2 sm:right-auto sm:left-4 bottom-2 sm:bottom-4 p-3 sm:p-4 rounded-2xl bg-slate-900/95 border border-amber-900/40 shadow-2xl backdrop-blur-md max-w-none sm:max-w-md w-auto sm:w-full z-30 pointer-events-auto space-y-2.5 sm:space-y-3 animate-fade-in text-xs max-h-[60vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2 truncate pr-2">
                <span className="text-base">{hoveredNode?.isBranchPoint ? '🔀' : '📍'}</span>
                <span className="font-bold text-amber-300 text-sm truncate">
                  {hoveredNode?.ply ?? selectedNode?.ply}手目:{' '}
                  {hoveredNode?.japaneseMove ?? selectedNode?.japaneseMove}
                </span>
                {(hoveredNode || selectedNode)?.isBranchPoint && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-950 text-amber-400 border border-amber-800 font-bold shrink-0">
                    分岐点
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-mono text-slate-400">
                  {hoveredNode?.gameCount ?? selectedNode?.gameCount} 局通過
                </span>
                {/* Close card button */}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedNode(null);
                    setHoveredNode(null);
                  }}
                  className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 hover:text-slate-200 text-xs"
                  title={t('common.close', '閉じる')}
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Node Bookmark / Naming Section (#95) */}
            {(() => {
              const activeNode = isEditingBookmark && selectedNode ? selectedNode : (hoveredNode || selectedNode);
              if (!activeNode) return null;
              const existingBookmark = bookmarksById.get(activeNode.id);

              if (isEditingBookmark && selectedNode) {
                return (
                  <div className="space-y-1.5 bg-slate-950/80 p-2.5 rounded-xl border border-amber-500/40">
                    <input
                      type="text"
                      value={bookmarkNameDraft}
                      onChange={(e) => setBookmarkNameDraft(e.target.value)}
                      placeholder={t('tree_page.bookmark_name_placeholder')}
                      maxLength={40}
                      className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-400"
                    />
                    <input
                      type="text"
                      value={bookmarkMemoDraft}
                      onChange={(e) => setBookmarkMemoDraft(e.target.value)}
                      placeholder={t('tree_page.bookmark_memo_placeholder')}
                      maxLength={160}
                      className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-[11px] focus:outline-none focus:border-amber-400"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsEditingBookmark(false)}
                        className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px]"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={!bookmarkNameDraft.trim()}
                        onClick={() => {
                          const updated = saveTreeNodeBookmark({
                            nodeId: selectedNode.id,
                            name: bookmarkNameDraft,
                            memo: bookmarkMemoDraft,
                            ply: selectedNode.ply,
                            japaneseMove: selectedNode.japaneseMove,
                            sfen: selectedNode.sfen,
                          });
                          setBookmarks(updated);
                          setIsEditingBookmark(false);
                        }}
                        className="px-2.5 py-0.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold text-[11px]"
                      >
                        {t('common.save')}
                      </button>
                    </div>
                  </div>
                );
              }

              if (existingBookmark) {
                return (
                  <div className="bg-amber-950/30 border border-amber-500/40 rounded-xl p-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-amber-200 truncate">
                        🏷️ {existingBookmark.name}
                      </div>
                      {existingBookmark.memo && (
                        <div className="text-[11px] text-slate-300 mt-0.5 break-words">
                          {existingBookmark.memo}
                        </div>
                      )}
                    </div>
                    {selectedNode?.id === activeNode.id && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setBookmarkNameDraft(existingBookmark.name);
                            setBookmarkMemoDraft(existingBookmark.memo);
                            setIsEditingBookmark(true);
                          }}
                          className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px]"
                        >
                          {t('tree_page.bookmark_edit_btn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBookmarks(deleteTreeNodeBookmark(existingBookmark.nodeId));
                          }}
                          className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-rose-900/60 text-rose-300 text-[10px]"
                        >
                          {t('tree_page.bookmark_delete_btn')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              }

              if (selectedNode?.id === activeNode.id) {
                return (
                  <button
                    type="button"
                    onClick={() => {
                      setBookmarkNameDraft('');
                      setBookmarkMemoDraft('');
                      setIsEditingBookmark(true);
                    }}
                    className="w-full py-1.5 px-2.5 rounded-xl bg-slate-950/70 hover:bg-slate-800 border border-slate-800 hover:border-amber-500/40 text-amber-300 text-[11px] font-semibold flex items-center justify-center gap-1 transition"
                  >
                    <span>🏷️</span>
                    <span>{t('tree_page.bookmark_add_btn')}</span>
                  </button>
                );
              }

              return null;
            })()}

            {/* Transposition (Merged Position) Links (#243) */}
            {(() => {
              if (!selectedNode) return null;
              const tpGroup = transpositionMap.get(selectedNode.id);
              if (!tpGroup) return null;
              const peers = tpGroup.nodeIds
                .filter((id) => id !== selectedNode.id)
                .map((id) => nodes.find((n) => n.id === id))
                .filter((n): n is VisualTreeNode => Boolean(n));
              if (peers.length === 0) return null;
              return (
                <div className="p-2.5 rounded-lg bg-purple-950/30 border border-purple-500/30 space-y-1.5 text-xs">
                  <div className="font-bold text-purple-300 flex items-center gap-1">
                    <span>⇄</span>
                    <span>{t('tree.transposition_title')}</span>
                  </div>
                  <div className="text-[11px] text-slate-300">
                    {t('tree.transposition_merged_stats', {
                      games: tpGroup.totalGameCount,
                      winRate: tpGroup.senteWinRatePct,
                    })}
                  </div>
                  <div className="text-[10px] text-slate-400">{t('tree.transposition_jump')}</div>
                  <div className="flex flex-wrap gap-1">
                    {peers.map((peer) => (
                      <button
                        key={`tp-jump-${peer.id}`}
                        type="button"
                        onClick={() => setSelectedNode(peer)}
                        className="px-2 py-0.5 rounded bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/40 text-purple-200 text-[10px] font-semibold transition"
                      >
                        {peer.ply}手目 {peer.japaneseMove}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Move trajectory leading up to this point (そこに至る棋譜の流れ) */}
            {(() => {
              const n = hoveredNode || selectedNode;
              if (!n) return null;
              const history = n.moveHistory || [];
              if (history.length === 0) return null;

              return (
                <div className="space-y-1 bg-slate-950/70 p-2.5 rounded-xl border border-slate-800/80">
                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold">
                    <span>📜 {t('tree.visualizer.flow_to_here', 'そこに至る棋譜の流れ:')}</span>
                    <span className="text-[10px] text-amber-500 font-mono">
                      {t('tree.visualizer.total_moves_count', '全 {{count}} 手', { count: history.length })}
                    </span>
                  </div>
                  <div className="max-h-20 overflow-y-auto text-[11px] font-mono leading-relaxed text-amber-100 flex flex-wrap gap-1 pr-1">
                    {history.map((m, idx) => (
                      <span
                        key={idx}
                        className={`px-1 rounded ${
                          idx === history.length - 1
                            ? 'bg-amber-500 text-slate-950 font-bold'
                            : 'bg-slate-900 text-slate-300'
                        }`}
                      >
                        {idx + 1}.{m}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Wins Breakdown Bar */}
            {(() => {
              const n = hoveredNode || selectedNode;
              if (!n || n.gameCount === 0) return null;
              const sPct = Math.round((n.senteWins / n.gameCount) * 100);
              const gPct = Math.round((n.goteWins / n.gameCount) * 100);
              return (
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span className="text-amber-400">
                      {t('tree.visualizer.sente_win_stat', '▲ 先手勝: {{count}} ({{pct}}%)', {
                        count: n.senteWins,
                        pct: sPct,
                      })}
                    </span>
                    <span className="text-sky-400">
                      {t('tree.visualizer.gote_win_stat', '△ 後手勝: {{count}} ({{pct}}%)', {
                        count: n.goteWins,
                        pct: gPct,
                      })}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden flex">
                    <div style={{ width: `${sPct}%` }} className="bg-amber-500" />
                    <div style={{ width: `${gPct}%` }} className="bg-sky-500" />
                  </div>
                </div>
              );
            })()}

            {/* Games Passed Through This Node */}
            <div className="space-y-1 pt-1">
              <span className="text-[10px] font-semibold text-slate-400">
                {t('tree.visualizer.target_games_count', '対象対局 ({{count}}局):', {
                  count: (hoveredNode || selectedNode)?.gameIds.length ?? 0,
                })}
              </span>
              <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] font-mono text-slate-300 pr-1">
                {(() => {
                  const n = hoveredNode || selectedNode;
                  if (!n) return null;
                  return n.gameIds.map((gId, i) => {
                    const gameObj = hydratedGames.find((g) => g.id === gId);
                    const rawTitle =
                      gameObj?.title && gameObj.title !== gId
                        ? gameObj.title
                        : gameObj && (gameObj.senteName || gameObj.goteName)
                          ? `${gameObj.senteName} vs ${gameObj.goteName}`
                          : n.gameTitles[i] && n.gameTitles[i] !== gId
                            ? n.gameTitles[i]
                            : gId;
                    return (
                      <div
                        key={gId}
                        className="p-1.5 rounded-lg bg-slate-950/70 border border-slate-800/80 hover:border-amber-500/50 flex items-center justify-between gap-1 group transition"
                      >
                        <span className="truncate text-slate-300 group-hover:text-amber-200">
                          • {rawTitle}
                        </span>
                        {onOpenGame && gameObj && (
                          <button
                            type="button"
                            onClick={() => onOpenGame(gameObj, n.ply)}
                            className="px-2 py-0.5 rounded bg-amber-600/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 text-[10px] font-bold transition shrink-0"
                            title={t('tree.visualizer.open_game_branch_title', 'この棋譜を開き、この分岐局面へジャンプ')}
                          >
                            {t('studio.kifu_mgmt.open_arrow', '開く ➔')}
                          </button>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
            </div>

            {/* Jump to Studio Study Button */}
            {onSelectPosition && (
              <button
                type="button"
                onClick={() => {
                  const n = selectedNode || hoveredNode;
                  if (n) {
                    const primaryGameId = n.gameIds[0];
                    onSelectPosition(n.sfen, primaryGameId, n.ply);
                  }
                }}
                className="w-full mt-2 py-2 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs shadow-md transition active:scale-95 flex items-center justify-center gap-1.5"
              >
                <span>🔍 {t('tree.visualizer.jump_to_study_btn', 'この局面からStudioで研究・検討する')}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
