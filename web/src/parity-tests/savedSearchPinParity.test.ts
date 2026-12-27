/**
 * savedSearchPinParity.test.ts — the saved-search pin (eBay
 * PinSearchMutation/UnpinSearchMutation grammar, mobile round 5) reaches
 * the web.
 *
 * The backend has carried `isPinned`/`pinnedAt` since round 5 and orders
 * the list `pinned_at DESC NULLS LAST, created_at DESC`. The web store
 * and panel carried neither: the pin the server stored was invisible,
 * and no web surface could pin or unpin. Pinned here, rule for rule as
 * the mobile store states it:
 *   1. the store's togglePin flips optimistically, re-orders pinned first
 *      (most recently pinned first) without disturbing the rest, and the
 *      server's stamp wins on confirm;
 *   2. an unpin drops the row out of the pinned group, relative order
 *      otherwise untouched;
 *   3. the wire carries `pinned` ALONE on the PATCH — the server preserves
 *      the alert state (COALESCE); a client that sent both could reset the
 *      matcher flag as a side effect of pinning;
 *   4. the panel renders one pin action per row — filled glyph = pinned —
 *      with pressed-state semantics (aria-pressed), S1 feedback only.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';

import { useSavedSearches, type SavedSearch } from '@/lib/store/savedSearches';
import { setSavedSearchPin } from '@/lib/api/services/saved';
import { coerceFilters } from '@/components/filters/filterTypes';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

function row(id: string, overrides: Partial<SavedSearch> = {}): SavedSearch {
  return {
    id,
    query: `q-${id}`,
    // The store's own normalizer — the canonical empty filter set, so the
    // seeded rows carry the same shape a hydrate would produce.
    filters: coerceFilters({}),
    alertsOn: true,
    createdAt: overrides.createdAt ?? '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  useSavedSearches.setState({
    searches: [],
    syncError: null,
    pendingIds: new Set<string>(),
  });
});

describe('the store pins, re-orders, and reverts on the server rule', () => {
  it('an optimistic pin moves the row to the top of the pinned group', () => {
    useSavedSearches.setState({
      searches: [row('a'), row('b'), row('c')],
    });
    useSavedSearches.getState().togglePin('c');
    const state = useSavedSearches.getState();
    expect(state.searches.map((s) => s.id)).toEqual(['c', 'a', 'b']);
    expect(state.searches[0].pinnedAt).toBeTruthy();
    // The rest keep their exact relative order (createdAt DESC seed).
    expect(state.searches[1].id).toBe('a');
    expect(state.searches[2].id).toBe('b');
  });

  it('a newer pin outranks an older pinned row — pinnedAt DESC', () => {
    useSavedSearches.setState({
      searches: [
        row('x', { pinnedAt: '2026-12-02T00:00:00.000Z' }),
        row('y'),
      ],
    });
    useSavedSearches.getState().togglePin('y');
    const state = useSavedSearches.getState();
    expect(state.searches.map((s) => s.id)).toEqual(['y', 'x']);
  });

  it('an unpin drops the row out of the pinned group, order otherwise untouched', () => {
    useSavedSearches.setState({
      searches: [
        row('a', { createdAt: '2026-12-01T00:00:00.000Z' }),
        row('x', { pinnedAt: '2026-12-05T00:00:00.000Z', createdAt: '2026-12-02T00:00:00.000Z' }),
        row('b', { createdAt: '2026-12-03T00:00:00.000Z' }),
      ],
    });
    useSavedSearches.getState().togglePin('x');
    const state = useSavedSearches.getState();
    const unpinned = state.searches.find((s) => s.id === 'x');
    expect(unpinned?.pinnedAt ?? null).toBeNull();
    // No pinned rows remain: creation DESC takes the whole list.
    expect(state.searches.map((s) => s.id)).toEqual(['b', 'x', 'a']);
  });
});

describe('the wire carries the pin alone', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_API_BASE_URL;
  });

  it('PATCHes { pinned } — never the alert flag — and returns the server row', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4000';
    let method = '';
    let url = '';
    let body = '';
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      method = init?.method ?? 'GET';
      url = String(input instanceof URL ? input : (input as Request).url ?? input);
      body = String(init?.body ?? '');
      return Response.json({
        ok: true,
        search: {
          id: 'ss_1',
          query: 'vintage oak',
          alertsEnabled: true,
          isPinned: true,
          pinnedAt: '2026-12-27T00:00:00.000Z',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      });
    });
    const result = await setSavedSearchPin('ss_1', true);
    expect(method).toBe('PATCH');
    expect(url).toContain('/users/me/saved-searches/ss_1');
    // The COALESCE discipline: the client sends the pin ALONE. A body that
    // carried alertsEnabled could reset the matcher flag as a side effect.
    expect(JSON.parse(body)).toEqual({ pinned: true });
    expect(result.pinnedAt).toBe('2026-12-27T00:00:00.000Z');
  });
});

describe('the surfaces are wired to the store rule', () => {
  it('the panel renders one pin action per row with pressed-state semantics', () => {
    const panel = read('../components/saved/SavedSearchesPanel.tsx');
    expect(panel).toContain('togglePin(search.id)');
    expect(panel).toContain('aria-pressed={search.pinnedAt != null}');
    expect(panel).toContain('filled={search.pinnedAt != null}');
    expect(panel).toContain('name="pin"');
  });

  it('the store declares togglePin and the service the pin PATCH', () => {
    const store = read('../lib/store/savedSearches.ts');
    expect(store).toContain('togglePin: (id) => {');
    expect(store).toContain('setSavedSearchPin(id, next)');
    const service = read('../lib/api/services/saved.ts');
    expect(service).toContain('body: JSON.stringify({ pinned })');
  });
});
