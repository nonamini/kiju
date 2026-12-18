import { describe, expect, it } from 'vitest';
import {
  buildCloudAssetPath,
  CLOUD_ASSET_MAX_BYTES,
  CLOUD_ASSET_WARN_BYTES,
  formatAssetSizeMb,
  validateCloudAssetUpload,
} from './cloudAssetSyncPolicy';

describe('cloudAssetSyncPolicy', () => {
  it('rejects upload when BYOK is not configured', () => {
    expect(validateCloudAssetUpload(1024, false, true)).toEqual({
      allowed: false,
      requiresWarningConfirm: false,
      reason: 'byok_required',
    });
  });

  it('rejects upload when storageBucket is missing', () => {
    expect(validateCloudAssetUpload(1024, true, false)).toEqual({
      allowed: false,
      requiresWarningConfirm: false,
      reason: 'bucket_missing',
    });
  });

  it('rejects empty or oversized files', () => {
    expect(validateCloudAssetUpload(0, true, true).reason).toBe('empty_file');
    expect(
      validateCloudAssetUpload(CLOUD_ASSET_MAX_BYTES + 1, true, true).reason
    ).toBe('too_large');
  });

  it('flags warning confirmation above 50 MB', () => {
    expect(validateCloudAssetUpload(10 * 1024 * 1024, true, true)).toEqual({
      allowed: true,
      requiresWarningConfirm: false,
    });
    expect(
      validateCloudAssetUpload(CLOUD_ASSET_WARN_BYTES + 1, true, true)
    ).toEqual({
      allowed: true,
      requiresWarningConfirm: true,
    });
  });

  it('sanitizes asset paths and formats MB', () => {
    expect(buildCloudAssetPath('u1', 'book', '../my/book.db')).toBe(
      'users/u1/assets/book/__my_book.db'
    );
    expect(formatAssetSizeMb(10 * 1024 * 1024)).toBe('10.0 MB');
  });
});
