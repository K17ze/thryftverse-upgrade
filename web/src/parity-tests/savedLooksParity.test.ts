/**
 * savedLooksParity.test.ts — the look-save read-back and the Following
 * union are the native contract (commits b833ca8d5's two items):
 *
 *   1. GET /looks?saved=true is a LANE on the filter-composition route:
 *      it REPLACES sort/status (a saved look from an unfollowed creator
 *      must not vanish under a follow filter; a saved draft is not
 *      content), composes with creatorId, orders by the SAVE timestamp,
 *      and runs the route family's fail-closed visibility gate. An
 *      anonymous caller has no saves and is answered with an empty page;
 *      the surface renders nothing for guests rather than a false empty.
 *   2. The Following tab is ONE feed over two sources — followed sellers'
 *      listings and followed creators' looks (GET /looks?sort=following)
 *      — interleaved by createdAt DESC, deduped on identity, with dual
 *      independent cursors and merged hasMore; a failed looks page is
 *      swallowed with its cursor held so a looks outage never blanks the
 *      listings feed.
 *
 * The native modules import React Native theme tokens and must never
 * enter the web bundle — native surfaces are pinned by source scan; the
 * web service runs behaviorally against a mocked transport.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));

vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
  ApiRequestError: class extends Error {
    constructor(
      message: string,
      public status?: number,
      public details?: unknown,
    ) {
      super(message);
    }
  },
}));

import { fetchLooksPage } from '@/lib/api/services/social';
import { mergeFeedByRecency } from '@/components/home/homeFeedEditorial';

const BACKEND_LOOKS = fileURLToPath(
  new URL('../../../backend/api/src/routes/looks.ts', import.meta.url),
);
const NATIVE_CLOSET_DATA = fileURLToPath(
  new URL('../../../frontend/src/hooks/closet/useClosetData.ts', import.meta.url),
);
const NATIVE_SECTION = fileURLToPath(
  new URL('../../../frontend/src/components/closet/ClosetSavedLooksSection.tsx', import.meta.url),
);
const WEB_RAIL = fileURLToPath(
  new URL('../components/saved/SavedLooksRail.tsx', import.meta.url),
);
const WEB_FOLLOWING = fileURLToPath(
  new URL('../lib/hooks/feed-queries.ts', import.meta.url),
);
const WEB_WORKFLOW = fileURLToPath(
  new URL('../components/home/useHomeFeedWorkflow.ts', import.meta.url),
);
const WEB_ENGAGEMENT = fileURLToPath(
  new URL('../components/look/useLookEngagement.ts', import.meta.url),
);

const backendLooks = readFileSync(BACKEND_LOOKS, 'utf-8');
const nativeClosetData = readFileSync(NATIVE_CLOSET_DATA, 'utf-8');
const nativeSection = readFileSync(NATIVE_SECTION, 'utf-8');
const webRail = readFileSync(WEB_RAIL, 'utf-8');
const webFollowing = readFileSync(WEB_FOLLOWING, 'utf-8');
const webWorkflow = readFileSync(WEB_WORKFLOW, 'utf-8');
const webEngagement = readFileSync(WEB_ENGAGEMENT, 'utf-8');

// ── The saved-lane read ───────────────────────────────────────────────────

const lookRow = (id: string) => ({
  id,
  creatorId: 'u1',
  coverImageUri: `/c/${id}.jpg`,
  title: `Look ${id}`,
  itemIds: [],
  savedByViewer: true,
});

describe('fetchLooksPage — the saved lane and the picker lanes', () => {
  beforeEach(() => transport.fetchJson.mockReset());

  it('sends saved=true on the saved lane', async () => {
    transport.fetchJson.mockResolvedValue({ ok: true, items: [lookRow('lk1')], nextCursor: null });
    const result = await fetchLooksPage({ saved: true, limit: 24 });
    const url = transport.fetchJson.mock.calls[0][0] as string;
    expect(url).toContain('/looks?');
    expect(url).toContain('saved=true');
    expect(url).toContain('limit=24');
    expect(result.items).toHaveLength(1);
    // The wire's save state maps through — the tile's filled bookmark.
    expect(result.items[0].savedByViewer).toBe(true);
  });

  it('threads the cursor and passes nextCursor through', async () => {
    transport.fetchJson.mockResolvedValue({
      ok: true,
      items: [lookRow('lk2')],
      nextCursor: '2026-01-02T00:00:00.000Z',
    });
    const result = await fetchLooksPage({ saved: true, cursor: '2026-01-03T00:00:00.000Z' });
    expect(transport.fetchJson.mock.calls[0][0]).toContain(
      'cursor=2026-01-03T00%3A00%3A00.000Z',
    );
    expect(result.nextCursor).toBe('2026-01-02T00:00:00.000Z');
  });

  it('the Yours-lane shape: creatorId + published + recent order', async () => {
    transport.fetchJson.mockResolvedValue({ ok: true, items: [], nextCursor: null });
    await fetchLooksPage({
      creatorId: 'u1',
      status: 'published',
      sort: 'recent',
      limit: 30,
    });
    const url = transport.fetchJson.mock.calls[0][0] as string;
    expect(url).toContain('creatorId=u1');
    expect(url).toContain('status=published');
    expect(url).toContain('sort=recent');
  });

  it('an absent nextCursor ends the walk (null, never guessed)', async () => {
    transport.fetchJson.mockResolvedValue({ ok: true, items: [lookRow('lk1')] });
    const result = await fetchLooksPage({});
    expect(result.nextCursor).toBeNull();
  });
});

// ── The native saved-lane contract ────────────────────────────────────────

describe('the saved lane — backend contract, source scan', () => {
  it('the lane replaces the discovery ordering and filters', () => {
    expect(backendLooks).toMatch(/const savedLane = Boolean\(params\.saved\) && Boolean\(viewerUserId\)/);
    // sort does not apply on the saved lane …
    expect(backendLooks).toMatch(/if \(!savedLane && params\.sort === 'following'\)/);
    // … and the lane always renders published looks (a saved draft is
    // not content) — the non-published branch is gated off it.
    expect(backendLooks).toMatch(/if \(!savedLane && params\.status && params\.status !== 'published'\)/);
    expect(backendLooks).toMatch(/conditions\.push\(`l\.status = 'published'`\)/);
  });

  it('composes with creatorId (the join pins the viewer at $1)', () => {
    expect(backendLooks).toMatch(/if \(params\.creatorId\) \{/);
    expect(backendLooks).toMatch(/Composes with the saved lane/);
  });

  it('orders and pages on the SAVE timestamp', () => {
    expect(backendLooks).toMatch(
      /ORDER BY \$\{savedLane \? 'saved\.created_at' : 'l\.created_at'\} DESC/,
    );
    expect(backendLooks).toMatch(/const cursorColumn = savedLane \? 'saved\.created_at' : 'l\.created_at'/);
  });

  it('runs the fail-closed visibility gate', () => {
    // A look downgraded after saving stops rendering though the save row
    // survives — the same SQL gate every other list runs.
    expect(backendLooks).toMatch(/if \(savedLane\) \{\s*\/\/ The join's \$1 already carries the viewer[\s\S]{0,200}lookVisibilityConditionSql\(1\)/);
  });

  it('an anonymous caller has no saves — answered with an empty page', () => {
    expect(backendLooks).toMatch(
      /if \(params\.saved && !viewerUserId\) \{[\s\S]{0,200}return \{ items: \[\], nextCursor: null \}/,
    );
  });
});

describe('the native surface — source scan', () => {
  it('one deliberate page at the native depth, guest-gated', () => {
    expect(nativeClosetData).toMatch(/SAVED_LOOKS_PAGE_SIZE = 24/);
    expect(nativeClosetData).toMatch(/fetchLooksFromApi\(\{ saved: true, limit: SAVED_LOOKS_PAGE_SIZE \}\)/);
    // Guests have no account-backed look saves — the lane stays empty
    // and its section does not render.
    expect(nativeClosetData).toMatch(/if \(!isAuthenticated\) \{/);
  });

  it('the rail is honest in every state', () => {
    expect(nativeSection).toMatch(/isLoading && looks\.length === 0/);
    expect(nativeSection).toMatch(/hasError && looks\.length === 0/);
    expect(nativeSection).toMatch(/looks\.length === 0/);
    // The products grid below is unaffected by a looks-read failure.
    expect(nativeSection).toMatch(/Never claim the saves are gone/);
  });
});

describe('the web saved rail — source scan (component module)', () => {
  it('renders nothing for guests rather than a false empty claim', () => {
    expect(webRail).toMatch(/if \(isGuest \|\| !user\) return null/);
  });

  it('reads the same saved lane at the native depth', () => {
    expect(webRail).toMatch(/SAVED_LOOKS_PAGE_SIZE = 24/);
    expect(webRail).toMatch(/fetchLooksPage\(\s*\{\s*saved: true, limit: SAVED_LOOKS_PAGE_SIZE/);
  });

  it('keeps the state ladder: skeleton, quiet retry, two-line absence', () => {
    expect(webRail).toMatch(/looksQuery\.isError && looks\.length === 0/);
    expect(webRail).toContain("Saved looks couldn");
    expect(webRail).toContain('No saved looks yet');
    expect(webRail).toContain('Looks you save from a creator will appear here.');
  });

  it('a confirmed unsave leaves the rail and drops the store mirror', () => {
    expect(webRail).toMatch(/setLookSaved\(lookId, false\)/);
    expect(webRail).toMatch(/savedLooks: s\.savedLooks\.filter\(\(x\) => x !== lookId\)/);
  });

  it('look engagement writes invalidate the rail', () => {
    expect(webEngagement).toContain("['saved-looks']");
  });
});

// ── The Following union ───────────────────────────────────────────────────

describe('mergeFeedByRecency — the union interleave', () => {
  it('recency decides, not lane', () => {
    const merged = mergeFeedByRecency(
      [
        { item: 'l-old', at: '2026-01-01T00:00:00Z' },
        { item: 'l-new', at: '2026-01-03T00:00:00Z' },
      ],
      [{ item: 'k-mid', at: '2026-01-02T00:00:00Z' }],
    );
    expect(merged).toEqual(['l-new', 'k-mid', 'l-old']);
  });

  it('missing timestamps sort last', () => {
    expect(
      mergeFeedByRecency(
        [{ item: 'l', at: null }],
        [{ item: 'k', at: '2026-01-01T00:00:00Z' }],
      ),
    ).toEqual(['k', 'l']);
  });

  it('ties keep source order — listings ahead of looks', () => {
    expect(
      mergeFeedByRecency(
        [{ item: 'l', at: '2026-01-01T00:00:00Z' }],
        [{ item: 'k', at: '2026-01-01T00:00:00Z' }],
      ),
    ).toEqual(['l', 'k']);
  });
});

describe('the web Following union — source scan', () => {
  it('the looks lane pages on its own cursor and swallows its failures', () => {
    expect(webFollowing).toMatch(/sort: 'following'/);
    // A failed looks page is swallowed — the lane's cursor is held and
    // the next page re-reads it.
    expect(webFollowing).toMatch(/\.catch\(\(\) => null\)/);
    expect(webFollowing).toMatch(/nextLooksCursor = looksPage\s*\?\s*looksPage\.nextCursor\s*:\s*\(pageParam\?\.looksCursor \?\? null\)/);
  });

  it('hasMore is true while EITHER lane has ground to cover', () => {
    expect(webFollowing).toMatch(
      /hasMore: Boolean\(listingsPage\.nextCursor\) \|\| !looksDone/,
    );
    // The lane that ended is not re-read with a null cursor (that would
    // reset it to its first page).
    expect(webFollowing).toMatch(/wantsLooksPage = !pageParam\?\.looksDone/);
  });

  it('the workflow merges the lanes by recency, deduped on identity', () => {
    expect(webWorkflow).toContain('mergeFeedByRecency');
    expect(webWorkflow).toMatch(/seenListings\.has\(listing\.id\)/);
    expect(webWorkflow).toMatch(/seenLooks\.has\(look\.id\)/);
  });

  it('look units carry the real media fields the tile renders', () => {
    expect(webWorkflow).toMatch(/coverImageUri: look\.coverImageUri/);
    expect(webWorkflow).toMatch(/creatorUsername: look\.creator\?\.username \?\? null/);
  });
});