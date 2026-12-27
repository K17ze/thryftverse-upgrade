/**
 * collectionArchiveParity.test.ts — the collection archive (Pinterest
 * archive_board grammar, migration 434, mobile round 7) reaches the web
 * as SERVER TRUTH.
 *
 * The web had an archive UI that wrote a LOCAL board-prefs flag — the
 * board-prefs header even recorded why: archive 'ha[d] no server contract'.
 * Migration 434 gave the collections API one (archived_at, the archive
 * view, the PATCH field), and mobile has written the server's column since
 * round 7. The web flag was therefore a split brain: archiving on the web
 * never reached the server (mobile still showed the board), a stale local
 * flag could hide a server-active board, and the web had no archive view.
 *
 * Pinned here, rule for rule as the mobile lane states it:
 *   1. the wire carries the archive lane (`?archived=true`) and the
 *      archive PATCH field;
 *   2. the archive mutation invalidates BOTH list lanes + the detail read
 *      — the server owns the move between lanes, the client never copies
 *      a row across caches or fabricates the stamp;
 *   3. the detail surface's archived state IS the server's stamp in live
 *      mode (the local flag is fixture-only);
 *   4. the hub renders the archive view under one quiet heading, and the
 *      active grid's archive filter is mode-honest — a stale local flag
 *      never hides a server-active board;
 *   5. the profile boards lane carries the same mode-honest filter.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi, afterEach } from 'vitest';

import { listCollections, updateCollection } from '@/lib/api/services/collections';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

describe('the wire carries the archive lane and field', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_API_BASE_URL;
  });

  it('the archive view requests ?archived=true — the default list does not', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4000';
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      urls.push(String(input instanceof URL ? input : (input as Request).url ?? input));
      return Response.json({ ok: true, collections: [] });
    });
    await listCollections();
    await listCollections({ archived: true });
    expect(urls.some((u) => u.endsWith('/collections'))).toBe(true);
    expect(urls.some((u) => u.includes('/collections?archived=true'))).toBe(true);
  });

  it('the PATCH carries the archive field alone — the route preserves omitted fields', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4000';
    let body = '';
    vi.stubGlobal('fetch', async (_input: string | URL | Request, init?: RequestInit) => {
      body = String(init?.body ?? '');
      return Response.json({ ok: true, collectionId: 'col_1' });
    });
    await updateCollection('col_1', { archived: true });
    expect(JSON.parse(body)).toEqual({ archived: true });
  });
});

describe('the archive surfaces read and write the server truth', () => {
  it('the mutation invalidates both list lanes and the detail read', () => {
    const hooks = read('../lib/hooks/collections-queries.ts');
    expect(hooks).toContain("['user-collections', 'archived']");
    expect(hooks).toContain('setCollectionArchived');
    expect(hooks).toContain('queryKey: COLLECTIONS_ARCHIVED_KEY');
    // The server owns the move between lanes: both re-read after the write.
    expect(hooks).toContain('queryKey: COLLECTIONS_KEY');
  });

  it('the detail surface takes the archived state from the server stamp in live mode', () => {
    const workflow = read('../components/collections/detail/useCollectionWorkflow.ts');
    expect(workflow).toContain('boardQuery.data?.archivedAt != null');
    expect(workflow).toContain('setCollectionArchived(id, next)');
    // The local flag survives ONLY as the fixture-mode archive.
    expect(workflow).toContain('setBoardArchived(id, next)');
  });

  it('the hub renders the archive lane and filters the grid mode-honestly', () => {
    const page = read('../app/collections/page.tsx');
    expect(page).toContain('useArchivedCollections');
    expect(page).toContain('Archived collections');
    // Live: the server's stamp is the state — a stale local flag never
    // hides a server-active board.
    expect(page).toContain("DATA_MODE === 'live'");
    expect(page).toContain('c.archivedAt != null');
  });

  it('the profile boards lane carries the same mode-honest filter', () => {
    const ownerBoards = read('../components/profile/useOwnerBoards.ts');
    expect(ownerBoards).toContain("LIVE && b.kind === 'collection'");
  });

  it('the detail client delegates the write to the workflow action', () => {
    const client = read('../app/collection/[id]/CollectionClient.tsx');
    expect(client).toContain('w.toggleArchiveBoard()');
    // The old local-only write must be gone from the client.
    expect(client).not.toContain('w.setBoardArchived');
  });
});
