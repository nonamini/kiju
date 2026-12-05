import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TREE_NODE_BOOKMARKS_STORAGE_KEY,
  deleteTreeNodeBookmark,
  loadTreeNodeBookmarks,
  saveTreeNodeBookmark,
} from './treeBookmarkStorage';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('treeBookmarkStorage (#95)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns empty array when storage is empty or corrupt', () => {
    expect(loadTreeNodeBookmarks()).toEqual([]);
    localStorage.setItem(TREE_NODE_BOOKMARKS_STORAGE_KEY, '{bad-json');
    expect(loadTreeNodeBookmarks()).toEqual([]);
  });

  it('saves, trims, updates, sorts, and deletes bookmarks', () => {
    const afterFirst = saveTreeNodeBookmark({
      nodeId: 'node-10',
      name: '  角換わり腰掛け銀  ',
      memo: '  重要分岐  ',
      ply: 10,
      japaneseMove: '▲５六銀',
      sfen: 'sfen-10',
    });
    expect(afterFirst).toHaveLength(1);
    expect(afterFirst[0]?.name).toBe('角換わり腰掛け銀');
    expect(afterFirst[0]?.memo).toBe('重要分岐');

    const afterSecond = saveTreeNodeBookmark({
      nodeId: 'node-2',
      name: '初手から2手目',
      memo: '',
      ply: 2,
      japaneseMove: '△８四歩',
      sfen: 'sfen-2',
    });
    expect(afterSecond.map((b) => b.nodeId)).toEqual(['node-2', 'node-10']);

    const afterEmptyName = saveTreeNodeBookmark({
      nodeId: 'node-empty',
      name: '   ',
      memo: 'ignored',
      ply: 4,
      japaneseMove: '△８五歩',
      sfen: 'sfen-4',
    });
    expect(afterEmptyName).toHaveLength(2);

    const afterUpdate = saveTreeNodeBookmark({
      nodeId: 'node-10',
      name: '腰掛け銀・本線',
      memo: '更新メモ',
      ply: 10,
      japaneseMove: '▲５六銀',
      sfen: 'sfen-10',
    });
    expect(afterUpdate).toHaveLength(2);
    expect(afterUpdate.find((b) => b.nodeId === 'node-10')?.name).toBe('腰掛け銀・本線');

    const afterDelete = deleteTreeNodeBookmark('node-2');
    expect(afterDelete.map((b) => b.nodeId)).toEqual(['node-10']);
  });
});
