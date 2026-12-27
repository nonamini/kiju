/**
 * Local persistence for DennoKiju-Type0 post-game online learning (#328).
 * - Metadata stored in localStorage (`kiju_training_meta_v1`).
 * - Trained `.kiju-nnue` binary stored in IndexedDB (`kiju-training-db`).
 */

export interface KijuTrainingHistoryEntry {
  generation: number;
  positionsLearned: number;
  outcome: 'win' | 'loss' | 'draw';
  trainedAt: string;
}

export interface KijuTrainingMeta {
  enabled: boolean;
  gamesLearned: number;
  positionsLearned: number;
  generation: number;
  lastTrainedAt: string | null;
  history: KijuTrainingHistoryEntry[];
}

const META_STORAGE_KEY = 'kiju_training_meta_v1';
const DB_NAME = 'kiju-training-db';
const STORE_NAME = 'nnue-weights';
const TRAINED_KEY = 'denno-kiju-trained-nnue';

export const DEFAULT_KIJU_TRAINING_META: KijuTrainingMeta = {
  enabled: true,
  gamesLearned: 0,
  positionsLearned: 0,
  generation: 0,
  lastTrainedAt: null,
  history: [],
};

export function loadKijuTrainingMeta(): KijuTrainingMeta {
  try {
    const raw = localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_KIJU_TRAINING_META };
    const parsed = JSON.parse(raw) as Partial<KijuTrainingMeta>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      gamesLearned: typeof parsed.gamesLearned === 'number' ? parsed.gamesLearned : 0,
      positionsLearned: typeof parsed.positionsLearned === 'number' ? parsed.positionsLearned : 0,
      generation: typeof parsed.generation === 'number' ? parsed.generation : 0,
      lastTrainedAt: typeof parsed.lastTrainedAt === 'string' ? parsed.lastTrainedAt : null,
      history: Array.isArray(parsed.history) ? parsed.history.slice(-30) : [],
    };
  } catch {
    return { ...DEFAULT_KIJU_TRAINING_META };
  }
}

export function saveKijuTrainingMeta(meta: KijuTrainingMeta): void {
  try {
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

function openTrainingDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadTrainedNnueBytes(): Promise<ArrayBuffer | null> {
  try {
    const db = await openTrainingDb();
    return await new Promise<ArrayBuffer | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(TRAINED_KEY);
      req.onsuccess = () => {
        const val = req.result;
        resolve(val instanceof ArrayBuffer ? val : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveTrainedNnueBytes(buffer: ArrayBuffer): Promise<void> {
  const db = await openTrainingDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(buffer, TRAINED_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function resetTrainedNnue(): Promise<void> {
  try {
    const db = await openTrainingDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(TRAINED_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore
  }
  const current = loadKijuTrainingMeta();
  saveKijuTrainingMeta({
    ...DEFAULT_KIJU_TRAINING_META,
    enabled: current.enabled,
  });
}
