/**
 * Framing a draft with the renderer that is not on this device.
 *
 * The device export draws seven of the thirteen overlay kinds and refuses the
 * other six with a named reason; `imageSaveFailureCopy` turns that refusal into
 * a sentence a person can act on. This module is what happens when the person
 * still wants the frame: the same document, the same page, framed by the API's
 * composition renderer — the one that draws polls, countdowns, question boxes,
 * links, hashtags, clocks and weather — and fetched back as bytes written into
 * the cache directory the camera-roll save already reads from. No second
 * composition path, no second palette: the request is the document the composer
 * is holding.
 *
 * Two facts are checked before any request is made, because both are knowable
 * here and both decide whether a request could succeed at all: the page needs a
 * media layer to be framed (`visibleMediaLayers` — the same selection the local
 * export makes, so the two paths cannot disagree about what a page's media is),
 * and its media must be reachable by the server. A `file:///` photo that only
 * exists on this device is not a URL the server can open, so a local-only draft
 * has no server-side frame; that is reported as `media_local` here rather than
 * discovered as a 409 three requests later.
 *
 * What is deliberately NOT checked here is which layer kinds the server's
 * renderer draws. That table belongs to the renderer; restating it on the client
 * would create a second authority over one question, and the endpoint already
 * answers with its own reason.
 */
import * as FileSystem from 'expo-file-system/legacy';

import { fetchWithAuth } from '../../lib/apiClient';
import { safeCacheName } from '../../services/publishedMediaSave';
import { visibleMediaLayers } from './mediaExportService';
import type { CreatorDocument } from '../core/projectStore/composition';

/** A reason the server cannot be asked for this frame at all. */
export type ServerFramePrecondition =
  /** The page id is not part of this document. */
  | 'no_page'
  /** Every media layer on the page is hidden or fully transparent. */
  | 'no_media'
  /** The page is a video page; a still frame is not what it holds. */
  | 'video_page'
  /** The page's media exists only on this device, so no server can open it. */
  | 'media_local';

/** A reason the server refused, mapped from its own refusal codes. */
export type ServerFrameFailure =
  | 'not_signed_in'
  | 'document_missing'
  | 'no_page'
  | 'video_page'
  | 'media_unbound'
  | 'media_not_ready'
  | 'document_invalid'
  | 'render_failed'
  | 'no_cache_directory';

export type ServerFrameResult =
  | { ok: true; savedUri: string; contentType: string; byteLength: number }
  | { ok: false; cause: ServerFrameFailure; detail?: string };

const REMOTE_URI = /^https?:\/\//i;

const RENDER_REFUSAL_CODES: Record<string, ServerFrameFailure> = {
  CREATOR_RENDER_NO_PAGE: 'no_page',
  CREATOR_RENDER_VIDEO_PAGE: 'video_page',
  CREATOR_RENDER_MEDIA_UNBOUND: 'media_unbound',
  CREATOR_RENDER_FAILED: 'render_failed',
  CREATOR_DOCUMENT_INVALID: 'document_invalid',
  MEDIA_NOT_READY: 'media_not_ready',
};

/**
 * Whether this page could be framed by the API, from what this device can see.
 * A `possible: true` here is not a promise that the render succeeds — media
 * readiness is server truth, and layer-kind support belongs to the renderer.
 */
export function serverFramePreconditions(
  document: CreatorDocument,
  pageId: string,
): { possible: true; pageIndex: number } | { possible: false; reason: ServerFramePrecondition } {
  const pageIndex = document.pages.findIndex((page) => page.id === pageId);
  if (pageIndex < 0) return { possible: false, reason: 'no_page' };

  const page = document.pages[pageIndex]!;
  const media = visibleMediaLayers(page);
  if (media.length === 0) return { possible: false, reason: 'no_media' };
  if (media.some((layer) => layer.payload.mediaType === 'video')) {
    return { possible: false, reason: 'video_page' };
  }
  if (!media.some((layer) => typeof layer.payload.mediaUri === 'string' && REMOTE_URI.test(layer.payload.mediaUri))) {
    return { possible: false, reason: 'media_local' };
  }
  return { possible: true, pageIndex };
}

/** The extension the camera roll expects for the content type the server named. */
function extensionFor(contentType: string): string {
  if (contentType.includes('png')) return 'png';
  if (contentType.includes('webp')) return 'webp';
  // The composition renderer publishes JPEG for every still frame; an
  // unrecognised type still has to be written under some name.
  return 'jpg';
}

/**
 * Chunked on purpose: `String.fromCharCode` over a whole multi-megabyte frame
 * passes more arguments than the engine will take.
 */
function toBase64(bytes: Uint8Array): string {
  const chunk = 8192;
  let out = '';
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    out += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(out);
}

async function refusalCause(response: Response): Promise<ServerFrameResult> {
  if (response.status === 401 || response.status === 403) return { ok: false, cause: 'not_signed_in' };
  let code: unknown = null;
  try {
    const body = (await response.json()) as { code?: unknown; error?: unknown };
    code = body?.code;
    if (typeof body?.error === 'string') {
      return { ok: false, cause: RENDER_REFUSAL_CODES[String(code)] ?? 'render_failed', detail: body.error };
    }
  } catch {
    // A refusal without a readable body is still a refusal with a status.
  }
  if (typeof code === 'string' && RENDER_REFUSAL_CODES[code]) return { ok: false, cause: RENDER_REFUSAL_CODES[code] };
  if (response.status === 404) return { ok: false, cause: 'document_missing' };
  return { ok: false, cause: 'render_failed', detail: `HTTP ${response.status}` };
}

/**
 * Ask the API to render one page of this document and put the frame where the
 * camera-roll save can reach it. Returns a cause rather than throwing: the
 * calling surface already has an error path with wording for the local refusal,
 * and a server refusal is a different sentence.
 */
export async function renderDraftFrameOnServer({
  document,
  pageId,
  signal,
}: {
  document: CreatorDocument;
  pageId: string;
  signal?: AbortSignal;
}): Promise<ServerFrameResult> {
  const preconditions = serverFramePreconditions(document, pageId);
  if (!preconditions.possible) {
    return { ok: false, cause: 'media_unbound', detail: preconditions.reason };
  }

  const path = `/creator/documents/${encodeURIComponent(document.id)}/renders?pageIndex=${preconditions.pageIndex}`;
  let response: Response;
  try {
    response = await fetchWithAuth(path, { method: 'GET' }, { signal });
  } catch (error) {
    return { ok: false, cause: 'render_failed', detail: error instanceof Error ? error.message : String(error) };
  }
  if (!response.ok) return refusalCause(response);

  const contentType = response.headers.get('content-type') ?? 'image/jpeg';
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    return { ok: false, cause: 'render_failed', detail: error instanceof Error ? error.message : String(error) };
  }
  if (bytes.length === 0) return { ok: false, cause: 'render_failed', detail: 'empty frame' };

  const cacheDirectory = FileSystem.cacheDirectory;
  if (!cacheDirectory) return { ok: false, cause: 'no_cache_directory' };

  const fileName = safeCacheName(`draft-frame-${document.id}-p${preconditions.pageIndex}.${extensionFor(contentType)}`);
  const destination = `${cacheDirectory}${fileName}`;
  try {
    await FileSystem.writeAsStringAsync(destination, toBase64(bytes), { encoding: 'base64' });
  } catch (error) {
    return { ok: false, cause: 'no_cache_directory', detail: error instanceof Error ? error.message : String(error) };
  }

  return { ok: true, savedUri: destination, contentType, byteLength: bytes.length };
}

/**
 * What each server refusal means to the person who pressed Save. Mirrors
 * `imageSaveFailureCopy` in the same way the request mirrors it: a named
 * condition and what to do next, never "something went wrong".
 */
export function serverFrameFailureCopy(cause: ServerFrameFailure): string {
  switch (cause) {
    case 'not_signed_in':
      return 'Sign in to save this frame from the server — nothing in your frame was changed.';
    case 'document_missing':
      return 'This frame is not saved on the server yet. Publish it once and it can be framed there.';
    case 'no_page':
      return 'This frame is no longer part of the saved draft.';
    case 'video_page':
      return 'This frame is a video. Publish it to get the clip, or export a still frame.';
    case 'media_unbound':
      return "The photo in this frame is only on this device, so the server can't frame it. Publish to send it up.";
    case 'media_not_ready':
      return 'A photo in this frame is still being prepared on the server — try again in a moment.';
    case 'document_invalid':
      return 'The saved version of this draft is missing something the server needs to draw it.';
    case 'no_cache_directory':
      return "This device has no room to hold the frame it was given. Free up space and try again.";
    case 'render_failed':
      return 'The frame could not be rendered. Nothing in your frame was changed.';
  }
}
