/**
 * Local storage persistence for Joseki Tree node bookmarks / custom names (#95).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict without any (Rule 2).
 */

import { getSafeStorage } from './matchHistoryStorage';

export const TREE_NODE_BOOKMARKS_STORAGE_KEY = 'joseki_tree_node_bookmarks_v1';

export interface TreeNodeBookmark {
  nodeId: string;
  name: string;
  memo: string;
  ply: number;
  japaneseMove: string;
  sfen: string;
  updatedAt: string;
}

function sortBookmarks(items: TreeNodeBookmark[]): TreeNodeBookmark[] {
  return [...items].sort((a, b) => {
    if (a.ply !== b.ply) return a.ply - b.ply;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

function persistBookmarks(items: TreeNodeBookmark[]): TreeNodeBookmark[] {
  const sorted = sortBookmarks(items);
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(TREE_NODE_BOOKMARKS_STORAGE_KEY, JSON.stringify(sorted));
    } catch {
      // Ignore storage quota errors
    }
  }
  return sorted;
}

export function loadTreeNodeBookmarks(): TreeNodeBookmark[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(TREE_NODE_BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is TreeNodeBookmark =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as TreeNodeBookmark).nodeId === 'string' &&
        typeof (item as TreeNodeBookmark).name === 'string' &&
        typeof (item as TreeNodeBookmark).memo === 'string' &&
        typeof (item as TreeNodeBookmark).ply === 'number' &&
        typeof (item as TreeNodeBookmark).japaneseMove === 'string' &&
        typeof (item as TreeNodeBookmark).sfen === 'string' &&
        typeof (item as TreeNodeBookmark).updatedAt === 'string'
    );
    return sortBookmarks(valid);
  } catch {
    return [];
  }
}

export function saveTreeNodeBookmark(
  bookmark: Omit<TreeNodeBookmark, 'updatedAt'>
): TreeNodeBookmark[] {
  const trimmedName = bookmark.name.trim();
  const trimmedMemo = bookmark.memo.trim();
  const current = loadTreeNodeBookmarks();
  if (!trimmedName) {
    return current;
  }

  const nextItem: TreeNodeBookmark = {
    ...bookmark,
    name: trimmedName,
    memo: trimmedMemo,
    updatedAt: new Date().toISOString(),
  };

  const filtered = current.filter((b) => b.nodeId !== bookmark.nodeId);
  return persistBookmarks([...filtered, nextItem]);
}

export function deleteTreeNodeBookmark(nodeId: string): TreeNodeBookmark[] {
  const current = loadTreeNodeBookmarks();
  const filtered = current.filter((b) => b.nodeId !== nodeId);
  return persistBookmarks(filtered);
}
