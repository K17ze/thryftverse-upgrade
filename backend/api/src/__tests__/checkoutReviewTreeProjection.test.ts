/**
 * Checkout review-section projection (campaign D2 v1) — the backend half:
 *
 *  1. Fail-closed emission — a node exists only when its evidence exists
 *     (item summary needs a listing title, delivery needs a quote); an
 *     empty tree is honest, never a fabricated row.
 *  2. Privacy projection — the tree payload carries no user ids, no P&L and
 *     no internal identifiers beyond the facts the review section already
 *     renders today. The builder constructs nodes field-by-field, so extra
 *     caller input cannot leak through; this test hands the builder sources
 *     stuffed with every sensitive field there is — top-level, nested inside
 *     the quote/bound-order shapes, and under prototype-pollution-ish keys
 *     (R2) — and proves none of them reaches the wire or the node key set.
 *  3. Flag semantics — strictly opt-in, read at request time: only the exact
 *     string 'true' enables the projection; everything else is off.
 *  4. Route wiring — POST /shipping/quote reads the flag from process.env at
 *     request time and attaches `reviewTree` conditionally, so flag-off
 *     leaves the field absent entirely (the key is not present, not null);
 *     flag-on always attaches it, an honest empty tree when no quote exists
 *     to evidence a node (R4), and sources the bound order's frozen facts
 *     through the checkout reservation when the checkout has one (R1).
 *     The route itself needs a live DB to exercise, so the wiring is pinned
 *     the way this package pins index.ts route contracts (see
 *     orderCheckoutReadContract.test.ts).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  buildCheckoutReviewTree,
  isCheckoutReviewTreeEnabled,
  type CheckoutReviewTreeSource,
} from '../lib/checkoutReviewTree.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const indexSource = readFileSync(path.join(here, '..', 'index.ts'), 'utf8');

const fullSource: CheckoutReviewTreeSource = {
  listingTitle: 'Vintage Barbour Bedale',
  sellerUsername: 'ava_h',
  quote: {
    carrierLabel: 'Royal Mail Tracked 48',
    etaMinDays: 2,
    etaMaxDays: 4,
    buyerPostageGbp: 3.75,
    shippingPayer: 'buyer',
    tracking: true,
    live: true,
  },
};

describe('buildCheckoutReviewTree — fail-closed emission', () => {
  it('emits both nodes, in the section’s stacking order, with version 1', () => {
    const tree = buildCheckoutReviewTree(fullSource);
    expect(tree.version).toBe(1);
    expect(tree.nodes.map((node) => node.componentId)).toEqual([
      'checkout_review_item_summary',
      'checkout_review_delivery',
    ]);
    expect(tree.nodes[0]).toEqual({
      componentId: 'checkout_review_item_summary',
      categoryKey: 'summary',
      props: { title: 'Vintage Barbour Bedale', sellerUsername: 'ava_h' },
    });
    expect(tree.nodes[1]).toEqual({
      componentId: 'checkout_review_delivery',
      categoryKey: 'delivery',
      props: {
        carrierLabel: 'Royal Mail Tracked 48',
        etaMinDays: 2,
        etaMaxDays: 4,
        buyerPostageGbp: 3.75,
        shippingPayer: 'buyer',
        // Listing-bound checkout: no bound order, so the frozen model is
        // explicitly null — the client’s precedence defers to the quote.
        boundOrderPostageModel: null,
        tracking: true,
        live: true,
      },
    });
  });

  it('omits the item-summary node without a listing title', () => {
    const tree = buildCheckoutReviewTree({ ...fullSource, listingTitle: null });
    expect(tree.nodes.map((node) => node.componentId)).toEqual(['checkout_review_delivery']);
    // A blank title is the same as no title — never a fabricated row.
    const blank = buildCheckoutReviewTree({ ...fullSource, listingTitle: '   ' });
    expect(blank.nodes.map((node) => node.componentId)).toEqual(['checkout_review_delivery']);
  });

  it('omits the delivery node without a quote', () => {
    const tree = buildCheckoutReviewTree({ ...fullSource, quote: null });
    expect(tree.nodes.map((node) => node.componentId)).toEqual(['checkout_review_item_summary']);
  });

  it('emits an honest empty tree when nothing has evidence', () => {
    const tree = buildCheckoutReviewTree({ listingTitle: null, sellerUsername: null, quote: null });
    expect(tree).toEqual({ version: 1, nodes: [] });
  });

  it('normalises a missing seller username to an explicit null', () => {
    const tree = buildCheckoutReviewTree({ ...fullSource, sellerUsername: '  ' });
    expect(tree.nodes[0]).toMatchObject({ props: { sellerUsername: null } });
  });
});

describe('buildCheckoutReviewTree — order-frozen precedence (R1)', () => {
  // The route sources the bound order's facts when the checkout has one —
  // the same fields the flag-off screen reads. The builder turns them into
  // the wire facts the client’s shared precedence helper consumes; it never
  // decides covered itself and never overwrites the quote’s numbers.

  it('sources the order-resolved title and carries the frozen postage model', () => {
    const tree = buildCheckoutReviewTree({
      ...fullSource,
      // A seller re-flag after order creation: the live listing read now
      // differs from what the order froze.
      listingTitle: 'Re-flagged live title',
      boundOrder: {
        postageModel: 'seller_covered',
        listingTitle: 'Vintage Barbour Bedale (as ordered)',
      },
    });
    // The order-frozen title wins over the quote-time listing read.
    expect(tree.nodes[0]).toMatchObject({
      props: { title: 'Vintage Barbour Bedale (as ordered)' },
    });
    // The frozen model rides the delivery node; the quote’s own numbers —
    // what the carrier charged and who the listing says pays — are untouched.
    expect(tree.nodes[1]).toMatchObject({
      props: {
        boundOrderPostageModel: 'seller_covered',
        shippingPayer: 'buyer',
        buyerPostageGbp: 3.75,
      },
    });
  });

  it('emits no summary node when the order-resolved title is blank', () => {
    // The order’s listing row is gone: an honest empty summary, never the
    // live listing’s title dressed up as the order’s. The client’s own
    // title chain (feed cache, generic label) then renders — the same
    // fallback the flag-off path runs.
    const tree = buildCheckoutReviewTree({
      ...fullSource,
      boundOrder: { postageModel: 'per_item', listingTitle: '   ' },
    });
    expect(tree.nodes.map((node) => node.componentId)).toEqual(['checkout_review_delivery']);
    expect(tree.nodes[0]).toMatchObject({ props: { boundOrderPostageModel: 'per_item' } });
  });

  it('normalises a non-string or absent bound-order model to an explicit null', () => {
    const garbage = buildCheckoutReviewTree({
      ...fullSource,
      boundOrder: { postageModel: 42 as unknown as string, listingTitle: 'T' },
    });
    expect(garbage.nodes[1]).toMatchObject({ props: { boundOrderPostageModel: null } });
    const missing = buildCheckoutReviewTree(fullSource);
    expect(missing.nodes[1]).toMatchObject({ props: { boundOrderPostageModel: null } });
  });
});

describe('checkout review tree — privacy projection', () => {
  it('carries no user ids, P&L or internal identifiers, even when the caller hands the builder extra fields', () => {
    // The source TYPE is narrow, but JavaScript does not enforce types at
    // runtime — the builder must construct nodes field-by-field so unknown
    // (and sensitive) caller input cannot ride into the payload.
    const sensitiveSource = {
      ...fullSource,
      buyerId: 'usr_buyer_9f3a',
      sellerId: 'usr_seller_77bc',
      listingId: 'lst_0042',
      orderId: 'ord_5150',
      quoteId: 'shipq_abc123',
      quoteHash: 'a3f1…ffee',
      addressId: 17,
      paymentMethodId: 42,
      buyerEmail: 'buyer@example.com',
      sellerPhone: '+441234567890',
      destinationPostcode: 'M1 2AB',
      platformMarginGbp: 12.5,
      sellerPayoutGbp: 32.5,
      internalNotes: 'vip buyer, flag for review',
    } as unknown as CheckoutReviewTreeSource;

    const tree = buildCheckoutReviewTree(sensitiveSource);
    const wire = JSON.stringify(tree);

    // No sensitive VALUE reaches the payload…
    for (const leak of [
      'usr_buyer_9f3a', 'usr_seller_77bc', 'lst_0042', 'ord_5150',
      'shipq_abc123', 'a3f1…ffee', 'buyer@example.com', '+441234567890',
      'M1 2AB', '12.5', '32.5', 'vip buyer',
    ]) {
      expect(wire).not.toContain(leak);
    }
    // …and no sensitive KEY shape either (ids, contacts, P&L, notes).
    expect(wire).not.toMatch(/"buyerId"|"sellerId"|"listingId"|"orderId"|"quoteId"|"quoteHash"|"addressId"|"paymentMethodId"/);
    expect(wire).not.toMatch(/"buyerEmail"|"sellerPhone"|"destinationPostcode"|"platformMarginGbp"|"sellerPayoutGbp"|"internalNotes"/);
    expect(wire).not.toMatch(/"(buyer|seller)[Ee]mail"/);
    expect(wire).not.toMatch(/margin|payout|profit|pnl/i);

    // The payload's keys are exactly the contract's visible facts — the
    // allowlist, not a denylist: anything undeclared would fail this.
    const nodeKeys = tree.nodes.flatMap((node) => Object.keys(node.props)).sort();
    expect(nodeKeys).toEqual([
      'boundOrderPostageModel', 'buyerPostageGbp', 'carrierLabel', 'etaMaxDays',
      'etaMinDays', 'live', 'sellerUsername', 'shippingPayer', 'title', 'tracking',
    ]);
  });

  it('keeps node-level and nested sensitive input out of the wire (R2)', () => {
    // R2: top-level stuffing only proves the shallow case. The builder must
    // equally refuse sensitive keys NESTED inside the quote and bound-order
    // shapes — the objects a future caller is most tempted to enrich — and
    // prototype-pollution-ish keys must not become payload keys either.
    const withOwnKey = (target: Record<string, unknown>, key: string, value: unknown) => {
      // '__proto__' cannot be set through a literal or assignment (that
      // mutates the prototype); defineProperty is the only way to own it
      // as a plain data key — the shape JSON.parse('{"__proto__":…}')
      // produces from hostile wire data. A spreading projection would ride
      // these into the payload; the field-by-field builder cannot.
      Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
      return target;
    };

    const quote = withOwnKey(
      withOwnKey(
        {
          carrierLabel: 'Royal Mail Tracked 48',
          etaMinDays: 2,
          etaMaxDays: 4,
          buyerPostageGbp: 3.75,
          shippingPayer: 'buyer',
          tracking: true,
          live: true,
          // Sensitive siblings a careless projection might ride along…
          quoteId: 'shipq_nested_91',
          buyerId: 'usr_nested_buyer',
          sellerId: 'usr_nested_seller',
          buyerEmail: 'nested@example.com',
          destinationPostcode: 'SW1 1AA',
          // …nested objects and P&L included.
          address: { line1: '22 Wardrobe Lane', postcode: 'M1 2AB' },
          source: { internalRef: 'ref_nested_7', platformMarginGbp: 9.99 },
        },
        '__proto__', { poisoned: 'proto_nested_quote' },
      ),
      'constructor', { leaked: 'ctor_nested_quote' },
    );

    const boundOrder = withOwnKey(
      {
        postageModel: 'seller_covered',
        listingTitle: 'Vintage Barbour Bedale',
        // The order row carries far more than the review may state.
        buyerId: 'usr_bound_buyer',
        orderId: 'ord_bound_17',
        quoteSnapshot: { payoutGbp: 32.5, internalNotes: 'vip buyer' },
      },
      '__proto__', { poisoned: 'proto_nested_order' },
    );

    const source = withOwnKey(
      { listingTitle: 'Vintage Barbour Bedale', sellerUsername: 'ava_h', quote, boundOrder },
      'buyerId', 'usr_source_buyer',
    ) as unknown as CheckoutReviewTreeSource;

    const tree = buildCheckoutReviewTree(source);
    const wire = JSON.stringify(tree);

    // No nested sensitive VALUE reaches the payload…
    for (const leak of [
      'shipq_nested_91', 'usr_nested_buyer', 'usr_nested_seller', 'nested@example.com',
      'SW1 1AA', '22 Wardrobe Lane', 'M1 2AB', 'ref_nested_7', '9.99',
      'usr_bound_buyer', 'ord_bound_17', '32.5', 'vip buyer',
      // …and neither do the pollution-ish keys' values.
      'proto_nested_quote', 'ctor_nested_quote', 'proto_nested_order', 'usr_source_buyer',
    ]) {
      expect(wire).not.toContain(leak);
    }
    expect(wire).not.toMatch(/"__proto__"|"constructor"/);

    // The node key sets stay the contract allowlist — per node, not just
    // flat: a nested sensitive key would have to appear as a payload key
    // to leak, and every payload key is declared.
    for (const node of tree.nodes) {
      expect(Object.keys(node).sort()).toEqual(['categoryKey', 'componentId', 'props']);
    }
    expect(Object.keys(tree.nodes[0].props).sort()).toEqual(['sellerUsername', 'title']);
    expect(Object.keys(tree.nodes[1].props).sort()).toEqual([
      'boundOrderPostageModel', 'buyerPostageGbp', 'carrierLabel', 'etaMaxDays',
      'etaMinDays', 'live', 'shippingPayer', 'tracking',
    ]);

    // The stuffed objects did not poison anything shared, and the two
    // facts the builder IS allowed to read survived the stuffing intact.
    expect(({} as Record<string, unknown>).poisoned).toBeUndefined();
    expect(({} as Record<string, unknown>).leaked).toBeUndefined();
    expect(tree.nodes[0]).toMatchObject({ props: { title: 'Vintage Barbour Bedale' } });
    expect(tree.nodes[1]).toMatchObject({ props: { boundOrderPostageModel: 'seller_covered' } });
  });

  it('keeps the only user-facing identity on the payload a username, never an id', () => {
    const tree = buildCheckoutReviewTree(fullSource);
    const itemSummary = tree.nodes[0];
    expect(itemSummary.componentId).toBe('checkout_review_item_summary');
    if (itemSummary.componentId !== 'checkout_review_item_summary') throw new Error('unreachable');
    // A username is what the item card already shows ("from {seller}");
    // the seller's id never ships.
    expect(Object.keys(itemSummary.props).sort()).toEqual(['sellerUsername', 'title']);
  });
});

describe('isCheckoutReviewTreeEnabled — request-time flag', () => {
  it('is off unless the exact string true is set', () => {
    expect(isCheckoutReviewTreeEnabled({})).toBe(false);
    expect(isCheckoutReviewTreeEnabled({ CHECKOUT_REVIEW_TREE_ENABLED: undefined })).toBe(false);
    expect(isCheckoutReviewTreeEnabled({ CHECKOUT_REVIEW_TREE_ENABLED: '' })).toBe(false);
    expect(isCheckoutReviewTreeEnabled({ CHECKOUT_REVIEW_TREE_ENABLED: 'false' })).toBe(false);
    expect(isCheckoutReviewTreeEnabled({ CHECKOUT_REVIEW_TREE_ENABLED: '1' })).toBe(false);
    expect(isCheckoutReviewTreeEnabled({ CHECKOUT_REVIEW_TREE_ENABLED: 'TRUE' })).toBe(false);
    expect(isCheckoutReviewTreeEnabled({ CHECKOUT_REVIEW_TREE_ENABLED: ' true' })).toBe(false);
    expect(isCheckoutReviewTreeEnabled({ CHECKOUT_REVIEW_TREE_ENABLED: 'yes' })).toBe(false);
  });

  it('is on only for the exact string true', () => {
    expect(isCheckoutReviewTreeEnabled({ CHECKOUT_REVIEW_TREE_ENABLED: 'true' })).toBe(true);
  });
});

describe('POST /shipping/quote — review-tree wiring', () => {
  // The route needs a live DB to exercise, so the two load-bearing
  // invariants are pinned on the handler source, per this package's
  // index.ts contract-test convention.

  const quoteSection = indexSource.slice(
    indexSource.indexOf("app.post('/shipping/quote'"),
    indexSource.indexOf('const handleShippingWebhook'),
  );
  assert.ok(quoteSection.length > 0, 'POST /shipping/quote section must be locatable');

  it('reads the flag from the environment at request time', () => {
    // Not a module-level constant: a deploy flips the flag without a
    // restart, and the default path never caches a decision.
    expect(quoteSection).toContain('isCheckoutReviewTreeEnabled(process.env)');
    expect(quoteSection).toContain('buildCheckoutReviewTree(');
  });

  it('attaches reviewTree only under the flag — absent entirely when off', () => {
    // Conditional spread: flag off means the KEY is absent, not null, so an
    // old client never sees a field it does not know.
    expect(quoteSection).toContain('...(reviewTree ? { reviewTree } : {})');
    // The extra listing read runs only inside the flag branch — the default
    // path executes exactly the SQL it did before.
    const flagIdx = quoteSection.indexOf('isCheckoutReviewTreeEnabled(process.env)');
    const queryIdx = quoteSection.indexOf('FROM listings l');
    expect(flagIdx).toBeGreaterThan(-1);
    expect(queryIdx).toBeGreaterThan(flagIdx);
  });

  it('emits an honest empty tree when the flag is on and no quote exists (R4)', () => {
    // The recorded decision: with the flag ON the field is ALWAYS present —
    // the no-carrier early return and the no-recommended-quote path both
    // build the empty tree, so "flag on, nothing to project" is a stated
    // response and never a confused absence with "flag off". Client
    // behaviour is identical either way: the tree applies only while the
    // selected quote is the one it was composed from, and no tree ever
    // matches a checkout with no quote.
    const emptyBuild =
      'buildCheckoutReviewTree({ listingTitle: null, sellerUsername: null, quote: null })';
    const occurrences = quoteSection.split(emptyBuild).length - 1;
    expect(occurrences).toBe(2);
    // The first empty build sits inside the early return's flag check —
    // flag off still omits the field on that path too.
    const firstFlag = quoteSection.indexOf('isCheckoutReviewTreeEnabled(process.env)');
    const firstEmpty = quoteSection.indexOf(emptyBuild);
    expect(firstFlag).toBeGreaterThan(-1);
    expect(firstEmpty).toBeGreaterThan(firstFlag);
  });

  it('sources the bound order’s frozen facts for the review tree (R1)', () => {
    // The route resolves the bound order through the checkout reservation —
    // buyer-scoped (r.buyer_id = the actor), live-checkout-scoped (active
    // reservation + 'created' order) — and hands the builder the same
    // fields the flag-off screen reads. Display-only: the quote write and
    // the order write above it are untouched.
    expect(quoteSection).toContain('FROM listing_checkout_reservations r');
    expect(quoteSection).toContain('JOIN orders o ON o.id = r.order_id');
    expect(quoteSection).toContain("AND r.buyer_id = $2");
    expect(quoteSection).toContain("AND o.status = 'created'");
    expect(quoteSection).toContain('boundOrder: reviewBoundOrder');
  });
});
