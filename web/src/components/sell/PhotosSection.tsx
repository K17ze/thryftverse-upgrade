'use client';

/**
 * PhotosSection — listing media authoring.
 * Empty state is a full-width dropzone; once photos exist the staged set
 * renders through SortablePhotoStrip (drag + arrow-key reorder, cover badge,
 * per-tile remove/edit/upload state). The quiet action row mirrors the
 * mobile media studio: library add, and camera capture where the browser
 * honestly supports it.
 */

import { useEffect, useRef, useState } from 'react';
import {
  SortablePhotoStrip,
  type StripPhoto,
} from '@/components/media/SortablePhotoStrip';
import {
  isLocalMediaUri,
  isVideoUri,
  probeImageDimensions,
  type MediaProbe,
} from '@/lib/utils/media';
import { Icon } from '@/components/ui/Icon';
import { MAX_PHOTOS } from './constants';
import { SellSection } from './SellSection';
import {
  PhotoAutoFillReview,
  type AutoFillControl,
  type AutoFillSuggestion,
} from './photos/PhotoAutoFillReview';
import { EmptyPhotoDropzone } from './photos/EmptyPhotoDropzone';
import { PhotoActionRow } from './photos/PhotoActionRow';

export type { AutoFillControl, AutoFillSuggestion };

/** Per-photo live-upload state, keyed by the staged preview URL. */
export interface PhotoMediaState {
  status?: 'uploading' | 'uploaded' | 'failed';
  /** Byte progress 0..1; null while the presigned total is unknown. */
  progress?: number | null;
  /** Staged media kind — 'image' when the slot was picked before kind
   *  tracking existed (or comes from a surface that only stages stills). */
  kind?: 'image' | 'video';
  /** Poster still preview for video slots (blob: uri or remote url). */
  poster?: string | null;
  /** Publish-resolved media record — carries verified pixel dims in live
   *  mode; absent for fixture-mode and not-yet-resolved entries. */
  resolved?: {
    width?: number | null;
    height?: number | null;
  } | null;
}

interface PhotosSectionProps {
  photos: string[];
  /** Live upload state per staged URL — absent in fixture mode. */
  media?: Record<string, PhotoMediaState>;
  error?: string;
  /** Camera entry is only rendered when the browser supports capture. */
  cameraSupported?: boolean;
  /** Assisted autofill — present only where the endpoint exists. */
  autoFill?: AutoFillControl;
  onAdd: (files: File[]) => void;
  onRemove: (index: number) => void;
  onReorder: (from: number, to: number) => void;
  onEdit?: (index: number) => void;
  onRetryUpload?: (index: number) => void;
  onTakePhoto?: () => void;
}

/**
 * Count-driven shot list — the only honest signal the composer has is how
 * many photos exist, never what they show. Each count suggests the next
 * angle a buyer looks for; from four shots the set can cover everything
 * and the hint steps back. Mirrors eBay/Etsy guidance that 3+ photos lift
 * conversion — advice at upload time, not a post-publish scolding.
 */
function shotGuidance(count: number): string | null {
  switch (count) {
    case 0:
      return 'Cover the essentials: front, back, label, and any flaws — honest photos sell faster and prevent disputes.';
    case 1:
      return 'Add a back view next — then the label and any flaws.';
    case 2:
      return 'One or two more angles help — a close-up of the label and any flaws.';
    case 3:
      return 'A label or flaw close-up still helps — buyers check both before asking.';
    default:
      return null;
  }
}

/** Longest-edge floor for a detail-worthy listing photo — eBay's 500px
 *  minimum plus headroom. Only measured dims trigger the hint; photos the
 *  client can't inspect stay silent rather than guess. */
const LOW_RES_LONG_EDGE = 800;

export function PhotosSection({
  photos,
  media,
  error,
  cameraSupported,
  autoFill,
  onAdd,
  onRemove,
  onReorder,
  onEdit,
  onRetryUpload,
  onTakePhoto,
}: PhotosSectionProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draggingFiles, setDraggingFiles] = useState(false);
  // Measured dims for locally staged images — probed once per URL, never
  // guessed. Live-mode entries skip the probe: the upload pipeline already
  // records verified dims on `resolved`.
  const [probed, setProbed] = useState<Record<string, MediaProbe | null>>({});
  const probingRef = useRef(new Set<string>());

  useEffect(() => {
    let cancelled = false;
    for (const src of photos) {
      const m = media?.[src];
      const kind = m?.kind ?? (isVideoUri(src) ? 'video' : 'image');
      if (kind === 'video') continue;
      if (m?.resolved?.width && m.resolved.height) continue;
      if (!isLocalMediaUri(src)) continue;
      if (src in probed || probingRef.current.has(src)) continue;
      probingRef.current.add(src);
      void fetch(src)
        .then((res) => res.blob())
        .then((blob) => probeImageDimensions(blob))
        .then((dims) => {
          if (!cancelled) setProbed((p) => ({ ...p, [src]: dims }));
        })
        .catch(() => {
          if (!cancelled) setProbed((p) => ({ ...p, [src]: null }));
        })
        .finally(() => probingRef.current.delete(src));
    }
    return () => {
      cancelled = true;
    };
  }, [photos, media, probed]);

  const pick = () => inputRef.current?.click();

  const handleFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    onAdd(e.target.files ? Array.from(e.target.files) : []);
    e.target.value = '';
  };

  const handleContainerDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingFiles(false);
    if (e.dataTransfer.files.length) {
      onAdd(Array.from(e.dataTransfer.files));
    }
  };

  const hasPhotos = photos.length > 0;
  const canAdd = photos.length < MAX_PHOTOS;

  const dimsOf = (src: string): MediaProbe | null => {
    const resolved = media?.[src]?.resolved;
    if (resolved?.width && resolved.height) {
      return { width: resolved.width, height: resolved.height };
    }
    return probed[src] ?? null;
  };

  // Indexes of staged photos measured below the detail floor — videos and
  // unmeasurable sources never appear here.
  const lowResIndexes = photos.flatMap((src, i) => {
    const m = media?.[src];
    const kind = m?.kind ?? (isVideoUri(src) ? 'video' : 'image');
    if (kind === 'video') return [];
    const dims = dimsOf(src);
    return dims && Math.max(dims.width, dims.height) < LOW_RES_LONG_EDGE
      ? [i]
      : [];
  });

  const guidance = shotGuidance(photos.length);

  const items: StripPhoto[] = photos.map((src) => {
    const m = media?.[src];
    return {
      src,
      kind: m?.kind ?? (isVideoUri(src) ? 'video' : 'image'),
      poster: m?.poster ?? null,
      status: m?.status,
      progress: m?.progress,
      // Canvas edits need readable pixels — blob:/data: images only, the
      // same gate mobile applies to non-manipulable remote media. A video
      // slot is never a canvas-edit target.
      editable: isLocalMediaUri(src) && m?.kind !== 'video',
    };
  });

  return (
    <SellSection
      id="sell-photos"
      step={1}
      title="Photos"
      subtitle={
        hasPhotos
          ? `${photos.length} of ${MAX_PHOTOS} — the first photo is your cover, and the image visual search matches on. Drag to reorder.`
          : `Add up to ${MAX_PHOTOS} photos or a video — the first photo is your cover, and the image visual search matches on.`
      }
    >
      {/* Shot list — count-driven; quiets down once the set can cover
          the essentials (mirrors the mobile photo-tips guidance). */}
      {guidance ? (
        <p className="mb-3 text-caption text-text-muted">{guidance}</p>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={handleFiles}
        aria-label="Add listing photos or video"
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (e.dataTransfer.types.includes('Files')) setDraggingFiles(true);
        }}
        onDragLeave={() => setDraggingFiles(false)}
        onDrop={handleContainerDrop}
      >
        {!hasPhotos ? (
          <EmptyPhotoDropzone
            draggingFiles={draggingFiles}
            cameraSupported={cameraSupported}
            onPick={pick}
            onTakePhoto={onTakePhoto}
          />
        ) : (
          <>
            <SortablePhotoStrip
              photos={items}
              onReorder={onReorder}
              onRemove={onRemove}
              onEdit={onEdit}
              onRetryUpload={onRetryUpload}
              canAdd={canAdd}
              onAdd={pick}
              fileDragActive={draggingFiles}
            />

            {/* Quiet action row — the mobile media-studio grammar. */}
            <PhotoActionRow
              canAdd={canAdd}
              cameraSupported={cameraSupported}
              onPick={pick}
              onTakePhoto={onTakePhoto}
            />

            {/* Assisted autofill */}
            {autoFill ? <PhotoAutoFillReview autoFill={autoFill} /> : null}
          </>
        )}
      </div>

      {/* Resolution hint — only for photos whose real dims are known low. */}
      {lowResIndexes.length ? (
        <p className="mt-2.5 flex items-center gap-1.5 text-caption text-text-muted">
          <Icon name="warning" size={14} className="shrink-0 text-warning-text" />
          {lowResIndexes.length === 1
            ? `Photo ${lowResIndexes[0] + 1} is low resolution — retake it for sharper detail.`
            : `Photos ${lowResIndexes.map((i) => i + 1).join(', ')} are low resolution — retake them for sharper detail.`}
        </p>
      ) : null}

      {error ? (
        <p id="sell-photos-error" role="alert" className="mt-1.5 text-caption text-danger-text">
          {error}
        </p>
      ) : null}
    </SellSection>
  );
}
