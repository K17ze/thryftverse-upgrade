import { z } from 'zod';

import { CreatorDocumentSchema, type CreatorDocument } from './document';
import { CreatorLayerSchema } from './layers';
import { CreatorPageSchema, type CreatorPage } from './pages';
import { LATEST_DOCUMENT_VERSION } from './migrations';

// ── Tolerant document parsing ──────────────────────────────────────
//
// Drafts persist across app versions. A single corrupt layer, a sticker
// payload written by a newer build, or a page with an invalid duration
// currently invalidates the entire document — the draft still lists but
// loads as `null`, which reads to the user as silent data loss.
//
// Snapchat's SnapDoc pipeline models this explicitly via
// SnapDocParseResult { SUCCESS, PARTIAL, VERSION_MISMATCH, FAILED }
// (REA evidence: snapchat managed layer, com.snap.modules.snap_editor_export).
// This module implements the same contract for CreatorDocument: a strict
// parse first, then per-layer salvage that preserves every layer that
// still validates and reports exactly what was dropped.

export type DocumentParseStatus =
  | 'success'
  | 'partial'
  | 'version_mismatch'
  | 'failed';

export interface CreatorDocumentParseResult {
  status: DocumentParseStatus;
  /** Present for every status except a strict failure that could not be
      salvaged. Callers must not persist a `partial`/`version_mismatch`
      document back over the stored bytes — the parse is lossy. */
  document?: CreatorDocument;
  droppedLayerCount: number;
  droppedPageCount: number;
  error?: string;
}

const FAILED: CreatorDocumentParseResult = {
  status: 'failed',
  droppedLayerCount: 0,
  droppedPageCount: 0,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function rawVersion(raw: Record<string, unknown>): number | null {
  return typeof raw.version === 'number' ? raw.version : null;
}

/**
 * Parse a raw document payload into a tri-state result.
 *
 * Status semantics mirror SnapDocParseResult:
 *  - `success`           — strict schema parse passed
 *  - `partial`           — strict parse failed; a valid document was
 *                          rebuilt with the invalid layers/pages removed
 *  - `version_mismatch`  — `version` exceeds LATEST_DOCUMENT_VERSION;
 *                          the document is attached on a best-effort basis
 *                          (strict parse, else salvaged)
 *  - `failed`            — nothing trustworthy could be recovered
 *
 * Envelope fields (`canvas`, `metadata`) must strict-parse. Metadata in
 * particular is integrity-critical: `visibility` defaults to 'public',
 * so defaulting a corrupt metadata block could silently widen a private
 * draft's audience. When the envelope is bad the draft falls back to the
 * checkpoint path rather than guessing.
 */
export function parseCreatorDocument(raw: unknown): CreatorDocumentParseResult {
  const strict = CreatorDocumentSchema.safeParse(raw);
  if (strict.success) {
    const version = strict.data.version;
    return {
      status: version > LATEST_DOCUMENT_VERSION ? 'version_mismatch' : 'success',
      document: strict.data,
      droppedLayerCount: 0,
      droppedPageCount: 0,
    };
  }

  if (!isRecord(raw)) return { ...FAILED, error: strict.error.message };

  const newer = (rawVersion(raw) ?? 0) > LATEST_DOCUMENT_VERSION;

  // Validate the envelope by substituting a known-good single page. If
  // canvas/metadata/assetRegistry strict-parse, the only corruption is
  // inside `pages` and layer-level salvage is safe.
  const probe = CreatorDocumentSchema.safeParse({
    ...raw,
    pages: [{ id: '__probe__', layers: [] }],
  });
  if (!probe.success) return { ...FAILED, error: strict.error.message };

  const rawPages = Array.isArray(raw.pages) ? raw.pages : [];
  let droppedLayerCount = 0;
  let droppedPageCount = 0;
  const pages: CreatorPage[] = [];

  for (const rawPage of rawPages) {
    if (!isRecord(rawPage) || typeof rawPage.id !== 'string' || rawPage.id.length === 0) {
      droppedPageCount += 1;
      continue;
    }

    const rawLayers = Array.isArray(rawPage.layers) ? rawPage.layers : [];
    const layers: z.infer<typeof CreatorLayerSchema>[] = [];
    for (const rawLayer of rawLayers) {
      const layer = CreatorLayerSchema.safeParse(rawLayer);
      if (layer.success) {
        layers.push(layer.data);
      } else {
        droppedLayerCount += 1;
      }
    }

    // Keep optional page fields only when they are individually valid —
    // a corrupt durationMs must not take the whole page down with it.
    const candidate: Record<string, unknown> = { id: rawPage.id, layers };
    if (typeof rawPage.durationMs === 'number') candidate.durationMs = rawPage.durationMs;
    if (typeof rawPage.transitionId === 'string') candidate.transitionId = rawPage.transitionId;
    if (typeof rawPage.transitionDurationMs === 'number') {
      candidate.transitionDurationMs = rawPage.transitionDurationMs;
    }
    let page = CreatorPageSchema.safeParse(candidate);
    if (!page.success) {
      page = CreatorPageSchema.safeParse({ id: rawPage.id, layers });
    }
    if (page.success) {
      pages.push(page.data);
    } else {
      droppedPageCount += 1;
      droppedLayerCount += layers.length;
    }
  }

  if (pages.length === 0) return { ...FAILED, error: strict.error.message };
  // A document cannot exceed the page cap; extra pages are reported as
  // dropped rather than failing the whole parse.
  if (pages.length > 10) {
    droppedPageCount += pages.length - 10;
    pages.length = 10;
  }

  const rebuilt = CreatorDocumentSchema.safeParse({ ...probe.data, pages });
  if (!rebuilt.success) return { ...FAILED, error: strict.error.message };

  return {
    status: newer ? 'version_mismatch' : 'partial',
    document: rebuilt.data,
    droppedLayerCount,
    droppedPageCount,
    error: strict.error.message,
  };
}
