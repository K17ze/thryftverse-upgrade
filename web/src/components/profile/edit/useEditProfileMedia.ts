'use client';

/**
 * useEditProfileMedia — the web port of the mobile useProfileMediaUpload
 * hook (frontend/src/hooks/useProfileMediaUpload.ts), new-save flow only.
 *
 *  - pick → canvas-downscaled data-URL preview + status 'pending'; the
 *    real presign→PUT→finalize pipeline runs on Save via commitMedia()
 *    and yields mediaAssetIds for PATCH /users/me.
 *  - failure keeps the picked file so a row-level Retry can re-run the
 *    upload standalone; its committed asset id joins the next save.
 *    Discard drops the pick entirely.
 *  - markRemoved stages a PATCH-null removal (avatar:null /
 *    coverPhoto:null) applied at save.
 *
 * Fixture mode has no backend: commitMedia() no-ops and the caller
 * persists the preview data-URL through the localStorage overlay —
 * honest for a build with no server.
 */

import { useCallback, useRef, useState } from 'react';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import { uploadMediaFile } from '@/lib/api/services/uploads';

export type ProfileMediaKind = 'avatar' | 'cover';

export interface MediaSlot {
  /** Canvas-downscaled data-URL preview of the pending pick. */
  preview: string | null;
  status: 'idle' | 'pending' | 'uploading' | 'failed' | 'confirmed';
  error: string | null;
  /** Real PUT byte progress 0..1; null while the total is unknown. */
  progress: number | null;
  /** "Remove on save" intent — becomes avatar:null / coverPhoto:null. */
  removed: boolean;
}

export interface CommittedMediaUpdate {
  avatarAssetId?: string;
  coverAssetId?: string;
}

const IDLE_SLOT: MediaSlot = {
  preview: null,
  status: 'idle',
  error: null,
  progress: null,
  removed: false,
};

/** Preview downscale bounds — avatar 1:1, cover ~3:1 (mobile parity). */
const PREVIEW_MAX_DIM: Record<ProfileMediaKind, number> = {
  avatar: 320,
  cover: 1280,
};

/** Downscale a picked file into a JPEG data URL — the local preview only;
 *  the original File is what the live pipeline PUTs to storage. */
function fileToDataUrl(file: File, maxDim: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const src = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(src);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(src);
      reject(new Error('image decode failed'));
    };
    img.src = src;
  });
}

function uploadErrorMessage(err: unknown): string {
  const parsed = parseApiError(err, 'Profile media could not be uploaded');
  if (parsed.status === 401) return 'Sign in again to upload profile media';
  if (parsed.isNetworkError) return 'Upload service is unreachable';
  return parsed.message;
}

export function useEditProfileMedia() {
  const isLive = DATA_MODE === 'live';
  const [avatar, setAvatar] = useState<MediaSlot>(IDLE_SLOT);
  const [cover, setCover] = useState<MediaSlot>(IDLE_SLOT);
  /** Asset ids from successful standalone retries — join the next save. */
  const [committedAssets, setCommittedAssets] = useState<{
    avatar?: string;
    cover?: string;
  }>({});

  const pendingFileRef = useRef<Partial<Record<ProfileMediaKind, File>>>({});
  const opIdRef = useRef<Record<ProfileMediaKind, number>>({ avatar: 0, cover: 0 });
  const abortRef = useRef<Partial<Record<ProfileMediaKind, AbortController>>>({});
  /** Last progress state-write per kind — XHR ticks far exceed render rate. */
  const lastTickRef = useRef<Partial<Record<ProfileMediaKind, number>>>({});

  const update = useCallback((kind: ProfileMediaKind, patch: Partial<MediaSlot>) => {
    (kind === 'avatar' ? setAvatar : setCover)((prev) => ({ ...prev, ...patch }));
  }, []);

  /** Abort any in-flight upload for a kind — superseded by a newer op. */
  const abortInFlight = useCallback((kind: ProfileMediaKind) => {
    abortRef.current[kind]?.abort();
    delete abortRef.current[kind];
  }, []);

  /**
   * Run the real upload pipeline for a pending file. Does NOT patch the
   * profile — the caller folds the returned asset id into the save.
   * Stale ops (a newer pick/discard bumped the op id) are dropped.
   */
  const performUpload = useCallback(
    async (
      kind: ProfileMediaKind,
      file: File,
      opId: number,
    ): Promise<{ assetId: string; publicUrl: string } | null> => {
      abortInFlight(kind);
      const controller = new AbortController();
      abortRef.current[kind] = controller;
      update(kind, { status: 'uploading', error: null, progress: 0 });
      try {
        const uploaded = await uploadMediaFile(
          file,
          kind,
          (ratio) => {
            if (opId !== opIdRef.current[kind]) return;
            const finished = ratio !== null && ratio >= 1;
            const now = Date.now();
            if (!finished && now - (lastTickRef.current[kind] ?? 0) < 80) return;
            lastTickRef.current[kind] = now;
            update(kind, { progress: ratio === null ? null : Math.min(1, ratio) });
          },
          controller.signal,
        );
        if (opId !== opIdRef.current[kind]) return null;
        const assetId = uploaded.mediaAssetId;
        if (!assetId) throw new Error('Upload did not return a media asset ID');
        update(kind, { status: 'confirmed', error: null, progress: 1 });
        return { assetId, publicUrl: uploaded.publicUrl };
      } catch (err) {
        if (opId !== opIdRef.current[kind]) return null;
        update(kind, { status: 'failed', error: uploadErrorMessage(err) });
        throw err;
      } finally {
        if (abortRef.current[kind] === controller) delete abortRef.current[kind];
      }
    },
    [abortInFlight, update],
  );

  /**
   * Stage a picked file: local preview now, upload on Save. A new pick
   * supersedes any in-flight upload for the same kind and clears a
   * staged removal — replacing the photo wins over removing it.
   */
  const pick = useCallback(
    async (kind: ProfileMediaKind, file: File) => {
      opIdRef.current[kind] += 1;
      abortInFlight(kind);
      pendingFileRef.current[kind] = file;
      setCommittedAssets((prev) => ({ ...prev, [kind]: undefined }));
      update(kind, {
        status: 'pending',
        error: null,
        progress: null,
        removed: false,
      });
      try {
        const dataUrl = await fileToDataUrl(file, PREVIEW_MAX_DIM[kind]);
        update(kind, { preview: dataUrl });
      } catch {
        update(kind, { status: 'failed', error: 'Could not read that image' });
      }
    },
    [abortInFlight, update],
  );

  /** Standalone re-upload of a failed slot's kept file (mobile retryMedia). */
  const retry = useCallback(
    async (kind: ProfileMediaKind): Promise<boolean> => {
      const file = pendingFileRef.current[kind];
      if (!file) {
        update(kind, { status: 'failed', error: 'No pending upload to retry' });
        return false;
      }
      const opId = ++opIdRef.current[kind];
      try {
        const result = await performUpload(kind, file, opId);
        if (result?.assetId) {
          setCommittedAssets((prev) => ({ ...prev, [kind]: result.assetId }));
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
    [performUpload, update],
  );

  /** Drop the pending/failed pick entirely (mobile revertMedia). */
  const discard = useCallback(
    (kind: ProfileMediaKind) => {
      opIdRef.current[kind] += 1;
      abortInFlight(kind);
      pendingFileRef.current[kind] = undefined;
      setCommittedAssets((prev) => ({ ...prev, [kind]: undefined }));
      update(kind, { ...IDLE_SLOT });
    },
    [abortInFlight, update],
  );

  /** Stage a removal — the save PATCHes avatar:null / coverPhoto:null.
   *  Clears any pending pick for the kind: removal wins. */
  const markRemoved = useCallback(
    (kind: ProfileMediaKind) => {
      opIdRef.current[kind] += 1;
      abortInFlight(kind);
      pendingFileRef.current[kind] = undefined;
      setCommittedAssets((prev) => ({ ...prev, [kind]: undefined }));
      update(kind, { ...IDLE_SLOT, removed: true });
    },
    [abortInFlight, update],
  );

  /** Undo a staged removal — restores the remote image intent. */
  const clearRemoved = useCallback(
    (kind: ProfileMediaKind) => {
      update(kind, { removed: false });
    },
    [update],
  );

  /**
   * Uploads all pending media and returns the asset ids for the profile
   * patch. Throws (after both settle) if either upload failed — the
   * slot's error state is already set for the retry row. Includes asset
   * ids from standalone retries. No-ops in fixture mode.
   */
  const commitMedia = useCallback(async (): Promise<CommittedMediaUpdate> => {
    const result: CommittedMediaUpdate = {};
    if (!isLive) return result;
    const errors: string[] = [];
    const tasks: Promise<void>[] = [];

    const stages: Array<[ProfileMediaKind, MediaSlot]> = [
      ['avatar', avatar],
      ['cover', cover],
    ];
    for (const [kind, slot] of stages) {
      const file = pendingFileRef.current[kind];
      if (!file || !slot.preview) continue;
      const opId = ++opIdRef.current[kind];
      tasks.push(
        performUpload(kind, file, opId)
          .then((r) => {
            if (!r?.assetId) return;
            if (kind === 'avatar') result.avatarAssetId = r.assetId;
            else result.coverAssetId = r.assetId;
          })
          .catch((err) => {
            errors.push(err instanceof Error ? err.message : `${kind} upload failed`);
          }),
      );
    }

    await Promise.all(tasks);

    // Standalone retry results not superseded by a newer pick.
    if (!result.avatarAssetId && committedAssets.avatar) {
      result.avatarAssetId = committedAssets.avatar;
    }
    if (!result.coverAssetId && committedAssets.cover) {
      result.coverAssetId = committedAssets.cover;
    }

    if (errors.length > 0) throw new Error(errors[0]);
    return result;
  }, [isLive, avatar, cover, committedAssets, performUpload]);

  /** After a successful save — drop pending state; the session refresh
   *  brings the new remote URLs. */
  const afterSave = useCallback(() => {
    pendingFileRef.current = {};
    setCommittedAssets({});
    setAvatar(IDLE_SLOT);
    setCover(IDLE_SLOT);
  }, []);

  const hasUnsavedMedia =
    Boolean(pendingFileRef.current.avatar || avatar.preview || avatar.status === 'failed') ||
    Boolean(pendingFileRef.current.cover || cover.preview || cover.status === 'failed') ||
    Boolean(committedAssets.avatar) ||
    Boolean(committedAssets.cover) ||
    avatar.removed ||
    cover.removed;

  const isUploading = avatar.status === 'uploading' || cover.status === 'uploading';

  return {
    avatar,
    cover,
    pick,
    retry,
    discard,
    markRemoved,
    clearRemoved,
    commitMedia,
    afterSave,
    hasUnsavedMedia,
    isUploading,
  };
}
