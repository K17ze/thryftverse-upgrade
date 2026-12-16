/**
 * conversationalHandoffContract.test.ts — what "View results" carries.
 *
 * The handoff to Browse IS the product's contract for conversational search
 * (the backend route is parse-only — see routes/conversationalSearch.ts).
 * `browseHandoffFromFilters` is the single mapping the screen's chip row,
 * confidence count and affordance gate all read, so it is the honest record
 * of what the handoff can act on:
 *
 *  - brands, sizes, condition and the price bounds enter the Browse filter
 *    updates exactly (a chip promises a refinement the destination keeps);
 *  - colours and `sustainableOnly` have NO Browse filter slot — they must
 *    never enter `updates`, or the screen would offer a refinement it drops;
 *  - styles ride the query text only when they are the sole descriptive
 *    signal (categories and brands take precedence for the query);
 *  - a parse Browse cannot act on (colour only) yields empty updates and an
 *    empty query — the screen's gate then shows no View-results affordance
 *    rather than one that hands off nothing.
 */
import { describe, expect, it, vi } from 'vitest';

// The screen module graph — stub the boundaries the module load touches.
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('../services/conversationalSearchApi', () => ({
  startConversation: vi.fn(),
  continueConversation: vi.fn(),
  fetchSuggestions: vi.fn(),
}));

import { browseHandoffFromFilters } from '../screens/ConversationalSearchScreen';
import type { SearchFilters } from '../services/conversationalSearchApi';

describe('browseHandoffFromFilters — the handoff-to-Browse contract', () => {
  it('carries brands, sizes, condition and the price bounds as Browse updates', () => {
    const filters: SearchFilters = {
      brands: ['Nike'],
      sizes: ['M'],
      conditions: ['Very good'],
      priceRange: { min: 10, max: 80 },
      isDemo: false,
    };
    const { updates, queryText } = browseHandoffFromFilters(filters);
    expect(updates.brands).toEqual(['Nike']);
    expect(updates.sizes).toEqual(['M']);
    expect(updates.condition).toBe('Very good');
    expect(updates.priceMin).toBe(10);
    expect(updates.priceMax).toBe(80);
    // No categories — brands are the query's fallback descriptive signal.
    expect(queryText).toBe('Nike');
    expect(updates.query).toBe('Nike');
  });

  it('keeps colours and sustainableOnly out of the updates — Browse has no slot for them', () => {
    const filters: SearchFilters = {
      colors: ['Black'],
      sustainableOnly: true,
      isDemo: false,
    };
    const { updates, queryText } = browseHandoffFromFilters(filters);
    // Nothing enters: no filter slot, and colour/style are not the query's
    // descriptive signal here (styles empty, no categories/brands).
    expect(Object.keys(updates)).toHaveLength(0);
    expect(queryText).toBe('');
  });

  it('rides styles on the query only when they are the sole descriptive signal', () => {
    const withBrands = browseHandoffFromFilters({
      brands: ['Nike'],
      styles: ['Vintage'],
      isDemo: false,
    });
    expect(withBrands.queryText).toBe('Nike');

    const styleOnly = browseHandoffFromFilters({ styles: ['Vintage'], isDemo: false });
    expect(styleOnly.queryText).toBe('Vintage');
    expect(styleOnly.updates.query).toBe('Vintage');
  });

  it('prefers categories over brands and styles for the query text', () => {
    const { queryText } = browseHandoffFromFilters({
      categories: ['Jacket'],
      brands: ['Nike'],
      styles: ['Vintage'],
      isDemo: false,
    });
    expect(queryText).toBe('Jacket');
  });

  it('an empty parse hands off nothing — the screen gates the affordance on this', () => {
    const { updates, queryText } = browseHandoffFromFilters({ isDemo: false });
    expect(Object.keys(updates)).toHaveLength(0);
    expect(queryText).toBe('');
  });
});