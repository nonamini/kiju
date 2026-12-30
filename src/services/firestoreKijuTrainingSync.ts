/**
 * Firestore multi-device sync for DennoKiju-Type0 trained NNUE weights & metadata (#336).
 * Document path: `users/{uid}/kijuTraining/denno-kiju-type0`.
 */

import { collection, deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import {
  KijuTrainedModelEntry,
  KijuTrainingMeta,
  listTrainedModels,
  loadKijuTrainingMeta,
  loadTrainedModelBytes,
  loadTrainedNnueBytes,
  saveKijuTrainingMeta,
  saveTrainedNnueBytes,
  upsertTrainedModel,
} from '../engine/kijuTrainingStore';

const COLLECTION = 'kijuTraining';
const DOC_ID = 'denno-kiju-type0';

interface RemoteKijuTrainingDoc {
  meta: KijuTrainingMeta;
  nnueBase64: string;
  updatedAt: string;
}

interface RemoteNamedModelDoc {
  entry: KijuTrainedModelEntry;
  nnueBase64: string;
  updatedAt: string;
}

function namedModelDocId(modelId: string): string {
  return `model_${modelId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function pushKijuTrainingToCloud(
  uid: string,
  meta: KijuTrainingMeta,
  nnueBuffer: ArrayBuffer,
): Promise<boolean> {
  if (!db || !uid) return false;
  try {
    const ref = doc(db, 'users', uid, COLLECTION, DOC_ID);
    const payload: RemoteKijuTrainingDoc = {
      meta,
      nnueBase64: arrayBufferToBase64(nnueBuffer),
      updatedAt: new Date().toISOString(),
    };
    await setDoc(ref, payload);
    return true;
  } catch {
    return false;
  }
}

export async function pullKijuTrainingFromCloud(
  uid: string,
): Promise<{ meta: KijuTrainingMeta; nnueBuffer: ArrayBuffer } | null> {
  if (!db || !uid) return null;
  try {
    const ref = doc(db, 'users', uid, COLLECTION, DOC_ID);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<RemoteKijuTrainingDoc>;
    if (!data.meta || typeof data.nnueBase64 !== 'string') return null;
    const nnueBuffer = base64ToArrayBuffer(data.nnueBase64);
    return { meta: data.meta, nnueBuffer };
  } catch {
    return null;
  }
}

export async function pushNamedTrainedModelToCloud(
  uid: string,
  entry: KijuTrainedModelEntry,
  nnueBuffer: ArrayBuffer,
): Promise<boolean> {
  if (!db || !uid) return false;
  try {
    const ref = doc(db, 'users', uid, COLLECTION, namedModelDocId(entry.id));
    const payload: RemoteNamedModelDoc = {
      entry,
      nnueBase64: arrayBufferToBase64(nnueBuffer),
      updatedAt: new Date().toISOString(),
    };
    await setDoc(ref, payload);
    return true;
  } catch {
    return false;
  }
}

export async function deleteNamedTrainedModelFromCloud(
  uid: string,
  modelId: string,
): Promise<void> {
  if (!db || !uid || modelId === 'base') return;
  try {
    const ref = doc(db, 'users', uid, COLLECTION, namedModelDocId(modelId));
    await deleteDoc(ref);
  } catch {
    // Ignore
  }
}

export async function syncKijuTrainingWithCloud(
  uid: string,
): Promise<{ status: 'pushed' | 'pulled' | 'noop'; nnueBuffer?: ArrayBuffer; syncedModelsCount?: number }> {
  if (!db || !uid) return { status: 'noop' };

  const localMeta = loadKijuTrainingMeta();
  const remote = await pullKijuTrainingFromCloud(uid);
  let status: 'pushed' | 'pulled' | 'noop' = 'noop';
  let pulledBuffer: ArrayBuffer | undefined;

  if (remote && remote.meta.generation > localMeta.generation) {
    await saveTrainedNnueBytes(remote.nnueBuffer);
    saveKijuTrainingMeta({
      ...remote.meta,
      enabled: localMeta.enabled,
    });
    status = 'pulled';
    pulledBuffer = remote.nnueBuffer;
  } else if (localMeta.generation > (remote?.meta.generation ?? 0)) {
    const localBuf = await loadTrainedNnueBytes();
    if (localBuf) {
      const ok = await pushKijuTrainingToCloud(uid, localMeta, localBuf);
      if (ok) status = 'pushed';
    }
  }

  let syncedModelsCount = 0;
  try {
    const colRef = collection(db, 'users', uid, COLLECTION);
    const snap = await getDocs(colRef);
    const remoteModels = new Map<string, RemoteNamedModelDoc>();
    snap.forEach((docSnap) => {
      if (docSnap.id === DOC_ID || !docSnap.id.startsWith('model_')) return;
      const data = docSnap.data() as Partial<RemoteNamedModelDoc>;
      if (data.entry && typeof data.nnueBase64 === 'string') {
        remoteModels.set(data.entry.id, data as RemoteNamedModelDoc);
      }
    });

    const localModels = listTrainedModels();
    const localMap = new Map(localModels.map((m) => [m.id, m]));

    for (const [id, rDoc] of remoteModels.entries()) {
      const local = localMap.get(id);
      if (
        !local ||
        rDoc.entry.generation > local.generation ||
        rDoc.entry.updatedAt > local.updatedAt
      ) {
        const buf = base64ToArrayBuffer(rDoc.nnueBase64);
        await upsertTrainedModel(rDoc.entry, buf);
        syncedModelsCount += 1;
        if (status === 'noop') status = 'pulled';
      }
    }

    for (const local of localModels) {
      const rDoc = remoteModels.get(local.id);
      if (
        !rDoc ||
        local.generation > rDoc.entry.generation ||
        local.updatedAt > rDoc.entry.updatedAt
      ) {
        const buf = await loadTrainedModelBytes(local.id);
        if (buf) {
          const ok = await pushNamedTrainedModelToCloud(uid, local, buf);
          if (ok) {
            syncedModelsCount += 1;
            if (status === 'noop') status = 'pushed';
          }
        }
      }
    }
  } catch {
    // Ignore named model sync errors
  }

  return { status, nnueBuffer: pulledBuffer, syncedModelsCount };
}
