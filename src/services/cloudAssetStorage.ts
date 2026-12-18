/**
 * Google Drive REST API v3 service for optional Engine & Opening Book sync (Issue #207).
 * Uses `drive.file` scope via Firebase GoogleAuthProvider so it works 100% free on Spark plan.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from './firebase';
import type { CloudAssetKind } from '../utils/cloudAssetSyncPolicy';

export interface CloudSyncedAsset {
  fullPath: string; // Google Drive file ID
  name: string;
  kind: CloudAssetKind;
  sizeBytes: number;
  updatedAt?: string;
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_FOLDER_NAME = 'kiju-assets';
const TOKEN_TTL_MS = 50 * 60 * 1000;

let cachedAccessToken: string | null = null;
let tokenExpiresAt = 0;

export function hasDriveAccessToken(): boolean {
  return Boolean(cachedAccessToken && Date.now() < tokenExpiresAt);
}

export async function connectGoogleDrive(): Promise<string> {
  if (!auth) {
    throw new Error('Firebase Auth is not initialized.');
  }
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/drive.file');
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken;
  if (!token) {
    throw new Error('Failed to obtain Google Drive access token.');
  }
  cachedAccessToken = token;
  tokenExpiresAt = Date.now() + TOKEN_TTL_MS;
  return token;
}

async function getValidToken(): Promise<string> {
  if (cachedAccessToken && Date.now() < tokenExpiresAt) {
    return cachedAccessToken;
  }
  return connectGoogleDrive();
}

async function ensureKijuAssetsFolder(token: string): Promise<string> {
  const query = encodeURIComponent(
    `name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await fetch(
    `${DRIVE_API_BASE}/files?q=${query}&fields=files(id,name)`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!searchRes.ok) {
    throw new Error(`Google Drive folder lookup failed (${searchRes.status}).`);
  }
  const searchData = (await searchRes.json()) as {
    files?: Array<{ id: string; name: string }>;
  };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0]!.id;
  }

  const createRes = await fetch(`${DRIVE_API_BASE}/files`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Google Drive folder creation failed (${createRes.status}).`);
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function listCloudAssets(): Promise<CloudSyncedAsset[]> {
  if (!hasDriveAccessToken()) return [];
  const token = await getValidToken();
  const folderId = await ensureKijuAssetsFolder(token);
  const query = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const res = await fetch(
    `${DRIVE_API_BASE}/files?q=${query}&fields=files(id,name,size,modifiedTime,appProperties)`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to list Google Drive files (${res.status}).`);
  }
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      size?: string;
      modifiedTime?: string;
      appProperties?: { kijuKind?: string };
    }>;
  };
  return (data.files ?? []).map((f) => ({
    fullPath: f.id,
    name: f.name,
    kind: f.appProperties?.kijuKind === 'engine' ? 'engine' : 'book',
    sizeBytes: Number(f.size ?? 0),
    updatedAt: f.modifiedTime,
  }));
}

export async function uploadCloudAsset(
  kind: CloudAssetKind,
  file: File
): Promise<void> {
  const token = await getValidToken();
  const folderId = await ensureKijuAssetsFolder(token);

  const initRes = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({
        name: file.name,
        parents: [folderId],
        appProperties: { kijuKind: kind },
      }),
    }
  );
  if (!initRes.ok) {
    throw new Error(`Failed to initiate Drive upload (${initRes.status}).`);
  }
  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Missing resumable upload Location header.');
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });
  if (!putRes.ok) {
    throw new Error(`Google Drive upload failed (${putRes.status}).`);
  }
}

export async function downloadCloudAssetBytes(
  fileId: string
): Promise<ArrayBuffer> {
  const token = await getValidToken();
  const res = await fetch(`${DRIVE_API_BASE}/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Google Drive download failed (${res.status}).`);
  }
  return res.arrayBuffer();
}

export async function deleteCloudAsset(fileId: string): Promise<void> {
  const token = await getValidToken();
  const res = await fetch(`${DRIVE_API_BASE}/files/${fileId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Google Drive delete failed (${res.status}).`);
  }
}
