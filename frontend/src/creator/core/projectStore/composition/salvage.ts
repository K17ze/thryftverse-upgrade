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

/**
 * One entry in the salvage report naming WHAT was lost and WHERE.
 * `loss` is 'page' for a dropped page, 'layer' for a dropped layer, the
 * dotted field path that made a dropped layer unrecoverable, or a dotted
 * field path excised from a layer that was kept (per-field salvage).
 */
export interface CreatorDocumentDrop {
  /** Page the drop belongs to; null when the page itself was dropped. */
  pageId: string | null;
  /** Layer id read from the raw layer when available; null otherwise. */
  layerId: string | null;
  /** Layer type discriminator read from the raw layer when available. */
  layerType?: string;
  loss: string;
}

export interface CreatorDocumentParseResult {
  status: DocumentParseStatus;
  /** Present for every status except a strict failure that could not be
      salvaged. Callers must not persist a `partial`/`version_mismatch`
      document back over the stored bytes — the parse is lossy. */
  document?: CreatorDocument;
  droppedLayerCount: number;
  droppedPageCount: number;
  /** Per-item detail behind the counts — which page/layer/field was
      dropped or excised. Empty on strict success. */
  droppedDetails: CreatorDocumentDrop[];
  error?: string;
}

const FAILED: CreatorDocumentParseResult = {
  status: 'failed',
  droppedLayerCount: 0,
  droppedPageCount: 0,
  droppedDetails: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function rawVersion(raw: Record<string, unknown>): number | null {
  return typeof raw.version === 'number' ? raw.version : null;
}

// ── Per-field layer salvage ────────────────────────────────────────
//
// A layer that fails strict parse used to drop WHOLE — one bad optional
// field (a corrupt speedCurve point, a malformed effect node) took the
// media, text or sticker down with it. The salvage below excises the
// smallest offending subtree instead: each zod issue path is walked from
// deepest to shallowest and the first deletable ancestor is removed,
// then the layer is re-validated. Deleting a field that turns out to be
// required simply fails the next parse at the same path, and the walk
// escalates to its parent — so the loop converges on either a valid
// layer (with defaults filling optional gaps) or an honest drop.
//
// Root fields `type`, `id` and `payload` are never excised: without them
// the layer has no identity or content, so the drop is reported with
// the field path that made it unrecoverable.

/** Cap on excision iterations — a corrupt layer needs a handful; the
    bound only exists so a pathological payload cannot loop forever. */
const MAX_SALVAGE_STEPS = 100;

const PROTECTED_LAYER_FIELDS = new Set(['type', 'id', 'payload']);

function joinPath(path: ReadonlyArray<PropertyKey>): string {
  return path.map(String).join('.');
}

/** Array-index segment → number, or null when the segment is not one. */
function toIndex(seg: PropertyKey): number | null {
  if (typeof seg === 'number') return Number.isInteger(seg) ? seg : null;
  if (typeof seg === 'string' && /^\d+$/.test(seg)) return Number(seg);
  return null;
}

/**
 * Delete the value at `path` inside `root` — object keys are removed,
 * array indices are spliced out (dropping one bad element, not the
 * array). Returns true only when something was actually removed, so a
 * "Required" issue pointing at an already-absent field reports false
 * and the caller escalates to the parent path.
 */
function deleteAtPath(root: unknown, path: ReadonlyArray<PropertyKey>): boolean {
  if (path.length === 0) return false;
  let node: unknown = root;
  for (let i = 0; i < path.length - 1; i++) {
    const seg = path[i];
    if (Array.isArray(node)) {
      const idx = toIndex(seg);
      if (idx === null || idx < 0 || idx >= node.length) return false;
      node = node[idx];
    } else if (isRecord(node)) {
      if (!(seg in node)) return false;
      node = (node as Record<PropertyKey, unknown>)[seg];
    } else {
      return false;
    }
  }
  const last = path[path.length - 1];
  if (Array.isArray(node)) {
    const idx = toIndex(last);
    if (idx === null || idx < 0 || idx >= node.length) return false;
    node.splice(idx, 1);
    return true;
  }
  if (isRecord(node)) {
    if (!(last in node)) return false;
    delete (node as Record<PropertyKey, unknown>)[last];
    return true;
  }
  return false;
}

interface SalvagedLayer {
  /** The re-validated layer, or null when nothing trustworthy remained. */
  layer: z.infer<typeof CreatorLayerSchema> | null;
  /** Dotted paths excised from a kept layer (empty when dropped). */
  excisedFields: string[];
  /** For a dropped layer: the field path that made it unrecoverable. */
  cause?: string;
}

/**
 * Salvage one raw layer: strict parse first, then iterative per-field
 * excision. The candidate is a deep clone — the caller's raw payload is
 * never mutated.
 */
function salvageLayer(rawLayer: unknown): SalvagedLayer {
  const strict = CreatorLayerSchema.safeParse(rawLayer);
  if (strict.success) return { layer: strict.data, excisedFields: [] };
  if (!isRecord(rawLayer)) {
    return { layer: null, excisedFields: [], cause: '<not an object>' };
  }

  // Deep clone via JSON — draft payloads are JSON-safe by construction.
  let candidate: Record<string, unknown>;
  try {
    candidate = JSON.parse(JSON.stringify(rawLayer)) as Record<string, unknown>;
  } catch {
    return { layer: null, excisedFields: [], cause: '<unserializable>' };
  }

  const excisedFields: string[] = [];
  let lastIssuePath: string | undefined;

  for (let step = 0; step < MAX_SALVAGE_STEPS; step++) {
    const parsed = CreatorLayerSchema.safeParse(candidate);
    if (parsed.success) {
      return { layer: parsed.data, excisedFields };
    }
    const issue = parsed.error.issues[0];
    if (!issue || issue.path.length === 0) {
      return { layer: null, excisedFields: [], cause: lastIssuePath ?? '<unparseable>' };
    }
    lastIssuePath = joinPath(issue.path);

    // Walk the issue path deepest → shallowest and remove the first
    // ancestor that actually exists. Skipping protected root fields
    // means an issue that can only be fixed by deleting `type`, `id` or
    // `payload` leaves the layer unrecoverable — the honest drop.
    let removed = false;
    for (let depth = issue.path.length; depth >= 1; depth--) {
      const prefix = issue.path.slice(0, depth);
      if (prefix.length === 1 && PROTECTED_LAYER_FIELDS.has(String(prefix[0]))) continue;
      if (deleteAtPath(candidate, prefix)) {
        excisedFields.push(joinPath(prefix));
        removed = true;
        break;
      }
    }
    if (!removed) {
      return { layer: null, excisedFields: [], cause: lastIssuePath };
    }
  }

  return { layer: null, excisedFields: [], cause: lastIssuePath ?? '<unparseable>' };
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
      droppedDetails: [],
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
  const droppedDetails: CreatorDocumentDrop[] = [];
  const pages: CreatorPage[] = [];

  for (const rawPage of rawPages) {
    if (!isRecord(rawPage) || typeof rawPage.id !== 'string' || rawPage.id.length === 0) {
      droppedPageCount += 1;
      droppedDetails.push({
        pageId: isRecord(rawPage) && typeof rawPage.id === 'string' ? rawPage.id : null,
        layerId: null,
        loss: 'page',
      });
      continue;
    }
    const pageId = rawPage.id;

    const rawLayers = Array.isArray(rawPage.layers) ? rawPage.layers : [];
    const layers: z.infer<typeof CreatorLayerSchema>[] = [];
    for (const rawLayer of rawLayers) {
      const salvaged = salvageLayer(rawLayer);
      if (salvaged.layer) {
        layers.push(salvaged.layer);
        // A kept layer can still have lost fields — name each excised
        // path so the report says WHAT was dropped, not just a count.
        for (const field of salvaged.excisedFields) {
          droppedDetails.push({
            pageId,
            layerId: salvaged.layer.id,
            layerType: salvaged.layer.type,
            loss: field,
          });
        }
      } else {
        droppedLayerCount += 1;
        droppedDetails.push({
          pageId,
          layerId: isRecord(rawLayer) && typeof rawLayer.id === 'string' ? rawLayer.id : null,
          layerType: isRecord(rawLayer) && typeof rawLayer.type === 'string' ? rawLayer.type : undefined,
          loss: salvaged.cause ?? 'layer',
        });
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
      droppedDetails.push({ pageId, layerId: null, loss: 'page' });
    }
  }

  if (pages.length === 0) return { ...FAILED, error: strict.error.message };
  // A document cannot exceed the page cap; extra pages are reported as
  // dropped rather than failing the whole parse.
  if (pages.length > 10) {
    droppedPageCount += pages.length - 10;
    for (const truncated of pages.slice(10)) {
      droppedDetails.push({ pageId: truncated.id, layerId: null, loss: 'page' });
    }
    pages.length = 10;
  }

  const rebuilt = CreatorDocumentSchema.safeParse({ ...probe.data, pages });
  if (!rebuilt.success) return { ...FAILED, error: strict.error.message };

  return {
    status: newer ? 'version_mismatch' : 'partial',
    document: rebuilt.data,
    droppedLayerCount,
    droppedPageCount,
    droppedDetails,
    error: strict.error.message,
  };
}
