'use client';

/**
 * VisualSearchQueryPanel — the photo's persistent column once uploaded.
 * Preview (or the region picker when framing), file meta, and the three
 * actions: Frame area / Replace / Remove. Mirrors mobile's
 * VisualSearchQueryHeader — no scanlines or corner brackets, the backend
 * equivalent here is a colour heuristic, not AI.
 */

import { useRef } from 'react';
import dynamic from 'next/dynamic';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import type { VisualSearchRegion } from './visualSearchTypes';

// The region picker is a pointer-canvas island behind "Frame area" —
// its chunk fetches on first open; the fallback reserves the same 4:5
// frame the photo preview occupies.
const VisualSearchRegionPicker = dynamic(
  () =>
    import('./VisualSearchRegionPicker').then(
      (m) => m.VisualSearchRegionPicker,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="skeleton aspect-product w-full rounded-lg" aria-hidden />
    ),
  },
);

interface VisualSearchQueryPanelProps {
  previewUrl: string;
  fileName: string;
  fileSize: number;
  framing: boolean;
  onToggleFraming: () => void;
  /** W26-G: framed object regions — empty means whole-image search. */
  regions: VisualSearchRegion[];
  onChangeRegions: (regions: VisualSearchRegion[]) => void;
  onReplace: (file: File) => void;
  onRemove: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function VisualSearchQueryPanel({
  previewUrl,
  fileName,
  fileSize,
  framing,
  onToggleFraming,
  regions,
  onChangeRegions,
  onReplace,
  onRemove,
}: VisualSearchQueryPanelProps) {
  const replaceRef = useRef<HTMLInputElement>(null);

  return (
    <div>
      {framing ? (
        <VisualSearchRegionPicker
          imageUrl={previewUrl}
          regions={regions}
          onChange={onChangeRegions}
        />
      ) : (
        // The blob: preview falls back to a plain img inside AppImage —
        // the reserved 4:5 frame holds the column stable while it decodes.
        <AppImage
          src={previewUrl}
          alt="Your photo"
          sizes="(max-width: 768px) 100vw, 400px"
          className="aspect-product rounded-lg"
        />
      )}

      <p className="clamp-1 mt-2 text-caption text-text-muted">
        {fileName} · <span className="tnum">{formatBytes(fileSize)}</span>
      </p>

      <div className="mt-3 flex items-center gap-1">
        <button
          type="button"
          onClick={onToggleFraming}
          aria-pressed={framing}
          className={`pressable flex h-10 items-center gap-1.5 rounded-md px-2.5 text-caption font-medium ${
            framing || regions.length > 0 ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary'
          } hover:bg-surface-alt`}
        >
          <Icon name="scan" size={16} />
          {framing
            ? 'Done'
            : regions.length > 1
              ? `${regions.length} objects framed`
              : regions.length === 1
                ? 'Edit frame'
                : 'Frame objects'}
        </button>
        <button
          type="button"
          onClick={() => replaceRef.current?.click()}
          className="pressable flex h-10 items-center gap-1.5 rounded-md px-2.5 text-caption font-medium text-text-secondary hover:bg-surface-alt hover:text-text-primary"
        >
          <Icon name="repeat" size={16} />
          Replace
        </button>
        <button
          type="button"
          onClick={onRemove}
          className="pressable flex h-10 items-center gap-1.5 rounded-md px-2.5 text-caption font-medium text-text-secondary hover:bg-surface-alt hover:text-text-primary"
        >
          <Icon name="trash" size={16} />
          Remove
        </button>
      </div>

      <input
        ref={replaceRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="sr-only"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onReplace(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}
