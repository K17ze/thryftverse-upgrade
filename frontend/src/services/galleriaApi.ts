/**
 * Galleria API — editorial discovery & curated collection layer
 *
 * This service provides the data contract for the Thryftverse Galleria — a
 * premium editorial discovery surface for Co-Own assets and curated
 * collections.
 *
 * The service calls the real backend (`/galleria/collections`). Mock fallbacks
 * are gated by `ENABLE_RUNTIME_MOCKS` (fixture-design mode only). In
 * integration-truth and production modes, API failures surface as honest
 * empty results so the UI can show truthful error/retry states instead of
 * fabricated content.
 */

import { fetchJson, ApiRequestError } from '../lib/apiClient';
import { ENABLE_RUNTIME_MOCKS } from '../constants/runtimeFlags';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A curated collection of Co-Own assets, authored by a curator. */
export interface GalleriaCollection {
  id: string;
  title: string;
  subtitle: string;
  /** Curator display name. */
  curator: string;
  /** Curator avatar URL. */
  curatorAvatar: string;
  coverImage: string;
  /** Theme / mood descriptor (e.g. "Archive", "Modernist", "Heritage"). */
  theme: string;
  /** ISO timestamp of publication. */
  publishedAt: string;
  /** Item IDs belonging to this collection. */
  itemIds: string[];
  /** Honest flag — true while this collection comes from mock data. */
  isDemo: boolean;
}

/** An editorial piece — long-form content about a collection, asset, or theme. */
export interface GalleriaEditorial {
  id: string;
  title: string;
  excerpt: string;
  heroImage: string;
  author: string;
  authorAvatar: string;
  /** ISO timestamp of publication. */
  publishedAt: string;
  /** Human-readable read time (e.g. "5 min read"). */
  readTime: string;
  /** Body content — array of paragraph strings for rendering. */
  content: string[];
  /** Honest flag — true while this editorial comes from mock data. */
  isDemo: boolean;
}

/**
 * A structured body block — identical to the backend's `editorialBlockSchema`
 * (backend/api/src/routes/galleria.ts) and the web desk's block model. The
 * desk composes paragraphs, subheads, checklists and credited pull quotes;
 * the backend derives the flat `bodyContent` column from these.
 */
export type GalleriaEditorialBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h2'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'quote'; text: string; credit?: string };

/**
 * A desk post — the member's own editorial as `GET /galleria/editorials/mine`
 * serves it. Drafts are included (they never appear on the public routes),
 * and `updatedAt` is the edited-at timestamp the desk list sorts by.
 */
export interface GalleriaDeskPost {
  id: string;
  title: string;
  excerpt: string;
  /** Desk section — the wire's `theme`, rendered as the story kicker. */
  theme: string;
  heroImageUrl: string;
  blocks: GalleriaEditorialBlock[];
  status: 'draft' | 'published';
  publishedAt: string;
  updatedAt: string;
}

/**
 * What the desk composer submits, in the wire's own vocabulary. The backend
 * re-derives read time, the flat body column and (when omitted) the excerpt
 * from `blocks`, so a client only has to get the story itself right.
 */
export interface GalleriaEditorialDraftInput {
  title: string;
  excerpt: string;
  theme: string;
  heroImageUrl: string;
  authorName: string;
  authorAvatar: string;
  blocks: GalleriaEditorialBlock[];
  readTimeMinutes: number;
  status: 'draft' | 'published';
}

/** A featured Co-Own asset surfaced in the Galleria discovery grid. */
export interface GalleriaFeaturedAsset {
  id: string;
  title: string;
  /** Current valuation in GBP. */
  valuation: number;
  image: string;
  /** Collection name this asset belongs to. */
  collection: string;
  /** Short editorial story / provenance note. */
  story: string;
  /** Aspect ratio (height / width) for masonry layout. */
  aspectRatio: number;
  /** Honest flag — true while this asset comes from mock data. */
  isDemo: boolean;
  /** Canonical reference kind for navigation. Always 'co_own' for Galleria assets. */
  referenceKind: 'co_own';
}

/** One page of a collection's media stream, plus the server's own count of
 *  the whole collection. `total` is what the collection's item count prints;
 *  `items` is only what this response carries. `nextOffset` is null when the
 *  server says there is nothing further — the client never infers an end from
 *  a short page. */
export interface GalleriaCollectionPage {
  limit: number;
  offset: number;
  total: number;
  nextOffset: number | null;
}

/** Full collection detail — collection metadata + one page of item summaries. */
export interface GalleriaCollectionDetail {
  collection: GalleriaCollection;
  items: GalleriaFeaturedAsset[];
  page: GalleriaCollectionPage;
}

// ---------------------------------------------------------------------------
// Demo flag — true only when the last fetch returned mock data (fixture-design
// mode only). In integration-truth / production, this stays false and the UI
// shows honest empty/error states.
// ---------------------------------------------------------------------------

export let GALLERIA_DEMO_MODE = false;

// ---------------------------------------------------------------------------
// Mock data (fallback only — used when the API is unreachable)
// ---------------------------------------------------------------------------

const NOW = Date.now();
const isoDaysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

const MOCK_COLLECTIONS: GalleriaCollection[] = [
  {
    id: 'g-col-1',
    title: 'The Archive Vault',
    subtitle: 'Heritage pieces with documented provenance',
    curator: 'Eleanor Vance',
    curatorAvatar: 'https://ui-avatars.com/api/?name=EV&background=1C5631&color=fff&size=128',
    coverImage: 'https://images.unsplash.com/photo-1591348278863-a8fb3887e2aa?w=800',
    theme: 'Heritage',
    publishedAt: isoDaysAgo(2),
    itemIds: ['g-asset-1', 'g-asset-2', 'g-asset-3', 'g-asset-4'],
    isDemo: true,
  },
  {
    id: 'g-col-2',
    title: 'Modernist Objects',
    subtitle: 'Clean lines, functional beauty, 20th-century design',
    curator: 'Marcus Chen',
    curatorAvatar: 'https://ui-avatars.com/api/?name=MC&background=06489A&color=fff&size=128',
    coverImage: 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=800',
    theme: 'Modernist',
    publishedAt: isoDaysAgo(5),
    itemIds: ['g-asset-5', 'g-asset-6', 'g-asset-7'],
    isDemo: true,
  },
  {
    id: 'g-col-3',
    title: 'Quiet Luxury',
    subtitle: 'Understated pieces for the considered collector',
    curator: 'Sofia Lindqvist',
    curatorAvatar: 'https://ui-avatars.com/api/?name=SL&background=7B0E1E&color=fff&size=128',
    coverImage: 'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?w=800',
    theme: 'Quiet Luxury',
    publishedAt: isoDaysAgo(8),
    itemIds: ['g-asset-8', 'g-asset-2', 'g-asset-5'],
    isDemo: true,
  },
  {
    id: 'g-col-4',
    title: 'The Watch Department',
    subtitle: 'Horological significance across five decades',
    curator: 'James Okonkwo',
    curatorAvatar: 'https://ui-avatars.com/api/?name=JO&background=C9A46A&color=fff&size=128',
    coverImage: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800',
    theme: 'Horology',
    publishedAt: isoDaysAgo(12),
    itemIds: ['g-asset-3', 'g-asset-7', 'g-asset-1'],
    isDemo: true,
  },
  {
    id: 'g-col-5',
    title: 'Sculptural Form',
    subtitle: 'Where craft meets three-dimensional art',
    curator: 'Yuki Tanaka',
    curatorAvatar: 'https://ui-avatars.com/api/?name=YT&background=8A6A3F&color=fff&size=128',
    coverImage: 'https://images.unsplash.com/photo-1567096535036-5497076b854f?w=800',
    theme: 'Sculpture',
    publishedAt: isoDaysAgo(16),
    itemIds: ['g-asset-6', 'g-asset-4', 'g-asset-8'],
    isDemo: true,
  },
  {
    id: 'g-col-6',
    title: 'The Leather Atelier',
    subtitle: 'Patina, craft, and the marks of time',
    curator: 'Eleanor Vance',
    curatorAvatar: 'https://ui-avatars.com/api/?name=EV&background=1C5631&color=fff&size=128',
    coverImage: 'https://images.unsplash.com/photo-1547949003-9792a18a2601?w=800',
    theme: 'Craft',
    publishedAt: isoDaysAgo(20),
    itemIds: ['g-asset-2', 'g-asset-1', 'g-asset-6'],
    isDemo: true,
  },
];

const MOCK_EDITORIALS: GalleriaEditorial[] = [
  {
    id: 'g-ed-1',
    title: 'Why Provenance Is the New Provenance',
    excerpt: 'In an age of infinite reproduction, the story behind an object has become its most valuable attribute. We trace how documented ownership history is reshaping the collectibles market.',
    heroImage: 'https://images.unsplash.com/photo-1567427013949-0fb03cffa5f9?w=1200',
    author: 'Eleanor Vance',
    authorAvatar: 'https://ui-avatars.com/api/?name=EV&background=1C5631&color=fff&size=128',
    publishedAt: isoDaysAgo(1),
    readTime: '6 min read',
    content: [
      'In 2026, the collectibles market has undergone a quiet revolution. The objects themselves — watches, bags, sculptures — have not changed. What has changed is how we value the story they carry.',
      'Provenance, once the domain of auction houses and museum catalogues, has become the single most important factor in price discovery for heritage assets. A watch with a documented service history and original papers commands a premium that can exceed the intrinsic value of its materials by a factor of ten.',
      'Thryftverse Co-Own was built on this principle. When you co-own a fraction of a heritage piece, you are not buying a share of metal and leather. You are buying a share of its story — its documented chain of custody, its cultural significance, its place in a lineage of craft.',
      'The Galleria is where these stories are told. Each collection is curated not by an algorithm, but by a person who has spent years studying a category. Each editorial piece is written by someone who has held the object, read its history, and understood its context.',
      'This is the difference between discovery and curation. Discovery shows you everything. Curation shows you what matters.',
    ],
    isDemo: true,
  },
  {
    id: 'g-ed-2',
    title: 'The Quiet Luxury Index',
    excerpt: 'Why the most valuable pieces in 2026 are the ones you would never recognise. A study in understatement, patina, and the economics of discretion.',
    heroImage: 'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?w=1200',
    author: 'Sofia Lindqvist',
    authorAvatar: 'https://ui-avatars.com/api/?name=SL&background=7B0E1E&color=fff&size=128',
    publishedAt: isoDaysAgo(4),
    readTime: '8 min read',
    content: [
      'The loudest objects are rarely the most valuable. This has always been true in art, and in 2026 it is increasingly true in collectibles.',
      'Quiet luxury is not a trend. It is a structural shift in how value is assigned. The pieces that appreciate are the ones that signal nothing to the uninitiated — a plain leather wallet with a fifty-year patina, a steel watch with no logo on the dial, a ceramic vessel that looks like it could have come from any studio.',
      'The market for these objects is driven by collectors who have moved past the signalling phase. They are not buying to be seen. They are buying to hold something that represents a standard of craft that no longer exists at scale.',
      'Co-Own makes this accessible. You do not need to buy the entire piece to participate in its appreciation. You need to recognise it — and recognition is what curation provides.',
    ],
    isDemo: true,
  },
  {
    id: 'g-ed-3',
    title: 'Horology Beyond the Hype',
    excerpt: 'The watches that matter in 2026 are not the ones on Instagram. A field guide to horological significance for the Co-Own era.',
    heroImage: 'https://images.unsplash.com/photo-1509048191080-d2984bad6ae5?w=1200',
    author: 'James Okonkwo',
    authorAvatar: 'https://ui-avatars.com/api/?name=JO&background=C9A46A&color=fff&size=128',
    publishedAt: isoDaysAgo(9),
    readTime: '5 min read',
    content: [
      'The watch market has been distorted by hype for the better part of a decade. Steel sports models from three manufacturers have absorbed the majority of speculative capital, leaving genuinely significant watches from other makers undervalued.',
      'The Galleria Watch Department exists to correct this. Our curators look past the hype cycle to identify pieces with genuine horological significance — movements that advanced the craft, designs that defined an era, and provenance that tells a story.',
      'Co-Own fractional ownership allows collectors to build a portfolio of horological significance without concentrating capital in a single hype-driven asset. A diversified watch portfolio, curated by experts, is now accessible at a fraction of the traditional entry cost.',
    ],
    isDemo: true,
  },
  {
    id: 'g-ed-4',
    title: 'The Sculptor\'s Hand',
    excerpt: 'Three-dimensional craft is having its moment. We explore why sculptural objects are the fastest-appreciating category in the Galleria.',
    heroImage: 'https://images.unsplash.com/photo-1564399579883-456a5c9e6f9d?w=1200',
    author: 'Yuki Tanaka',
    authorAvatar: 'https://ui-avatars.com/api/?name=YT&background=8A6A3F&color=fff&size=128',
    publishedAt: isoDaysAgo(14),
    readTime: '7 min read',
    content: [
      'For decades, sculpture was the overlooked category in collectibles. Two-dimensional art dominated the market, and three-dimensional craft was relegated to design fairs and museum shops.',
      'That is changing. A new generation of collectors, raised in a visual culture that values objects as much as images, is driving demand for sculptural work. Ceramics, bronzes, and carved objects are appreciating faster than any other category in the Galleria.',
      'The reason is tactile. Sculpture is the only collectible category that demands physical interaction to be fully appreciated. You must hold it, turn it, feel its weight. This creates a deeper connection than a painting on a wall ever can.',
      'Co-Own makes sculptural collecting accessible. Build a portfolio of significant three-dimensional works without the storage and display challenges that have historically gated this category.',
    ],
    isDemo: true,
  },
];

const MOCK_FEATURED_ASSETS: GalleriaFeaturedAsset[] = [
  {
    id: 'g-asset-1',
    title: '1968 Patek Philippe Calatrava',
    valuation: 48500,
    image: 'https://images.unsplash.com/photo-1587836374822-6eec36e1b636?w=800',
    collection: 'The Watch Department',
    story: 'Reference 2526, one of the first automatic watches produced in series. Original enamel dial, documented service history since 1971.',
    aspectRatio: 1.25,
    isDemo: true,
    referenceKind: 'co_own',
  },
  {
    id: 'g-asset-2',
    title: 'Hermès Birkin 30 Fauve',
    valuation: 32200,
    image: 'https://images.unsplash.com/photo-1591561954557-26941169b49e?w=800',
    collection: 'The Leather Atelier',
    story: 'Togo leather, palladium hardware. Single owner since 2015, full set with original box and dust bag. Exceptional patina.',
    aspectRatio: 1.08,
    isDemo: true,
    referenceKind: 'co_own',
  },
  {
    id: 'g-asset-3',
    title: 'Rolex Explorer 1016',
    valuation: 18900,
    image: 'https://images.unsplash.com/photo-1524592094714-0f0654e20314?w=800',
    collection: 'The Watch Department',
    story: 'Gilt dial, 1967 production. Unpolished case with sharp bevels. One of the finest examples of the matte-dial era.',
    aspectRatio: 1.32,
    isDemo: true,
    referenceKind: 'co_own',
  },
  {
    id: 'g-asset-4',
    title: 'Georg Jensen Acorn Tea Set',
    valuation: 12400,
    image: 'https://images.unsplash.com/photo-1578500494198-246f628d5622?w=800',
    collection: 'The Archive Vault',
    story: 'Sterling silver, designed by Johan Rohde in 1915. This set produced in 1952. Original case, no monograms. Museum-quality provenance.',
    aspectRatio: 0.85,
    isDemo: true,
    referenceKind: 'co_own',
  },
  {
    id: 'g-asset-5',
    title: 'Eames Lounge Chair, Rosewood',
    valuation: 28700,
    image: 'https://images.unsplash.com/photo-1592078615290-033ee584e267?w=800',
    collection: 'Modernist Objects',
    story: 'Original 1956 production with Brazilian rosewood shell. Documented by the Eames Foundation. Pre-1990 production, before the rosewood embargo.',
    aspectRatio: 1.18,
    isDemo: true,
    referenceKind: 'co_own',
  },
  {
    id: 'g-asset-6',
    title: 'Lucie Rie Studio Bowl',
    valuation: 8600,
    image: 'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?w=800',
    collection: 'Sculptural Form',
    story: 'Wheel-thrown stoneware with manganese glaze, c. 1978. Studio stamp present. From the collection of a London gallerist.',
    aspectRatio: 1.0,
    isDemo: true,
    referenceKind: 'co_own',
  },
  {
    id: 'g-asset-7',
    title: 'Cartier Tank Cintrée',
    valuation: 64300,
    image: 'https://images.unsplash.com/photo-1611591437281-460bfbe1220a?w=800',
    collection: 'The Watch Department',
    story: '1928 production, gold case. One of fewer than 100 known surviving examples. Ex-private European collection, sold with original Cartier archive extract.',
    aspectRatio: 1.4,
    isDemo: true,
    referenceKind: 'co_own',
  },
  {
    id: 'g-asset-8',
    title: 'Bottega Veneta Intrecciato Briefcase',
    valuation: 6200,
    image: 'https://images.unsplash.com/photo-1622560490174-8f949e6e2f1b?w=800',
    collection: 'Quiet Luxury',
    story: 'Calfskin, hand-woven Intrecciato. No visible logo. 2019 production, excellent condition. The definition of understated craft.',
    aspectRatio: 0.92,
    isDemo: true,
    referenceKind: 'co_own',
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface ApiCollectionResponse {
  items: Array<{
    id: string;
    title: string;
    subtitle: string;
    curator: string;
    curatorAvatar: string;
    coverImage: string;
    theme: string;
    publishedAt: string;
    itemIds: string[];
  }>;
}

interface ApiCollectionDetailResponse {
  collection: ApiCollectionResponse['items'][number];
  items: Array<{
    id: string;
    title: string;
    valuation: number;
    image: string;
    story: string;
    aspectRatio: number;
    listingId?: string;
  }>;
  /** Absent on a deployment that does not page this route. */
  page?: {
    limit?: unknown;
    offset?: unknown;
    total?: unknown;
    nextOffset?: unknown;
  };
}

const COLLECTION_ITEM_PAGE_SIZE = 24;

/**
 * Read the paging the server chose to declare. A response without `page` is an
 * unpaged contract — the whole membership arrived — so it is read as one
 * complete page with no continuation, not as a truncated one. Nothing here is
 * inferred from a short list.
 */
function readCollectionPage(
  raw: ApiCollectionDetailResponse['page'],
  arrived: number,
  requestedOffset: number,
): GalleriaCollectionPage {
  const limit = Number(raw?.limit);
  const offset = Number(raw?.offset);
  const total = Number(raw?.total);
  const paged =
    Number.isFinite(limit) && limit > 0 &&
    Number.isFinite(offset) && offset >= 0 &&
    Number.isFinite(total) && total >= 0;

  if (!paged) {
    return {
      limit: Math.max(arrived, 1),
      offset: requestedOffset,
      total: requestedOffset + arrived,
      nextOffset: null,
    };
  }

  const next = Number(raw?.nextOffset);
  return {
    limit,
    offset,
    total,
    nextOffset: Number.isFinite(next) && next > offset ? next : null,
  };
}

function mapApiCollection(raw: ApiCollectionResponse['items'][number]): GalleriaCollection {
  return {
    id: raw.id,
    title: raw.title,
    subtitle: raw.subtitle,
    curator: raw.curator,
    curatorAvatar: raw.curatorAvatar,
    coverImage: raw.coverImage,
    theme: raw.theme,
    publishedAt: raw.publishedAt,
    itemIds: raw.itemIds,
    isDemo: false,
  };
}

function mapApiAsset(raw: ApiCollectionDetailResponse['items'][number]): GalleriaFeaturedAsset {
  return {
    id: raw.id,
    title: raw.title,
    valuation: raw.valuation,
    image: raw.image,
    collection: '',
    story: raw.story,
    aspectRatio: raw.aspectRatio,
    isDemo: false,
    referenceKind: 'co_own',
  };
}

/** The wire shape of one editorial row — shared by the list, single-fetch
 *  and `/editorials/mine` responses (all map through the same backend
 *  `mapEditorial`). `status`/`updatedAt` are only meaningful on the desk's
 *  own list; the public reader ignores them. */
interface ApiEditorialItem {
  id: string;
  title: string;
  excerpt: string;
  heroImageUrl: string;
  authorName: string;
  authorAvatar: string;
  /** The backend stamps `created_at` for drafts — never null on the wire. */
  publishedAt: string;
  readTimeMinutes: number;
  bodyContent: string[];
  /** The structured body, when the row has one. */
  bodyBlocks?: GalleriaEditorialBlock[] | null;
  theme: string;
  status?: string;
  updatedAt?: string;
}

interface ApiEditorialSingleResponse {
  editorial: ApiEditorialItem;
}

interface ApiEditorialResponse {
  items: ApiEditorialItem[];
}

function mapApiEditorial(raw: ApiEditorialResponse['items'][number]): GalleriaEditorial {
  // Read time is a display string here, so a missing/zero minutes value must
  // degrade to no byline segment — "0 min read" / "null min read" is a lie
  // about the article, not a shorter version of the truth.
  const minutes = Number(raw.readTimeMinutes);
  return {
    id: raw.id,
    title: raw.title,
    excerpt: raw.excerpt,
    heroImage: raw.heroImageUrl,
    author: raw.authorName,
    authorAvatar: raw.authorAvatar,
    publishedAt: raw.publishedAt,
    readTime: Number.isFinite(minutes) && minutes > 0 ? `${minutes} min read` : '',
    content: raw.bodyContent,
    isDemo: false,
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Fetch curated collections for the Galleria discovery surface.
 * Returns collections sorted by most recently published.
 * In fixture-design mode, falls back to mock data when the API is unreachable.
 * In integration-truth / production, re-throws the error so the UI can show
 * an honest error/retry state instead of fabricated content.
 */
export async function fetchGalleriaCollections(): Promise<GalleriaCollection[]> {
  try {
    const data = await fetchJson<ApiCollectionResponse>('/galleria/collections?limit=24');
    GALLERIA_DEMO_MODE = false;
    return data.items.map(mapApiCollection);
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      GALLERIA_DEMO_MODE = true;
      return [...MOCK_COLLECTIONS].sort(
        (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
      );
    }
    GALLERIA_DEMO_MODE = false;
    throw err;
  }
}

/**
 * Fetch editorial pieces for the Galleria.
 * Returns editorials sorted by most recently published.
 * In fixture-design mode, falls back to mock data when the API is unreachable.
 * In integration-truth / production, re-throws the error so the UI can show
 * an honest error/retry state.
 */
export async function fetchGalleriaEditorials(): Promise<GalleriaEditorial[]> {
  try {
    const data = await fetchJson<ApiEditorialResponse>('/galleria/editorials?limit=24');
    GALLERIA_DEMO_MODE = false;
    return data.items.map(mapApiEditorial);
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      GALLERIA_DEMO_MODE = true;
      return [...MOCK_EDITORIALS].sort(
        (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
      );
    }
    GALLERIA_DEMO_MODE = false;
    throw err;
  }
}

/**
 * Fetch one published editorial by id — the resolution path for deep links
 * (`galleria/editorials/:editorialId`). Returns null when the piece does not
 * exist or is no longer published (404), so callers can render an honest
 * "no longer available" state; rethrows real request failures so callers can
 * render error/retry. No mock fallback: a deep link to a missing piece must
 * never fabricate a substitute article.
 */
export async function fetchGalleriaEditorial(id: string): Promise<GalleriaEditorial | null> {
  try {
    const data = await fetchJson<ApiEditorialSingleResponse>(
      `/galleria/editorials/${encodeURIComponent(id)}`,
    );
    GALLERIA_DEMO_MODE = false;
    return mapApiEditorial(data.editorial);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 404) {
      GALLERIA_DEMO_MODE = false;
      return null;
    }
    throw err;
  }
}

/**
 * Fetch featured Co-Own assets for the Galleria discovery grid.
 * In fixture-design mode, falls back to mock data when the API is unreachable.
 * In integration-truth / production, re-throws the error so the UI can show
 * an honest error/retry state.
 */
export async function fetchFeaturedAssets(): Promise<GalleriaFeaturedAsset[]> {
  try {
    const data = await fetchJson<ApiCollectionResponse>('/galleria/collections?limit=6');
    // Derive featured assets from the most recent collections' first items.
    const detailPromises = data.items.slice(0, 4).map((c) =>
      fetchJson<ApiCollectionDetailResponse>(`/galleria/collections/${c.id}`).catch(() => null)
    );
    const details = await Promise.all(detailPromises);
    const assets: GalleriaFeaturedAsset[] = [];
    for (const detail of details) {
      if (!detail) continue;
      for (const item of detail.items.slice(0, 2)) {
        assets.push({ ...mapApiAsset(item), collection: detail.collection.title });
      }
    }
    if (assets.length > 0) {
      GALLERIA_DEMO_MODE = false;
      return assets;
    }
    // API succeeded but returned no usable assets.
    if (ENABLE_RUNTIME_MOCKS) {
      GALLERIA_DEMO_MODE = true;
      return [...MOCK_FEATURED_ASSETS];
    }
    GALLERIA_DEMO_MODE = false;
    return [];
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      GALLERIA_DEMO_MODE = true;
      return [...MOCK_FEATURED_ASSETS];
    }
    GALLERIA_DEMO_MODE = false;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// The desk — member editorial authoring (web parity: /galleria/desk)
// ---------------------------------------------------------------------------
// These four calls are the whole write path for the department, and they
// speak the backend's rules directly: any signed-in member may hold a
// draft, publishing is the editorial desk's call (403 when a member tries),
// and only the author or the desk may edit or withdraw a piece. Write calls
// have no mock fallback — a fabricated save would be the one lie this
// service must never tell.

/**
 * The narrow flat→structured reading, identical to the backend's
 * `blocksFromFlatBody` (backend/api/src/lib/galleriaEditorial.ts): a row
 * with no stored blocks is read under one documented rule — `## ` is a
 * subhead, consecutive `- ` lines are a list, `> ` is a quote. Nothing else
 * is guessed. Used so an old flat row reopens in the composer as the blocks
 * it always meant to be rather than losing its structure to a rewrite.
 */
function blocksFromFlatBody(content: readonly string[]): GalleriaEditorialBlock[] {
  const out: GalleriaEditorialBlock[] = [];
  let list: string[] | null = null;
  const flushList = () => {
    if (list?.length) out.push({ kind: 'list', items: list });
    list = null;
  };
  for (const raw of content) {
    const line = (raw ?? '').trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      flushList();
      out.push({ kind: 'h2', text: line.slice(3).trim() });
      continue;
    }
    if (line.startsWith('- ')) {
      (list ??= []).push(line.slice(2).trim());
      continue;
    }
    flushList();
    if (line.startsWith('> ')) {
      out.push({ kind: 'quote', text: line.slice(2).trim() });
      continue;
    }
    out.push({ kind: 'p', text: line });
  }
  flushList();
  return out;
}

/** Wire JSON is not a promise: blocks written by another client arrive as
 *  whatever they arrive as. Anything that is not a paragraph-shaped object
 *  falls back to the flat body under the documented line rules. */
function wireBlocks(raw: ApiEditorialItem): GalleriaEditorialBlock[] {
  if (Array.isArray(raw.bodyBlocks) && raw.bodyBlocks.length > 0) {
    const blocks: GalleriaEditorialBlock[] = [];
    for (const block of raw.bodyBlocks) {
      if (!block || typeof block !== 'object') continue;
      if (block.kind === 'p' || block.kind === 'h2') {
        const text = typeof block.text === 'string' ? block.text.trim() : '';
        if (text) blocks.push({ kind: block.kind, text });
      } else if (block.kind === 'list' && Array.isArray(block.items)) {
        const items = block.items
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean);
        if (items.length > 0) blocks.push({ kind: 'list', items });
      } else if (block.kind === 'quote') {
        const text = typeof block.text === 'string' ? block.text.trim() : '';
        if (text) blocks.push({ kind: 'quote', text, credit: block.credit ?? '' });
      }
    }
    if (blocks.length > 0) return blocks;
  }
  return blocksFromFlatBody(raw.bodyContent ?? []);
}

function mapApiDeskPost(raw: ApiEditorialItem): GalleriaDeskPost {
  return {
    id: raw.id,
    title: raw.title,
    excerpt: raw.excerpt,
    theme: raw.theme ?? '',
    heroImageUrl: raw.heroImageUrl ?? '',
    blocks: wireBlocks(raw),
    status: raw.status === 'published' ? 'published' : 'draft',
    publishedAt: raw.publishedAt ?? '',
    updatedAt: raw.updatedAt ?? raw.publishedAt ?? '',
  };
}

/**
 * GET /galleria/editorials/mine — the caller's own pieces, draft or
 * published, newest edit first. Requires auth (401 for guests — callers
 * render the sign-in gate). In fixture-design mode an unreachable API
 * resolves to an honest empty desk rather than fabricated member writing.
 */
export async function fetchMyEditorials(): Promise<GalleriaDeskPost[]> {
  try {
    const data = await fetchJson<ApiEditorialResponse>('/galleria/editorials/mine');
    GALLERIA_DEMO_MODE = false;
    return (data.items ?? []).map(mapApiDeskPost);
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      GALLERIA_DEMO_MODE = true;
      return [];
    }
    throw err;
  }
}

function draftPayload(draft: GalleriaEditorialDraftInput) {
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

/**
 * POST /galleria/editorials — returns the new row's id. A member can create
 * a draft; `status: 'published'` from a non-desk account comes back as the
 * backend's honest 403, which callers surface rather than smooth over.
 */
export async function createEditorial(draft: GalleriaEditorialDraftInput): Promise<string> {
  const payload = await fetchJson<{ ok: true; id: string }>('/galleria/editorials', {
    method: 'POST',
    body: JSON.stringify(draftPayload(draft)),
  });
  return payload.id;
}

/**
 * PATCH /galleria/editorials/:id — a partial edit by the author or the desk.
 * Only the fields the caller actually changed are sent; an empty patch is a
 * client bug the backend rightly rejects.
 */
export async function updateEditorial(
  id: string,
  patch: Partial<GalleriaEditorialDraftInput>,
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
    { method: 'PATCH', body: JSON.stringify(body) },
  );
}

/** DELETE /galleria/editorials/:id — withdraw the piece. */
export async function deleteEditorial(id: string): Promise<void> {
  await fetchJson<{ ok: true; id: string }>(
    `/galleria/editorials/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

/**
 * Fetch a single collection with its resolved items.
 * Returns null if the collection ID is not found.
 * In fixture-design mode, falls back to mock data when the API is unreachable.
 * In integration-truth / production, re-throws the error so the UI can show
 * an honest error/retry state.
 */
export async function fetchCollectionDetail(
  id: string,
  offset = 0,
): Promise<GalleriaCollectionDetail | null> {
  try {
    const data = await fetchJson<ApiCollectionDetailResponse>(
      `/galleria/collections/${encodeURIComponent(id)}?limit=${COLLECTION_ITEM_PAGE_SIZE}&offset=${offset}`,
    );
    GALLERIA_DEMO_MODE = false;
    const items = data.items.map(mapApiAsset);
    return {
      collection: mapApiCollection(data.collection),
      items,
      page: readCollectionPage(data.page, items.length, offset),
    };
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      GALLERIA_DEMO_MODE = true;
      const collection = MOCK_COLLECTIONS.find((c) => c.id === id) ?? null;
      if (!collection) return null;
      // The fixture set is finite and already complete, so it is one page with
      // no continuation — not a collection the reader can page through.
      const items = MOCK_FEATURED_ASSETS.filter((a) => collection.itemIds.includes(a.id));
      return {
        collection,
        items,
        page: { limit: items.length, offset: 0, total: items.length, nextOffset: null },
      };
    }
    GALLERIA_DEMO_MODE = false;
    throw err;
  }
}
