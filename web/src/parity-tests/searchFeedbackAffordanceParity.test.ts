import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Search hide-feedback parity — web ↔ native (486bafc77) and the backend
 * exclusion bind (0932e5f87).
 *
 * Search results now carry the feed's exact feedback grammar (one control
 * system, not a second): the same tile overflow menu and reason sheet, the
 * write attributed to surface:'search' with no fabricated serve requestId,
 * and NO "Why am I seeing this?" — a query match has no personalised
 * signals, and the feed's explanation would cite fabricated placement
 * reasons (native hides the row in search mode for exactly this reason).
 * The hide must land on the legs the backend's exclusion resolver reads
 * (interactions not_interested + the item-scope intent ledger), because
 * /search/listings now excludes that set at the SQL predicate — a web
 * writer that wrote anywhere else would be a control that binds nothing.
 *
 * The native modules import React Native theme tokens and must never
 * enter the web bundle — the native side is pinned by source scan (the
 * repo's established parity technique); the write path runs behaviorally
 * against a mocked transport.
 */

const NATIVE_SCREEN_PATH = fileURLToPath(
  new URL('../../../frontend/src/screens/UnifiedDiscoveryScreen.tsx', import.meta.url),
);
const WEB_PROVIDER_PATH = fileURLToPath(
  new URL('../../../web/src/components/feed/FeedControls.tsx', import.meta.url),
);
const WEB_MENU_PATH = fileURLToPath(
  new URL('../../../web/src/components/feed/FeedItemMenu.tsx', import.meta.url),
);
const WEB_CONTAINER_PATH = fileURLToPath(
  new URL('../../../web/src/components/search/client/SearchResultsContainer.tsx', import.meta.url),
);

const read = (path: string) => readFileSync(path, 'utf-8');

describe('native search-mode scoping (486bafc77)', () => {
  it('search-mode feedback is attributed to surface:search with no fabricated serve fields', () => {
    const src = read(NATIVE_SCREEN_PATH);
    // The search branch of the attribution callback — an unattributed
    // write naming the surface honestly (the serve issued no impression).
    expect(src).toMatch(/if \(search\.isSearchingMode\) \{\s*return \{ surface: 'search' \};\s*\}/);
    // The personalised leg keeps its real serve attribution.
    expect(src).toContain("surface: 'discover'");
  });

  it('the feed-only "Why am I seeing this?" row is hidden in search mode', () => {
    const src = read(NATIVE_SCREEN_PATH);
    expect(src).toContain('{!search.isSearchingMode ? (');
    // The reason is recorded where the row is withheld: the explanation
    // promises personalised signals a query match does not have.
    expect(src).toMatch(/The row\s+is honest only where the serve is real\./);
  });

  it('an explicit search still surfaces its match — current results are not locally hidden', () => {
    const src = read(NATIVE_SCREEN_PATH);
    // S20-05: the search lane returns its units unfiltered by hidden ids.
    expect(src).toContain('if (search.isSearchingMode) return searchFeedUnits;');
  });
});

describe('web search-surface wiring', () => {
  it('search results mount the feed control grammar with honest search attribution', () => {
    const src = read(WEB_CONTAINER_PATH);
    expect(src).toContain('<FeedControlsProvider source="search" surface="search">');
  });

  it('the provider derives search scoping from the serve source and fabricates no attribution', () => {
    const src = read(WEB_PROVIDER_PATH);
    expect(src).toContain("const isSearchServe = source === 'search';");
    // Surface-only attribution for the query-match serve — no requestId,
    // position, model or policyVersion the serve never issued.
    expect(src).toContain('if (isSearchServe) {');
    expect(src).toContain('return { surface };');
    // The explanation is withheld where the surface has no serve to explain.
    expect(src).toMatch(/const explain = isSearchServe \? null : explainListing;/);
    // The explanation type admits the null — the menu can gate on it.
    expect(src).toContain('explain: ((listing: DiscoveryListingSummary) => void) | null;');
  });

  it('the tile menu renders the explanation row only where the surface has one to give', () => {
    const src = read(WEB_MENU_PATH);
    expect(src).toMatch(/controls\.explain\s*\?\s*\[/);
    // The row's promise is scoped in the source where it's assembled.
    expect(src).toContain('Why am I seeing this?');
  });
});

// ── The write lands where the exclusion reads — behavioral ────────────────

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', () => ({ fetchJson }));

import {
  markItemNotInterested,
  undoItemNotInterested,
} from '@/lib/api/services/recommendations';
import type { DiscoveryListingSummary } from '@/lib/contracts/domain';

const listing: DiscoveryListingSummary = {
  id: 'l1',
  title: 'Vintage Barbour bedale',
  brand: 'Barbour',
  size: 'M',
  condition: 'Very good',
  price: 80,
  images: [],
  likes: 0,
  sellerId: 's1',
  category: 'Jackets',
};

describe('the search-mode write path — the exclusion bind (0932e5f87)', () => {
  it('not_interested writes the interaction attributed to search plus the item-scope exclude leg', async () => {
    fetchJson.mockResolvedValue({ ok: true });
    const result = await markItemNotInterested('u1', listing, { surface: 'search' });
    expect(result).toEqual({ persisted: true });

    // Leg 1 — the interaction: action not_interested, surface named
    // honestly, and NO serve fields (the search serve issued none).
    const [interactionPath, interactionInit] = fetchJson.mock.calls[0];
    expect(interactionPath).toBe('/interactions');
    const interaction = JSON.parse(String(interactionInit.body));
    expect(interaction.action).toBe('not_interested');
    expect(interaction.surface).toBe('search');
    expect(interaction.requestId).toBeUndefined();
    expect(interaction.position).toBeUndefined();
    expect(interaction.model).toBeUndefined();

    // Leg 2 — the durable item-scope ledger mutation: the authoritative
    // exclusion leg the backend resolver (viewerExclusions.ts) reads
    // alongside the interaction, reversal-aware.
    const [mutatePath, mutateInit] = fetchJson.mock.calls[1];
    expect(mutatePath).toBe('/recommendations/intent/u1/mutate');
    const mutation = JSON.parse(String(mutateInit.body));
    expect(mutation.scope).toBe('item');
    expect(mutation.targetId).toBe('l1');
    expect(mutation.direction).toBe('exclude');
    expect(mutation.idempotencyKey).toBeTruthy();
  });

  it('the undo writes the item-scope usual reversal the resolver honours', async () => {
    fetchJson.mockResolvedValue({ ok: true });
    const result = await undoItemNotInterested('u1', listing);
    expect(result).toEqual({ persisted: true });
    const [path, init] = fetchJson.mock.calls[0];
    expect(path).toBe('/recommendations/intent/u1/mutate');
    const mutation = JSON.parse(String(init.body));
    expect(mutation.scope).toBe('item');
    expect(mutation.targetId).toBe('l1');
    expect(mutation.direction).toBe('usual');
  });

  it('never claims a durable write for an anonymous viewer', async () => {
    const result = await markItemNotInterested(null, listing, { surface: 'search' });
    expect(result).toEqual({ persisted: false, failure: 'anonymous' });
    expect(fetchJson).not.toHaveBeenCalled();
  });
});