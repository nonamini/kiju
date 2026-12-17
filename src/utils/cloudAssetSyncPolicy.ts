/**
 * BYOK Cloud Asset Sync Policy & Validation (Issue #207).
 * Enforces BYOK-only uploads for large Engine (.nnue/.bin) and Book (.db/.sbk) files,
 * with 50 MB soft warning and 200 MB hard cap.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

export const CLOUD_ASSET_WARN_BYTES = 50 * 1024 * 1024;
export const CLOUD_ASSET_MAX_BYTES = 200 * 1024 * 1024;

export type CloudAssetKind = 'engine' | 'book';

export interface CloudAssetSyncValidation {
  allowed: boolean;
  requiresWarningConfirm: boolean;
  reason?: 'byok_required' | 'bucket_missing' | 'empty_file' | 'too_large';
}

export function validateCloudAssetUpload(
  sizeBytes: number,
  hasByokConfig: boolean,
  hasStorageBucket: boolean
): CloudAssetSyncValidation {
  if (!hasByokConfig) {
    return {
      allowed: false,
      requiresWarningConfirm: false,
      reason: 'byok_required',
    };
  }
  if (!hasStorageBucket) {
    return {
      allowed: false,
      requiresWarningConfirm: false,
      reason: 'bucket_missing',
    };
  }
  if (sizeBytes <= 0) {
    return {
      allowed: false,
      requiresWarningConfirm: false,
      reason: 'empty_file',
    };
  }
  if (sizeBytes > CLOUD_ASSET_MAX_BYTES) {
    return {
      allowed: false,
      requiresWarningConfirm: false,
      reason: 'too_large',
    };
  }
  return {
    allowed: true,
    requiresWarningConfirm: sizeBytes > CLOUD_ASSET_WARN_BYTES,
  };
}

export function buildCloudAssetPath(
  uid: string,
  kind: CloudAssetKind,
  fileName: string
): string {
  const safeName = fileName
    .replace(/[/\\]/g, '_')
    .replace(/\.\.+/g, '_')
    .trim();
  return `users/${uid}/assets/${kind}/${safeName || 'asset.bin'}`;
}

export function formatAssetSizeMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
