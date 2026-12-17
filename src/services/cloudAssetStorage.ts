/**
 * Firebase Storage service for optional BYOK Engine & Opening Book sync (Issue #207).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import {
  deleteObject,
  getBytes,
  getMetadata,
  getStorage,
  listAll,
  ref,
  uploadBytes,
} from 'firebase/storage';
import {
  auth,
  getActiveFirebaseConfig,
  getAppInstance,
  getCustomFirebaseConfig,
} from './firebase';
import {
  buildCloudAssetPath,
  type CloudAssetKind,
} from '../utils/cloudAssetSyncPolicy';

export interface CloudSyncedAsset {
  fullPath: string;
  name: string;
  kind: CloudAssetKind;
  sizeBytes: number;
  updatedAt?: string;
}

function getByokStorageOrThrow() {
  const custom = getCustomFirebaseConfig();
  const active = getActiveFirebaseConfig();
  const app = getAppInstance();
  if (!custom || !active.storageBucket || !app) {
    throw new Error('BYOK Firebase Storage is not configured.');
  }
  return getStorage(app);
}

export async function listCloudAssets(): Promise<CloudSyncedAsset[]> {
  const uid = auth?.currentUser?.uid;
  if (!uid) return [];
  const storage = getByokStorageOrThrow();
  const kinds: CloudAssetKind[] = ['engine', 'book'];
  const results: CloudSyncedAsset[] = [];

  for (const kind of kinds) {
    const folderRef = ref(storage, `users/${uid}/assets/${kind}`);
    try {
      const listed = await listAll(folderRef);
      const metas = await Promise.all(
        listed.items.map(async (itemRef) => {
          const meta = await getMetadata(itemRef);
          return {
            fullPath: itemRef.fullPath,
            name: itemRef.name,
            kind,
            sizeBytes: meta.size,
            updatedAt: meta.updated,
          } satisfies CloudSyncedAsset;
        })
      );
      results.push(...metas);
    } catch {
      // Folder may not exist yet
    }
  }
  return results;
}

export async function uploadCloudAsset(
  kind: CloudAssetKind,
  file: File
): Promise<void> {
  const uid = auth?.currentUser?.uid;
  if (!uid) {
    throw new Error('User must be signed in.');
  }
  const storage = getByokStorageOrThrow();
  const path = buildCloudAssetPath(uid, kind, file.name);
  const fileRef = ref(storage, path);
  await uploadBytes(fileRef, file);
}

export async function downloadCloudAssetBytes(
  fullPath: string
): Promise<ArrayBuffer> {
  const storage = getByokStorageOrThrow();
  const fileRef = ref(storage, fullPath);
  return getBytes(fileRef);
}

export async function deleteCloudAsset(fullPath: string): Promise<void> {
  const storage = getByokStorageOrThrow();
  const fileRef = ref(storage, fullPath);
  await deleteObject(fileRef);
}
