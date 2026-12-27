/**
 * Firestore multi-device sync for DennoKiju-Type0 trained NNUE weights & metadata (#336).
 * Document path: `users/{uid}/kijuTraining/denno-kiju-type0`.
 */

import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import {
  KijuTrainingMeta,
  loadKijuTrainingMeta,
  loadTrainedNnueBytes,
  saveKijuTrainingMeta,
  saveTrainedNnueBytes,
} from '../engine/kijuTrainingStore';

const COLLECTION = 'kijuTraining';
const DOC_ID = 'denno-kiju-type0';

interface RemoteKijuTrainingDoc {
  meta: KijuTrainingMeta;
  nnueBase64: string;
  updatedAt: string;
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

export async function syncKijuTrainingWithCloud(
  uid: string,
): Promise<{ status: 'pushed' | 'pulled' | 'noop'; nnueBuffer?: ArrayBuffer }> {
  if (!db || !uid) return { status: 'noop' };

  const localMeta = loadKijuTrainingMeta();
  const remote = await pullKijuTrainingFromCloud(uid);

  if (remote && remote.meta.generation > localMeta.generation) {
    await saveTrainedNnueBytes(remote.nnueBuffer);
    saveKijuTrainingMeta({
      ...remote.meta,
      enabled: localMeta.enabled,
    });
    return { status: 'pulled', nnueBuffer: remote.nnueBuffer };
  }

  if (localMeta.generation > (remote?.meta.generation ?? 0)) {
    const localBuf = await loadTrainedNnueBytes();
    if (localBuf) {
      const ok = await pushKijuTrainingToCloud(uid, localMeta, localBuf);
      if (ok) return { status: 'pushed' };
    }
  }

  return { status: 'noop' };
}
