/**
 * Web galleria service — mirrors frontend/src/services/galleriaApi.ts.
 * Maps the API contract onto the web editorial model (fixtures-media
 * types) so the magazine surfaces render real curated content in live
 * mode and nothing is fabricated.
 *
 * Contract notes:
 *  - `/galleria/collections` items carry `itemIds` — collection-item row
 *    ids, NOT listing ids. Web cards only use them for the piece count.
 *  - Collection detail items carry an optional `listingId` — the only
 *    real link to a shoppable PDP. Items without one render as editorial
 *    cards (title + valuation + story), never as fake listings.
 *  - All /galleria/* endpoints require auth — guests get a sign-in gate,
 *    not a fabricated landing.
 */

import { fetchJson } from '../http';
import type {
  EditorialBlock,
  GalleriaEditorial,
  GalleriaFeaturedCollection,
} from '@/lib/data/fixtures-media';

// ── Wire shapes (backend/api/src/routes/galleria.ts mappers) ─────────────────

interface ApiCollection {
  id: string;
  title: string;
  subtitle: string;
  curator: string;
  curatorAvatar: string;
  coverImage: string;
  theme: string;
  publishedAt: string;
  itemIds: string[];
}

export interface ApiGalleriaItem {
  id: string;
  title: string;
  valuation: number;
  image: string;
  collection: string;
  story: string;
  aspectRatio: number;
  listingId?: string;
}

/** The wire shape of a structured story body. It is identical to the
 *  backend's `editorialBlockSchema` and to the fixture editorial model — one
 *  document, three descriptions of it, deliberately kept parallel. */
type ApiEditorialBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h2'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'quote'; text: string; credit?: string };

interface ApiEditorial {
  id: string;
  title: string;
  excerpt: string;
  heroImageUrl: string;
  authorName: string;
  authorAvatar: string;
  /** Null on a draft — nothing has been published yet. */
  publishedAt: string | null;
  readTimeMinutes: number;
  /** The flat paragraph array every consumer of this endpoint has always had. */
  bodyContent: string[];
  /** The same story with its structure, when the row has one. */
  bodyBlocks?: ApiEditorialBlock[] | null;
  theme: string;
}

// ── Mapping ─────────────────────────────────────────────────────────────────

/** The API has no issue numbering — the masthead tag derives from the
 *  piece's own publish date ("October 2026"), never a fabricated "Issue 04".
 *  An unpublished draft gets the honest word instead of a made-up tag. */
function issueLabelFor(publishedAt: string | null): string {
  if (!publishedAt) return 'Unpublished draft';
  const d = new Date(publishedAt);
  if (Number.isNaN(d.getTime())) return 'Editorial';
  return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

function mapCollection(raw: ApiCollection): GalleriaFeaturedCollection {
  return {
    id: raw.id,
    title: raw.title,
    dek: raw.subtitle,
    coverUri: raw.coverImage,
    // The API carries no cover aspect — the rail's authored 4/5 grammar is
    // a layout choice, not data.
    aspectRatio: 4 / 5,
    // Item-row ids — only ever used for the "N pieces" count. Resolving
    // real listings goes through the collection detail's listingId field.
    listingIds: raw.itemIds ?? [],
    theme: raw.theme || 'Collection',
    curator: {
      name: raw.curator || 'Thryftverse',
      role: 'Curator',
      avatarUri: raw.curatorAvatar || '',
    },
    publishedAt: raw.publishedAt,
  };
}

/** Wire JSON is not a promise: a row written by another client, or before the
 *  block column existed, arrives as whatever it arrives as. Anything that is
 *  not a paragraph-shaped object falls back to the flat body array. */
function wireBlocks(raw: ApiEditorial['bodyBlocks']): EditorialBlock[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const blocks: EditorialBlock[] = [];
  for (const block of raw) {
    if (!block || typeof block !== 'object') continue;
    if (block.kind === 'p' || block.kind === 'h2') {
      const text = typeof block.text === 'string' ? block.text.trim() : '';
      if (text) blocks.push({ kind: block.kind, text });
    } else if (block.kind === 'list' && Array.isArray(block.items)) {
      const items = block.items.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
      if (items.length > 0) blocks.push({ kind: 'list', items });
    } else if (block.kind === 'quote') {
      const text = typeof block.text === 'string' ? block.text.trim() : '';
      if (text) blocks.push({ kind: 'quote', text, credit: block.credit ?? '' });
    }
  }
  return blocks.length > 0 ? blocks : null;
}

function mapEditorial(raw: ApiEditorial): GalleriaEditorial {
  const structured = wireBlocks(raw.bodyBlocks);
  return {
    id: raw.id,
    issueLabel: issueLabelFor(raw.publishedAt),
    kicker: raw.theme || 'Editorial',
    title: raw.title,
    dek: raw.excerpt,
    heroUri: raw.heroImageUrl,
    author: {
      name: raw.authorName || 'Galleria',
      role: 'Editorial desk',
      avatarUri: raw.authorAvatar || '',
    },
    publishedAt: raw.publishedAt ?? '',
    readMinutes: raw.readTimeMinutes,
    // A structured row renders with its subheads and pull quote; a row that
    // only has flat text renders as flat text. Neither is invented.
    body: structured ?? (raw.bodyContent ?? []).map<EditorialBlock>((text) => ({ kind: 'p', text })),
    // Editorials carry no listing linkage in the API — the "Shop the story"
    // rail stays empty rather than pinning unrelated listings.
    listingIds: [],
  };
}

// ── Public API ──────────────────────────────────────────────────────────────

/** GET /galleria/collections — published curated edits, newest first. */
export async function fetchGalleriaCollections(
  signal?: AbortSignal,
): Promise<GalleriaFeaturedCollection[]> {
  const payload = await fetchJson<{ items: ApiCollection[] }>(
    '/galleria/collections?limit=24',
    undefined,
    { signal },
  );
  return (payload.items ?? []).map(mapCollection);
}

/** GET /galleria/editorials — published stories, newest first. */
export async function fetchGalleriaEditorials(
  signal?: AbortSignal,
): Promise<GalleriaEditorial[]> {
  const payload = await fetchJson<{ items: ApiEditorial[] }>(
    '/galleria/editorials?limit=24',
    undefined,
    { signal },
  );
  return (payload.items ?? []).map(mapEditorial);
}

/** GET /galleria/collections/:id — collection + its item rows. */
export async function fetchGalleriaCollection(
  id: string,
  signal?: AbortSignal,
): Promise<{ collection: GalleriaFeaturedCollection; items: ApiGalleriaItem[] } | null> {
  const payload = await fetchJson<{ collection?: ApiCollection; items?: ApiGalleriaItem[] }>(
    `/galleria/collections/${encodeURIComponent(id)}`,
    undefined,
    { signal },
  );
  if (!payload.collection) return null;
  return {
    collection: mapCollection(payload.collection),
    items: (payload.items ?? []).map((i) => ({
      ...i,
      collection: payload.collection!.title,
    })),
  };
}

/** GET /galleria/editorials/:id — one story for the reader route.
 *  A 404 means unpublished/moved — callers render "not found", not a
 *  substitute article. */
export async function fetchGalleriaEditorial(
  id: string,
  signal?: AbortSignal,
): Promise<GalleriaEditorial | null> {
  const payload = await fetchJson<{ editorial?: ApiEditorial }>(
    `/galleria/editorials/${encodeURIComponent(id)}`,
    undefined,
    { signal },
  );
  return payload.editorial ? mapEditorial(payload.editorial) : null;
}

/** Featured pieces for the hub grid — pulls the newest collections'
 *  details and surfaces items that link to real listings. Items without a
 *  listingId are still shoppable-looking media, so only listing-backed
 *  pieces are returned (mirrors mobile fetchFeaturedAssets). */
export async function fetchGalleriaFeaturedAssets(
  signal?: AbortSignal,
): Promise<{ item: ApiGalleriaItem; collectionTitle: string }[]> {
  const { items: collections } = await fetchJson<{ items: ApiCollection[] }>(
    '/galleria/collections?limit=6',
    undefined,
    { signal },
  );
  const details = await Promise.all(
    (collections ?? [])
      .slice(0, 4)
      .map((c) =>
        fetchJson<{ collection?: ApiCollection; items?: ApiGalleriaItem[] }>(
          `/galleria/collections/${encodeURIComponent(c.id)}`,
          undefined,
          { signal },
        ).catch(() => null),
      ),
  );
  const out: { item: ApiGalleriaItem; collectionTitle: string }[] = [];
  for (const detail of details) {
    if (!detail?.collection) continue;
    for (const item of (detail.items ?? []).slice(0, 2)) {
      if (item.listingId) {
        out.push({ item, collectionTitle: detail.collection.title });
      }
    }
  }
  return out;
}

// ── Authoring (the desk) ─────────────────────────────────────────────────────
// These four calls are the whole write path for the department. The rules
// they speak to are the backend's: any member may hold a draft, publishing
// is the desk's role, and only the author or the desk may edit or withdraw
// a piece. A 403 is surfaced to the caller as an error, never smoothed into
// a success, because "you can write but you cannot publish" is information
// a member needs.

/**
 * A story the member wrote in this browser carries this id prefix. It is a
 * contract, not an implementation detail: the route resolver uses it to know
 * that a fixture-mode miss is not a verdict (the server has no copy of a
 * device-authored post), and the reader uses it to resolve the story from the
 * desk store. It lives here so the API layer is the one place that owns the
 * shape of a story id.
 */
export const DESK_POST_ID_PREFIX = 'desk-';

/** What the desk composer submits, in the model's own vocabulary. */
export interface GalleriaEditorialDraft {
  title: string;
  excerpt: string;
  theme: string;
  heroImageUrl: string;
  authorName: string;
  authorAvatar: string;
  blocks: EditorialBlock[];
  readTimeMinutes: number;
  status: 'draft' | 'published';
}

function draftPayload(draft: GalleriaEditorialDraft) {
  return {
    title: draft.title,
    excerpt: draft.excerpt,
    theme: draft.theme,
    heroImageUrl: draft.heroImageUrl,
    authorName: draft.authorName,
    authorAvatar: draft.authorAvatar,
    bodyBlocks: draft.blocks,
    readTimeMinutes: draft.readTimeMinutes,
    status: draft.status,
  };
}

/** GET /galleria/editorials/mine — the caller's own pieces, any status. */
export async function fetchMyGalleriaEditorials(
  signal?: AbortSignal,
): Promise<GalleriaEditorial[]> {
  const payload = await fetchJson<{ items: ApiEditorial[] }>(
    '/galleria/editorials/mine',
    undefined,
    { signal },
  );
  return (payload.items ?? []).map(mapEditorial);
}

/** POST /galleria/editorials — returns the new row's id. */
export async function createGalleriaEditorial(
  draft: GalleriaEditorialDraft,
  signal?: AbortSignal,
): Promise<string> {
  const payload = await fetchJson<{ ok: true; id: string }>(
    '/galleria/editorials',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draftPayload(draft)),
    },
    { signal },
  );
  return payload.id;
}

/** PATCH /galleria/editorials/:id — a partial edit by the author or the desk. */
export async function updateGalleriaEditorial(
  id: string,
  patch: Partial<GalleriaEditorialDraft>,
  signal?: AbortSignal,
): Promise<void> {
  const body: Record<string, unknown> = {};
  if (patch.title !== undefined) body.title = patch.title;
  if (patch.excerpt !== undefined) body.excerpt = patch.excerpt;
  if (patch.theme !== undefined) body.theme = patch.theme;
  if (patch.heroImageUrl !== undefined) body.heroImageUrl = patch.heroImageUrl;
  if (patch.authorName !== undefined) body.authorName = patch.authorName;
  if (patch.authorAvatar !== undefined) body.authorAvatar = patch.authorAvatar;
  if (patch.blocks !== undefined) body.bodyBlocks = patch.blocks;
  if (patch.readTimeMinutes !== undefined) body.readTimeMinutes = patch.readTimeMinutes;
  if (patch.status !== undefined) body.status = patch.status;
  await fetchJson<{ ok: true; id: string }>(
    `/galleria/editorials/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    { signal },
  );
}

/** DELETE /galleria/editorials/:id — withdraw the piece. */
export async function deleteGalleriaEditorial(id: string, signal?: AbortSignal): Promise<void> {
  await fetchJson<{ ok: true; id: string }>(
    `/galleria/editorials/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    { signal },
  );
}
