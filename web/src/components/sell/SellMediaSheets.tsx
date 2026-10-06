'use client';

/**
 * SellMediaSheets — encapsulates dynamically imported CameraSheet and
 * PhotoEditSheet modal studio workflows for SellFlow.
 */

import dynamic from 'next/dynamic';

const CameraSheet = dynamic(
  () => import('@/components/media/CameraSheet').then((m) => m.CameraSheet),
  { ssr: false },
);
const PhotoEditSheet = dynamic(
  () => import('@/components/media/PhotoEditSheet').then((m) => m.PhotoEditSheet),
  { ssr: false },
);

interface SellMediaSheetsProps {
  cameraSupported: boolean;
  cameraOpen: boolean;
  onCloseCamera: () => void;
  onCapture: (files: File[]) => void;
  remainingSlots: number;
  editIndex: number | null;
  photos: string[];
  onCloseEditor: () => void;
  onApplyEditedPhoto: (blob: Blob) => void;
}

export function SellMediaSheets({
  cameraSupported,
  cameraOpen,
  onCloseCamera,
  onCapture,
  remainingSlots,
  editIndex,
  photos,
  onCloseEditor,
  onApplyEditedPhoto,
}: SellMediaSheetsProps) {
  // Each studio sheet mounts only while open — a dynamic component
  // rendered unconditionally still pulls its chunk eagerly, so the open
  // flag gates the mount itself (a Sheet mounted open runs the same
  // entrance as an open flip).
  const editorOpen = editIndex != null && editIndex < photos.length;
  return (
    <>
      {cameraSupported && cameraOpen ? (
        <CameraSheet
          open
          onClose={onCloseCamera}
          onCapture={onCapture}
          remainingSlots={remainingSlots}
        />
      ) : null}
      {editorOpen ? (
        <PhotoEditSheet
          open
          src={photos[editIndex] ?? null}
          photoLabel={`Photo ${(editIndex ?? 0) + 1}`}
          onClose={onCloseEditor}
          onApply={onApplyEditedPhoto}
        />
      ) : null}
    </>
  );
}
