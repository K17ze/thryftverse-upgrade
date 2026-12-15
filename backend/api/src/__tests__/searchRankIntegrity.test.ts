/**
 * Search ranking integrity — two provable defects in the in-memory engine
 * that reached the wire through lib/searchAdapter.ts:
 *
 *   1. FAKE RANK. SearchIndex.toSearchResult emitted
 *      `rank: termFrequencies.size > 0 ? 1 : 0` — a constant 1 for every
 *      match — and the adapter inverted rank into the response score
 *      (`1 / rank`). Every item-scope /search result therefore carried
 *      score 1.0 regardless of relevance: the computed TF-IDF + boost
 *      ranking ordered the array but never reached the wire. The index now
 *      reports the true 1-based position in the ranked set (offset-aware,
 *      so deep pages do not restart at 1) and the adapter score is
 *      monotone-decreasing.
 *
 *   2. PREFIX-TRIE OVER-DELETION. removeListing deleted every token of the
 *      removed document from the autocomplete prefix trie unconditionally.
 *      When two listings shared a word, removing EITHER one erased the word
 *      from autocomplete while the other was still live. Tokens are now
 *      ref-counted and leave the trie only with their last contributing
 *      listing. (The trie stores RAW tokens — autocomplete serves the term
 *      as indexed, not its stem.)
 *
 *   3. FILTER-LITERAL SANITIZATION. Meilisearch filter values are
 *      caller-supplied free text; a `"` or `\` could terminate the literal
 *      and inject filter syntax (or break the query hard enough that the
 *      adapter read it as a backend outage). sanitizeFilterLiteral strips
 *      the syntax-breaking characters.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SearchIndex, searchIndex, type IndexedListing } from '../lib/searchIndex.js';
import {
  InMemorySearchAdapter,
  sanitizeFilterLiteral,
} from '../lib/searchAdapter.js';

function listing(overrides: Partial<IndexedListing> & { id: string }): IndexedListing {
  return {
    sellerId: `seller-${overrides.id}`,
    title: '',
    description: '',
    category: 'men',
    brand: null,
    size: null,
    condition: 'good',
    priceGbp: 45,
    imageUrl: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    sellerRating: null,
    viewCount: 0,
    saleCount: 0,
    sellerUsername: null,
    ...overrides,
  };
}

describe('SearchIndex rank integrity', () => {
  it('reports the true 1-based rank, not a constant 1 for every match', () => {
    const index = new SearchIndex();
    // Both documents match "nike sneakers"; the title-heavy one must rank
    // first. Pre-fix, both carried rank 1 and the adapter scored them 1.0.
    index.addListing(
      listing({
        id: 'title-heavy',
        title: 'Nike Air Max sneakers',
        description: 'Classic runners.',
      }),
    );
    index.addListing(
      listing({
        id: 'desc-light',
        title: 'Running shoes',
        description: 'A pair of Nike sneakers in good condition.',
      }),
    );

    const results = index.search('nike sneakers', { limit: 10 });
    assert.equal(results.length, 2);
    assert.equal(results[0].id, 'title-heavy');
    assert.equal(results[0].rank, 1);
    assert.equal(results[1].rank, 2, 'the weaker match must not share rank 1');
  });

  it('offset-aware ranks do not restart at 1 on deep pages', () => {
    const index = new SearchIndex();
    for (let i = 0; i < 5; i++) {
      index.addListing(
        listing({ id: `l${i}`, title: `Nike sneaker model ${i}`, description: `sneakers ${i}` }),
      );
    }
    const page2 = index.search('nike sneakers', { limit: 2, offset: 2 });
    assert.equal(page2.length, 2);
    assert.equal(page2[0].rank, 3);
    assert.equal(page2[1].rank, 4);
  });

  it('adapter scores are monotone-decreasing, not a flat 1 for every result', async () => {
    // InMemorySearchAdapter wraps the process-wide searchIndex singleton —
    // seed THAT instance, not a fresh one.
    searchIndex.clear();
    try {
      searchIndex.addListing(
        listing({ id: 'a', title: 'Nike Air Max sneakers', description: 'runners' }),
      );
      searchIndex.addListing(
        listing({ id: 'b', title: 'Shoes', description: 'Nike sneakers mention only here.' }),
      );
      const adapter = new InMemorySearchAdapter();
      const results = await adapter.search({ query: 'nike sneakers', limit: 10 });
      assert.equal(results.length, 2);
      assert.ok(
        results[0].score > results[1].score,
        `adapter scores must order by relevance, got ${results.map((r) => r.score).join(', ')}`,
      );
      for (const r of results) {
        assert.ok(r.score > 0 && r.score <= 1);
      }
    } finally {
      searchIndex.clear();
    }
  });
});

describe('SearchIndex autocomplete prefix integrity', () => {
  it('keeps a shared token suggested while another listing still indexes it', () => {
    const index = new SearchIndex();
    index.addListing(listing({ id: 'a', title: 'Nike sneakers' }));
    index.addListing(listing({ id: 'b', title: 'Adidas sneakers' }));

    // The trie carries the RAW token ('sneakers'), not its stem.
    assert.ok(index.autocomplete('sneak').some((s) => s.text === 'sneakers'));

    // Removing listing A must not erase "sneakers" — listing B still indexes
    // it. Pre-fix the trie dropped the token unconditionally and the live
    // suggestion vanished.
    index.removeListing('a');
    assert.ok(
      index.autocomplete('sneak').some((s) => s.text === 'sneakers'),
      'a token shared with a remaining listing must survive removal',
    );

    // With the last contributing listing gone, the term must leave the trie
    // (no stale suggestions).
    index.removeListing('b');
    assert.ok(
      !index.autocomplete('sneak').some((s) => s.text === 'sneakers'),
      'a token no listing indexes must not linger in autocomplete',
    );
  });

  it('re-indexing a listing (remove-then-add) keeps the ref count balanced', () => {
    const index = new SearchIndex();
    index.addListing(listing({ id: 'a', title: 'Nike sneakers' }));
    // addListing removes the prior version first — the old token must leave
    // the trie and the new one must be present exactly once.
    index.addListing(listing({ id: 'a', title: 'Nike runners' }));
    assert.ok(
      !index.autocomplete('sneak').some((s) => s.text === 'sneakers'),
      'a replaced listing must not keep its old token suggested',
    );
    assert.ok(index.autocomplete('runn').some((s) => s.text === 'runners'));

    index.removeListing('a');
    assert.ok(
      !index.autocomplete('runn').some((s) => s.text === 'runners'),
      'removing the last contributing listing must drop the token',
    );
  });
});

describe('sanitizeFilterLiteral', () => {
  it('strips the characters that could terminate a Meilisearch filter literal', () => {
    assert.equal(sanitizeFilterLiteral('Nike'), 'Nike');
    assert.equal(sanitizeFilterLiteral('Ni"ke'), 'Nike');
    assert.equal(sanitizeFilterLiteral('back\\slash'), 'backslash');
    assert.equal(
      sanitizeFilterLiteral('x" OR (price > 0) --'),
      'x OR (price > 0) --',
      'quote-terminated injection payloads must not survive as syntax',
    );
  });
});