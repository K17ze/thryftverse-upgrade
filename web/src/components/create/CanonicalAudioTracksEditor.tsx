"use client";

import { useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import Image from "next/image";
import type { CreatorDocument } from "@/lib/api/services/creator";
import type { MusicLayerPayload } from "@/lib/creator/document";
import { uploadMediaFile } from "@/lib/api/services/uploads";
import { parseApiError } from "@/lib/api/http";
import { useToast } from "@/components/ui/Toast";
import {
  CREATOR_AUDIO_FILE_ACCEPT,
  MAX_CREATOR_AUDIO_UPLOAD_BYTES,
  validateCreatorAudioFile,
} from "../../../../packages/domain/creatorAudioContract.js";

const MAX_AUDIO_UPLOAD_MIB = MAX_CREATOR_AUDIO_UPLOAD_BYTES / (1024 * 1024);

// Numeric payload fields the per-track sliders write — const arrays so the
// update helper can build a typed Partial<MusicLayerPayload> patch.
const MUSIC_VOLUME_FIELDS = ["volume"] as const;
const MUSIC_TIMING_FIELDS = [
  "fadeInMs",
  "fadeOutMs",
  "trimStartMs",
  "trimEndMs",
] as const;
type MusicNumericField =
  | (typeof MUSIC_VOLUME_FIELDS)[number]
  | (typeof MUSIC_TIMING_FIELDS)[number];
type AudioMixGainField = "masterVolume" | "originalVolume";

export function CanonicalAudioTracksEditor({
  document,
  setDocument,
}: {
  document: CreatorDocument;
  setDocument: Dispatch<SetStateAction<CreatorDocument>>;
}) {
  const [target, setTarget] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadingArtworkFor, setUploadingArtworkFor] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const uploadController = useRef<AbortController | null>(null);
  const { show } = useToast();
  const layers = document.pages.flatMap((page, pageIndex) =>
    page.layers.map((layer) => ({ pageIndex, layer })),
  );
  const audioMix = (
    document.audioMix && typeof document.audioMix === "object"
      ? document.audioMix
      : {}
  ) as Record<string, unknown>;
  const masterVolume =
    typeof audioMix.masterVolume === "number" ? audioMix.masterVolume : 1;
  const legacySourceVolume = layers
    .filter(({ layer }) => layer.type === "music")
    .map(({ layer }) => layer.payload?.originalVolume)
    .filter((value): value is number => typeof value === "number")
    .at(-1);
  const sourceVolume =
    typeof audioMix.originalVolume === "number"
      ? audioMix.originalVolume
      : legacySourceVolume ?? 1;
  const updateAudioMix = (field: AudioMixGainField, value: number) =>
    setDocument((doc) => ({
      ...doc,
      audioMix: {
        ...((doc.audioMix && typeof doc.audioMix === "object"
          ? doc.audioMix
          : {}) as Record<string, unknown>),
        [field]: value,
      },
    }));
  // Despite the name this patches layer.payload (music-card fields), not
  // layer geometry — typed to the music payload so a text/media field cannot
  // be written here, and guarded to music layers like the composer's media
  // guard. clampLayerPatch is unnecessary: payload fields carry their own
  // schema bounds enforced on save.
  const updateLayer = (
    pageIndex: number,
    layerId: string,
    patch: Partial<MusicLayerPayload>,
  ) =>
    setDocument((doc) => ({
      ...doc,
      pages: doc.pages.map((page, index) =>
        index !== pageIndex
          ? page
          : {
              ...page,
              layers: page.layers.map((layer) =>
                layer.id !== layerId || layer.type !== "music"
                  ? layer
                  : {
                      ...layer,
                      payload: { ...(layer.payload ?? {}), ...patch },
                    },
              ),
            },
      ),
    }));
  const addTrack = async (file: File) => {
    const validation = validateCreatorAudioFile({
      mimeType: file.type,
      fileName: file.name,
      sizeBytes: file.size,
    });
    if (!validation.ok) {
      show(
        validation.reason === "too_large"
          ? `Audio files must be ${MAX_AUDIO_UPLOAD_MIB} MiB or smaller.`
          : validation.reason === "unsupported_format"
            ? "Use an M4A, AAC, OGG/Opus, or WebM audio file. MP3 and WAV are not supported."
            : "Choose a non-empty audio file.",
        "error",
      );
      return;
    }
    const controller = new AbortController();
    uploadController.current = controller;
    setUploading(true);
    setProgress(0);
    try {
      const uploadFile = file.type === validation.contentType
        ? file
        : new File([file], file.name, { type: validation.contentType, lastModified: file.lastModified });
      const receipt = await uploadMediaFile(uploadFile, "uploads", setProgress, controller.signal);
      if (
        receipt.mediaKind !== "audio" &&
        !receipt.contentType.toLowerCase().startsWith("audio/")
      )
        throw new Error(
          "The upload service did not classify this file as audio.",
        );
      const id = `music_${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
      setDocument((doc) => ({
        ...doc,
        pages: doc.pages.map((page, index) =>
          index !== target
            ? page
            : {
                ...page,
                layers: [
                  ...page.layers,
                  {
                    id,
                    type: "music",
                    x: 0.5,
                    y: 0.86,
                    width: 0.35,
                    height: 0.1,
                    scale: 1,
                    rotation: 0,
                    zIndex: page.layers.length,
                    opacity: 1,
                    payload: {
                      trackName: file.name.replace(/\.[^.]+$/, "").slice(0, 120) || "Audio track",
                      artistName: "",
                      previewUrl: receipt.publicUrl,
                      previewFinalizationId: receipt.finalizationId,
                      ...(receipt.mediaAssetId
                        ? { previewMediaAssetId: receipt.mediaAssetId }
                        : {}),
                      volume: 1,
                      fadeInMs: 0,
                      fadeOutMs: 0,
                    },
                  },
                ],
              },
        ),
      }));
      show("Audio track added", "success");
    } catch (error) {
      if (controller.signal.aborted) {
        show("Upload cancelled. Select the file again to start a new upload.", "info");
        return;
      }
      show(
        parseApiError(
          error,
          "Couldn’t upload this track. Re-select the file to resume an interrupted upload.",
        ).message,
        "error",
      );
    } finally {
      if (uploadController.current === controller) uploadController.current = null;
      setUploading(false);
      setProgress(null);
    }
  };
  const addArtwork = async (file: File, pageIndex: number, layerId: string) => {
    if (!file.type.startsWith("image/")) {
      show("Choose an image for the music card artwork.", "error");
      return;
    }
    setUploadingArtworkFor(layerId);
    try {
      const receipt = await uploadMediaFile(file, "poster");
      if (!receipt.contentType.startsWith("image/")) {
        throw new Error("The upload service did not classify this file as an image.");
      }
      updateLayer(pageIndex, layerId, {
        artworkUrl: receipt.publicUrl,
        artworkFinalizationId: receipt.finalizationId,
        artworkMediaAssetId: receipt.mediaAssetId ?? undefined,
      });
      show("Music card artwork added", "success");
    } catch (error) {
      show(parseApiError(error, "Couldn’t upload music card artwork.").message, "error");
    } finally {
      setUploadingArtworkFor(null);
    }
  };
  return (
    <section className="mt-8 border-t border-border-subtle pt-5">
      <h2 className="text-body font-semibold">Music cards and audio</h2>
      <p className="mt-1 text-caption text-text-secondary">
        Upload an audio track to add its editable music card to a frame. Add a cover image, title and artist for the card, then balance audio and set fades or trim.
      </p>
      <p className="mt-1 text-meta text-text-muted">
        Supported audio: MP4/M4A, AAC, OGG/Opus or WebM · maximum {MAX_AUDIO_UPLOAD_MIB} MiB. MP3 and WAV are not supported.
      </p>
      <label className="mt-3 block text-label">
        Overall audio level ({Math.round(masterVolume * 100)}%)
        <input
          aria-label="Overall audio level"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={masterVolume}
          onChange={(event) =>
            updateAudioMix("masterVolume", Number(event.target.value))
          }
          className="mt-2 w-full"
        />
      </label>
      <label className="mt-3 block text-label">
        Original video level ({Math.round(sourceVolume * 100)}%)
        <input
          aria-label="Original video level"
          data-testid="creator-original-video-volume"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={sourceVolume}
          onChange={(event) =>
            updateAudioMix("originalVolume", Number(event.target.value))
          }
          className="mt-2 w-full"
        />
      </label>
      {uploading ? (
        <button
          type="button"
          className="ml-3 text-caption underline"
          data-testid="creator-cancel-audio-upload"
          onClick={() => uploadController.current?.abort()}
        >
          Cancel upload
        </button>
      ) : null}
      <p className="mt-1 text-meta text-text-muted">
        If the page reloads during a large upload, select the same file again to resume it.
      </p>
      <label className="mt-3 block text-meta">
        Add track to frame
        <select
          value={target}
          onChange={(event) => setTarget(Number(event.target.value))}
          className="ml-2 rounded border border-border bg-input px-2 py-1"
        >
          {document.pages.map((page, index) => (
            <option key={page.id} value={index}>
              Frame {index + 1}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-3 inline-block cursor-pointer text-caption font-semibold underline">
        {uploading
          ? `Uploading ${progress == null ? "" : `${Math.round(progress * 100)}%`}`
          : "Add music card from audio file"}
        <input
          className="sr-only"
          aria-label="Add audio track"
          data-testid="creator-add-audio-track"
          type="file"
          accept={CREATOR_AUDIO_FILE_ACCEPT}
          disabled={uploading}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void addTrack(file);
          }}
        />
      </label>
      {layers
        .filter(({ layer }) => layer.type === "music")
        .map(({ pageIndex, layer }) => {
          const payload = layer.payload ?? {};
          const update = (field: MusicNumericField, value: number) => {
            const patch: Partial<MusicLayerPayload> = {};
            patch[field] = value;
            updateLayer(pageIndex, layer.id, patch);
          };
          return (
            <article
              key={`${document.pages[pageIndex]?.id}:${layer.id}`}
              className="mt-3 rounded-md border border-border-subtle p-3"
            >
              <p className="text-caption font-semibold">
                {String(payload.trackName ?? "Audio track")} · Frame{" "}
                {pageIndex + 1}
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-[auto_1fr] sm:items-start">
                {typeof payload.artworkUrl === "string" ? (
                  <Image src={payload.artworkUrl} alt="Music card cover art" width={64} height={64} unoptimized className="h-16 w-16 rounded object-cover" />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded bg-brand-subtle text-[24px]" aria-hidden="true">♫</div>
                )}
                <div className="space-y-2">
                  <label className="block text-meta">Track title
                    <input value={String(payload.trackName ?? "Audio track")} maxLength={120} onChange={(event) => updateLayer(pageIndex, layer.id, { trackName: event.target.value || "Audio track" })} className="mt-1 w-full rounded border border-border bg-input px-2 py-1 text-caption" />
                  </label>
                  <label className="block text-meta">Artist
                    <input value={String(payload.artistName ?? "")} maxLength={120} onChange={(event) => updateLayer(pageIndex, layer.id, { artistName: event.target.value })} className="mt-1 w-full rounded border border-border bg-input px-2 py-1 text-caption" />
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="cursor-pointer text-caption font-medium underline">
                      {uploadingArtworkFor === layer.id ? "Uploading artwork…" : typeof payload.artworkUrl === "string" ? "Replace cover art" : "Add cover art"}
                      <input className="sr-only" type="file" accept="image/*" aria-label={`Choose cover art for ${String(payload.trackName ?? "music card")}`} disabled={uploadingArtworkFor !== null} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void addArtwork(file, pageIndex, layer.id); }} />
                    </label>
                    {typeof payload.artworkUrl === "string" ? <button type="button" className="text-caption underline" onClick={() => updateLayer(pageIndex, layer.id, { artworkUrl: undefined, artworkFinalizationId: undefined, artworkMediaAssetId: undefined })}>Remove cover art</button> : null}
                  </div>
                </div>
              </div>
              {typeof payload.previewUrl === "string" ? (
                <audio
                  controls
                  preload="none"
                  ref={(element) => {
                    if (element)
                      element.volume = Math.min(
                        1,
                        Math.max(0, Number(payload.volume ?? 1)),
                      );
                  }}
                  src={payload.previewUrl}
                  className="mt-2 w-full"
                >
                  Audio preview is not supported in this browser.
                </audio>
              ) : (
                <p className="mt-2 text-meta">No preview audio is attached.</p>
              )}
              {MUSIC_VOLUME_FIELDS.map((field) => (
                <label key={field} className="mt-2 block text-meta">
                  Track volume{" "}
                  ({Math.round(Number(payload[field] ?? 1) * 100)}%)
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={Number(payload[field] ?? 1)}
                    onChange={(event) =>
                      update(field, Number(event.target.value))
                    }
                    className="mt-1 w-full"
                  />
                </label>
              ))}
              {MUSIC_TIMING_FIELDS.map((field) => (
                <label
                  key={field}
                  className="mt-2 inline-block w-1/2 pr-2 text-meta"
                >
                  {field === "fadeInMs"
                    ? "Fade in (seconds)"
                    : field === "fadeOutMs"
                      ? "Fade out (seconds)"
                      : field === "trimStartMs"
                        ? "Start (seconds)"
                        : "End (seconds)"}
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={Number(payload[field] ?? 0) / 1000}
                    onChange={(event) =>
                      update(
                        field,
                        Math.max(0, Number(event.target.value) * 1000 || 0),
                      )
                    }
                    className="mt-1 w-full rounded border border-border bg-input px-2 py-1"
                  />
                </label>
              ))}
            </article>
          );
        })}
    </section>
  );
}
