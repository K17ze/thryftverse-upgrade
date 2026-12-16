import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

type ConversationalSearchRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  readDb: Pool;
};

// `limit` bounded the adapter page this route used to compute. The route is
// parse-only now (see the POST handler), so the field is gone from the schema
// — zod strips unknown keys, so an older client still sending `limit` is
// unaffected.
const conversationalSearchSchema = z.object({
  query: z.string().trim().min(1).max(300),
});

const BRAND_KEYWORDS: string[] = [
  'nike', 'adidas', 'levi', "levi's", 'levis', 'carhartt', 'patagonia',
  'zara', 'hm', 'h&m', 'gucci', 'prada', 'burberry', 'ralph lauren',
  'new balance', 'converse', 'vans', 'supreme', 'stone island', 'the north face',
];

const CATEGORY_KEYWORDS: string[] = [
  'denim', 'jeans', 'sneakers', 'shoes', 'boots', 'jacket', 'coat',
  'dress', 'skirt', 'knitwear', 'jumper', 'sweater', 'shirt', 't-shirt',
  'tshirt', 'bag', 'handbag', 'watch', 'furniture', 'chair', 'table',
  'lamp', 'art', 'print', 'jewellery', 'jewelry', 'ring', 'necklace',
];

const COLOR_KEYWORDS: string[] = [
  'black', 'white', 'navy', 'blue', 'red', 'green', 'brown', 'beige',
  'grey', 'gray', 'cream', 'olive', 'burgundy', 'pink', 'yellow', 'orange',
];

const STYLE_KEYWORDS: string[] = [
  'vintage', 'retro', 'minimalist', 'minimal', 'streetwear', 'y2k',
  'mid-century', 'modernist', 'scandinavian', 'bohemian', 'boho',
  'classic', 'contemporary', 'heritage', 'workwear',
];

const SUSTAINABLE_KEYWORDS: string[] = [
  'sustainable', 'eco', 'ethical', 'recycled', 'organic', 'secondhand',
  'pre-loved', 'green',
];

const CONDITION_MAP: { keywords: string[]; condition: string }[] = [
  { keywords: ['new with tags', 'nwt', 'brand new'], condition: 'New with tags' },
  { keywords: ['very good', 'excellent', 'like new'], condition: 'Very good' },
  { keywords: ['good condition', 'used', 'worn'], condition: 'Good' },
  { keywords: ['vintage', 'worn in', 'loved'], condition: 'Very good' },
  { keywords: ['satisfactory', 'fair condition', 'well worn'], condition: 'Satisfactory' },
];

interface ParsedFilters {
  brands?: string[];
  categories?: string[];
  sizes?: string[];
  conditions?: string[];
  priceRange?: { min?: number; max?: number };
  colors?: string[];
  styles?: string[];
  sustainableOnly?: boolean;
}

function extractFilters(query: string): ParsedFilters {
  const text = query.toLowerCase().trim();

  const brands: string[] = [];
  const categories: string[] = [];
  const colors: string[] = [];
  const styles: string[] = [];
  const conditions: string[] = [];
  const sizes: string[] = [];

  const sortedBrands = [...BRAND_KEYWORDS].sort((a, b) => b.length - a.length);
  for (const brand of sortedBrands) {
    if (text.includes(brand)) {
      const display = brand.charAt(0).toUpperCase() + brand.slice(1);
      if (!brands.some((b) => b.toLowerCase() === brand)) {
        brands.push(display);
      }
    }
  }

  for (const category of CATEGORY_KEYWORDS) {
    if (text.includes(category)) {
      if (!categories.some((c) => c.toLowerCase() === category)) {
        categories.push(category.charAt(0).toUpperCase() + category.slice(1));
      }
    }
  }

  for (const color of COLOR_KEYWORDS) {
    if (text.includes(color)) {
      if (!colors.some((c) => c.toLowerCase() === color)) {
        colors.push(color.charAt(0).toUpperCase() + color.slice(1));
      }
    }
  }

  for (const style of STYLE_KEYWORDS) {
    if (text.includes(style)) {
      if (!styles.some((s) => s.toLowerCase() === style)) {
        styles.push(style.charAt(0).toUpperCase() + style.slice(1));
      }
    }
  }

  for (const { keywords, condition } of CONDITION_MAP) {
    for (const keyword of keywords) {
      if (text.includes(keyword)) {
        if (!conditions.includes(condition)) {
          conditions.push(condition);
        }
        break;
      }
    }
  }

  const sustainableOnly = SUSTAINABLE_KEYWORDS.some((keyword) => text.includes(keyword));

  const priceRange: { min?: number; max?: number } = {};
  const maxMatch = text.match(/(?:under|below|less than|max(?:imum)?)\s*[£$]?\s*(\d+)/);
  const minMatch = text.match(/(?:over|above|more than|min(?:imum)?)\s*[£$]?\s*(\d+)/);
  if (maxMatch) priceRange.max = Number(maxMatch[1]);
  if (minMatch) priceRange.min = Number(minMatch[1]);

  const sizeMatch = query.match(/(?:size|uk|us)\s*([0-9]{1,2}|xs|s|m|l|xl|xxl)\b/i);
  if (sizeMatch) {
    sizes.push(sizeMatch[1].toUpperCase());
  }
  const bareSize = query.match(/\bsize\s+([a-zA-Z]{1,3})\b/i);
  if (bareSize && !sizes.some((s) => s.toLowerCase() === bareSize[1].toLowerCase())) {
    sizes.push(bareSize[1].toUpperCase());
  }

  const filters: ParsedFilters = {};
  if (brands.length) filters.brands = brands;
  if (categories.length) filters.categories = categories;
  if (sizes.length) filters.sizes = sizes;
  if (conditions.length) filters.conditions = conditions;
  if (priceRange.min !== undefined || priceRange.max !== undefined) filters.priceRange = priceRange;
  if (colors.length) filters.colors = colors;
  if (styles.length) filters.styles = styles;
  if (sustainableOnly) filters.sustainableOnly = true;
  return filters;
}

/**
 * Curated starting prompts for the conversational-search empty state.
 * Served from the backend so the list can be tuned without an app release.
 * These are product copy — not personalised or inferred data.
 */
const SEARCH_SUGGESTIONS = [
  { id: 'sugg-1', label: 'Vintage denim under £50', query: 'Vintage denim under £50', category: 'vintage' },
  { id: 'sugg-2', label: 'Sustainable sneakers size 9', query: 'Sustainable sneakers size 9', category: 'sustainable' },
  { id: 'sugg-3', label: 'Designer bags for winter', query: 'Designer bags for winter', category: 'designer' },
  { id: 'sugg-4', label: 'Mid-century furniture', query: 'Mid-century furniture', category: 'furniture' },
  { id: 'sugg-5', label: 'Black leather jacket under £80', query: 'Black leather jacket under £80', category: 'value' },
  { id: 'sugg-6', label: 'Minimalist wool knitwear', query: 'Minimalist wool knitwear', category: 'designer' },
];

export function registerConversationalSearchRoutes({
  app,
  db: _db,
  readDb: _readDb,
}: ConversationalSearchRouteDependencies): void {
  app.get('/search/conversational/suggestions', async () => ({
    ok: true,
    items: SEARCH_SUGGESTIONS,
  }));

  app.post('/search/conversational', async (request: FastifyRequest, reply: FastifyReply) => {
    const parsed = conversationalSearchSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return {
        ok: false,
        error: 'Invalid conversational search request',
        details: parsed.error.flatten(),
      };
    }

    const { query } = parsed.data;
    const parsedFilters = extractFilters(query);

    // ── Parse-only contract ────────────────────────────────────────────────
    // This route PARSES; it does not retrieve. The product's contract is the
    // handoff: the client shows what was understood and refines the results
    // in Browse, which re-runs the live search with the parsed filters. No
    // client has ever consumed a result page from here (native reads only
    // `parsedFilters`; the web resolves its own listings through
    // `data.listings`), so the adapter page this route used to compute was
    // dead work on every conversational query — and its `total` was an
    // unlabeled page length, never a match count (the /search route's own
    // contract is explicit that a page length is not a total). Both fields
    // are gone rather than labelled, because with no items computed there is
    // nothing honest to label.
    //
    // Two consequences worth stating:
    //   • The live-status re-check the /search items leg performs (index ids
    //     re-verified against live listing rows, because the index can lag
    //     sold/paused/deleted state) dissolves with the compute — a
    //     parse-only response returns no index documents, so there is
    //     nothing stale to re-check.
    //   • No I/O remains: body validation (400) is the only rejection path,
    //     so the old 500 branch is removed rather than kept as dead code.
    //
    // Honest capability marker, unchanged: this is deterministic keyword
    // parsing, NOT an AI/ML model. `retrievalMeta.method` stays
    // 'keyword_parser'; the embedder/engine fields described a retrieval
    // engine this route no longer runs, so they are not claimed here.
    return {
      ok: true,
      query,
      method: 'heuristic keyword matching, not AI',
      retrievalMeta: { method: 'keyword_parser' as const },
      parsedFilters,
    };
  });
}
