import { describe, expect, it } from 'vitest';
import type { TacticsNoteItem } from '../types/tacticsNote';
import {
  deserializeTacticFromFirestore,
  serializeTacticForFirestore,
} from './firestoreKifuSync';

describe('tactics Firestore codec', () => {
  it('serializes nested boardRows to boardRowsJson and restores it cleanly', () => {
    const item: TacticsNoteItem = {
      id: 't1',
      category: 'castles',
      title: 'Yagura',
      tag: '居飛車',
      summary: 'Test',
      boardRows: [
        ['香', '桂', '銀'],
        ['', '飛', ''],
      ],
    };

    const encoded = serializeTacticForFirestore(item);
    expect(encoded.boardRows).toBeUndefined();
    expect(typeof encoded.boardRowsJson).toBe('string');

    const decoded = deserializeTacticFromFirestore(encoded);
    expect(decoded.boardRows).toEqual(item.boardRows);
    expect(
      (decoded as unknown as Record<string, unknown>).boardRowsJson
    ).toBeUndefined();
  });
});
