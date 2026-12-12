/**
 * The product page's purchase decision, pinned.
 *
 * The reasons a listing cannot be bought are resolved in packages/domain/listingCapabilities.js — the
 * same module the native product page and the API's own detail gate read — so what these tests hold
 * still is the browser client's half: that it asks the shared question rather than re-deriving one
 * from status words it keeps locally, and that the state it names is answered by the shared listing
 * vocabulary rather than a private set of English sentences.
 *
 * The copy assertions therefore name catalogue paths, not words. A word changes with the reader's
 * language; the path a state resolves through is the thing a client must not get wrong.
 */
import { describe, expect, it } from "vitest";
import {
  LISTING_BLOCKED_STATE_KEYS,
  listingCapabilities,
  listingStateKeysForViewer,
  listingStateCopyKeys,
  resolveListingStateCopy,
} from "../lib/commerce/capabilities";
import { translate } from "../lib/i18n/locales";
import { listingOpenToOffers } from "../lib/contracts/domain";

type Row = Parameters<typeof listingCapabilities>[0];

/** A priced, seller-attached listing in whatever state the case is about. */
const row = (over: Partial<Row>): Row => ({
  sellerId: "seller-1",
  price: 42,
  status: "active",
  ...over,
});

const VIEWER = "viewer-1";

/** Copy as the reader in that language would see it. */
const en = (keys: Parameters<typeof resolveListingStateCopy>[1]) =>
  resolveListingStateCopy((key, params) => translate("en", key, params), keys);

describe("listing capability resolution", () => {
  it("reads a hold from its provenance, and reserves the word Reserved for the one that earns it", () => {
    const held = listingCapabilities(
      row({ status: "paused", holdSource: "checkout_reservation" }),
      VIEWER,
    );
    expect(held.unavailableReason).toBe("on_hold");
    expect(held.holdSource).toBe("checkout_reservation");
    expect(held.canBuy).toBe(false);
    expect(listingStateCopyKeys(held)).toEqual({
      labelKey: "listing.status.reserved.label",
      bodyKey: "listing.status.reserved.explanation",
    });

    // A provenance on a listing that is on sale is not a claim this page may make.
    const active = listingCapabilities(
      row({ status: "active", holdSource: "checkout_reservation" }),
      VIEWER,
    );
    expect(active.unavailableReason).toBe(null);
    expect(active.canBuy).toBe(true);
  });

  it("names what is holding a listing, and never attributes someone else's hold to the seller", () => {
    // An auction hold is stated by the row: pause_source='auction' is written when the auction is
    // created and lifted by the settlement sweep. A co-own hold is real but its reason belongs to the
    // co-own market, which a listing row cannot describe — that one says "Paused" and stops there,
    // because the body line that names a cause would claim the seller did it.
    const auction = listingCapabilities(row({ status: "paused", holdSource: "auction" }), VIEWER);
    expect(auction.unavailableReason).toBe("on_hold");
    expect(auction.holdSource).toBe("auction");
    expect(listingStateCopyKeys(auction)).toEqual({
      labelKey: "listing.status.inAuction.label",
      bodyKey: "listing.status.inAuction.explanation",
    });

    const coowned = listingCapabilities(row({ status: "paused", holdSource: "coown_asset" }), VIEWER);
    expect(coowned.unavailableReason).toBe("on_hold");
    expect(coowned.holdSource).toBe("coown_asset");
    expect(listingStateCopyKeys(coowned)).toEqual({
      labelKey: "listing.status.paused.label",
      bodyKey: "listing.detail.dock.unavailableGenericBody",
    });

    // The body line that is true of a seller pause and false of both of these.
    expect(coowned && en(listingStateCopyKeys(coowned))?.subtitle).not.toBe(
      "The seller has paused this listing",
    );
    expect(en(listingStateCopyKeys(auction))?.subtitle).not.toBe(
      "The seller has paused this listing",
    );
  });

  it("keeps the seller's own pause a pause, and says who caused it", () => {
    const caps = listingCapabilities(row({ status: "paused", holdSource: "seller" }), VIEWER);
    expect(caps.unavailableReason).toBe("paused");
    expect(caps.holdSource).toBe("seller");
    expect(listingStateCopyKeys(caps)).toEqual({
      labelKey: "listing.detail.dock.unavailablePaused",
      bodyKey: "listing.detail.dock.unavailablePausedBody",
    });
    expect(en(listingStateCopyKeys(caps))?.subtitle).toBe("The seller has paused this listing");

    // A pause whose provenance the row does not carry is not a hold either.
    expect(
      listingCapabilities(row({ status: "paused" }), VIEWER).unavailableReason,
    ).toBe("paused");
  });

  it("gives every state the schema declares its own answer", () => {
    // `scheduled` was folded into `draft` and `risk_pending` into `status_unknown` by a private set of
    // status words. Both are states the API returns deliberately, and each has a different recovery.
    expect(listingCapabilities(row({ status: "scheduled" }), VIEWER).unavailableReason).toBe(
      "scheduled",
    );
    expect(listingCapabilities(row({ status: "risk_pending" }), VIEWER).unavailableReason).toBe(
      "under_review",
    );
    expect(listingCapabilities(row({ status: "deleted" }), VIEWER).unavailableReason).toBe("removed");
    expect(listingCapabilities(row({ status: "draft" }), VIEWER).unavailableReason).toBe("draft");

    expect(
      listingStateCopyKeys(listingCapabilities(row({ status: "scheduled" }), VIEWER)),
    ).toEqual({
      labelKey: "listing.status.scheduled.label",
      bodyKey: "listing.status.scheduled.explanation",
    });
    expect(
      listingStateCopyKeys(listingCapabilities(row({ status: "risk_pending" }), VIEWER)),
    ).toEqual({
      labelKey: "listing.status.risk_pending.label",
      bodyKey: "listing.status.risk_pending.explanation",
    });
    expect(en(listingStateCopyKeys(listingCapabilities(row({ status: "scheduled" }), VIEWER)))?.label).toBe(
      "Scheduled",
    );
    expect(
      en(listingStateCopyKeys(listingCapabilities(row({ status: "risk_pending" }), VIEWER)))?.label,
    ).toBe("Under review");
    expect(
      en(listingStateCopyKeys(listingCapabilities(row({ status: "draft" }), VIEWER))),
    ).toEqual({
      label: "Not published",
      key: "listing.detail.dock.unavailableDraft",
      subtitle: "This listing is not available to buy",
    });
  });

  it("states a sale once", () => {
    // 'reserved' is not in `listings.status`. It was a branch here that could never fire.
    const caps = listingCapabilities(row({ status: "reserved" }), VIEWER);
    expect(caps.isSold).toBe(true);
    expect(caps.unavailableReason).toBe("sold");
    expect(listingStateCopyKeys(caps)).toEqual({ labelKey: "listing.detail.dock.sold" });

    // No body line: the label already states the terminal fact, and a second
    // sentence repeating it is the same word twice, not more information.
    const sold = en(listingStateCopyKeys(caps));
    expect(sold?.label).toBe("Sold");
    expect(sold?.subtitle).toBeUndefined();

    // A claim the vocabulary cannot read is never buyable, and never guessed at.
    expect(
      listingCapabilities(row({ status: "unknown" }), VIEWER).unavailableReason,
    ).toBe("status_unknown");
    expect(listingCapabilities(row({ status: undefined }), VIEWER).unavailableReason).toBe(
      "status_unknown",
    );
  });

  it("honours the seller's offer opt-out without touching anything else about the listing", () => {
    const optedOut = listingCapabilities(row({ openToOffers: false }), VIEWER);
    expect(optedOut.canBuy).toBe(true);
    expect(optedOut.canOffer).toBe(false);

    // An absent flag is not a decision: `listings.accepts_offers` defaults to true.
    expect(listingCapabilities(row({ openToOffers: null }), VIEWER).canOffer).toBe(true);
    expect(listingCapabilities(row({}), VIEWER).canOffer).toBe(true);

    // The owner never gets the offer path on their own listing.
    expect(listingCapabilities(row({ openToOffers: false }), "seller-1").canOffer).toBe(false);
    expect(listingStateCopyKeys(listingCapabilities(row({}), "seller-1"))).toBeNull();
  });

  it("counts offerability with the same rule the buy dock uses", () => {
    // facetCounts and the offers filter count this facet, and the offer route answers 409
    // OFFERS_DISABLED. A count that advertises an offer the route would refuse is a control whose only
    // possible outcome is an error.
    for (const status of [
      "active",
      "sold",
      "paused",
      "deleted",
      "risk_pending",
      "scheduled",
      "draft",
    ] as const) {
      const candidate = row({ status });
      const caps = listingCapabilities(candidate, VIEWER);
      expect(listingOpenToOffers(candidate), `status ${status}`).toBe(caps.canOffer);
    }
    expect(listingOpenToOffers(row({ openToOffers: false }))).toBe(false);
  });

  it("treats a price the platform cannot charge as no price at all", () => {
    // `listings.price_gbp` is CHECK (price_gbp >= 0), and every server-side path reads a zero as
    // unpriced (routes/listingOffers.ts:105, routes/sellerHub.ts:619).
    expect(listingCapabilities(row({ price: 0 }), VIEWER).unavailableReason).toBe(
      "missing_price",
    );
    expect(en(listingStateCopyKeys(listingCapabilities(row({ price: 0 }), VIEWER)))?.label).toBe(
      "Price unavailable",
    );
    expect(
      listingCapabilities(row({ sellerId: "", seller: null }), VIEWER).unavailableReason,
    ).toBe("missing_seller");
    expect(
      listingStateCopyKeys(
        listingCapabilities(row({ sellerId: "", seller: null }), VIEWER),
      )?.labelKey,
    ).toBe("listing.detail.dock.unavailableMissingSeller");
  });

  it("suppresses buying and offering for an unavailable seller, and never messaging", () => {
    const away = listingCapabilities(row({}), VIEWER, { holidayMode: true });
    expect(away.canBuy).toBe(false);
    expect(away.canOffer).toBe(false);
    expect(away.canMessage).toBe(true);
    expect(listingStateCopyKeys(away)?.labelKey).toBe("common.awayMode.dockBadge");

    // A published return date is stated as a date; without one the page says the
    // fact and never invents an estimate.
    const withDate = listingStateCopyKeys(away, {
      holidayModeUntil: "2026-12-18T00:00:00.000Z",
    });
    expect(withDate?.bodyKey).toBe("common.awayMode.dockPausedWithDate");
    expect(withDate?.bodyParams?.date).toBeTruthy();
    const noDate = en(listingStateCopyKeys(away));
    expect(noDate?.subtitle).toBe("Listings are paused until the seller returns");

    // The seller's own away note is the seller's words, not UI copy to translate.
    const withNote = listingStateCopyKeys(away, { awayMessage: "Back after the New Year" });
    expect(withNote?.bodyText).toBe("Back after the New Year");
    expect(withNote?.bodyKey).toBeUndefined();

    const restricted = listingCapabilities(row({}), VIEWER, { reachState: "suspended" });
    expect(restricted.canBuy).toBe(false);
    expect(restricted.canOffer).toBe(false);
    expect(restricted.canMessage).toBe(true);
    expect(listingStateCopyKeys(restricted)).toEqual({
      labelKey: "listing.detail.dock.unavailableGeneric",
      bodyKey: "listing.detail.dock.sellerRestricted",
    });

    // The listing's own seller block is the fallback when no trust summary resolved.
    expect(
      listingCapabilities(
        row({ seller: { id: "seller-1", username: null, avatar: null, holidayMode: true } }),
        VIEWER,
      ).canBuy,
    ).toBe(false);
  });

  it("gives a blocked viewer the listing's own reason when the row has one", () => {
    // The order the native dock applies, now stated once instead of in every
    // surface that renders it: listing state, then the viewer's own decision.
    const held = listingCapabilities(row({ status: "risk_pending" }), VIEWER);
    expect(listingStateKeysForViewer(held, null, true)?.labelKey).toBe(
      "listing.status.risk_pending.label",
    );

    // With nothing true about the item but the block, the block is the statement.
    const plain = listingCapabilities(row({}), VIEWER);
    expect(listingStateKeysForViewer(plain, null, false)).toBeNull();
    expect(listingStateKeysForViewer(plain, null, true)).toEqual(LISTING_BLOCKED_STATE_KEYS);

    // A seller's availability is not a listing reason, so the viewer's own block
    // still outranks it — the same precedence the native dock uses.
    const away = listingCapabilities(row({}), VIEWER, { holidayMode: true });
    expect(listingStateKeysForViewer(away, null, true)?.labelKey).toBe(
      "listing.detail.dock.blocked",
    );
  });
});

describe("the state statement is the shared vocabulary, in the reader's language", () => {
  const cases = [
    { status: "paused", holdSource: "checkout_reservation" },
    { status: "paused", holdSource: "seller" },
    { status: "scheduled" },
    { status: "risk_pending" },
    { status: "draft" },
    { status: "deleted" },
    { status: "reserved" },
  ] as const;

  it("names every state from the catalogue the other clients read", () => {
    for (const over of cases) {
      const keys = listingStateCopyKeys(listingCapabilities(row({ ...over }), VIEWER));
      expect(keys, `status ${over.status}`).not.toBeNull();
      // An entry this client wrote for itself would not be a path into the shared tree.
      expect(keys!.labelKey).toMatch(/^listing\.(status|detail)\./);
    }
  });

  it("resolves every named entry to copy, never to its own key path", () => {
    for (const locale of ["en", "de", "ja", "ar"] as const) {
      for (const over of cases) {
        const keys = listingStateCopyKeys(listingCapabilities(row({ ...over }), VIEWER))!;
        for (const key of [keys.labelKey, keys.bodyKey].filter(Boolean) as string[]) {
          const copy = translate(locale, key, keys.bodyParams);
          // A missing key echoes itself, which is what a reader sees as a broken page.
          expect(copy, `${locale} ${key}`).not.toBe(key);
          expect(copy.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("follows the reader's language where the shared vocabulary is translated", () => {
    // The translated half of this vocabulary, measured against the source
    // catalogues: the listing-state labels a seller and a buyer both read.
    //
    // The other half is English-only at the source and is tracked as translation
    // debt for the bulk language pass, not papered over here: every
    // `listing.detail.dock.*` body line and the whole `common.awayMode.*`
    // vocabulary exists only in en in all thirteen catalogues, on both clients.
    const translated = [
      { over: { status: "paused", holdSource: "checkout_reservation" } as const, path: "listing.status.reserved.label" },
      { over: { status: "scheduled" } as const, path: "listing.status.scheduled.label" },
      { over: { status: "scheduled" } as const, path: "listing.status.scheduled.explanation" },
      { over: { status: "risk_pending" } as const, path: "listing.status.risk_pending.label" },
      { over: { status: "risk_pending" } as const, path: "listing.status.risk_pending.explanation" },
      { over: { status: "paused", holdSource: "coown_asset" } as const, path: "listing.status.paused.label" },
    ];
    for (const { over, path } of translated) {
      const keys = listingStateCopyKeys(listingCapabilities(row({ ...over }), VIEWER))!;
      if (path.endsWith(".label")) expect(keys.labelKey, path).toBe(path);
      else expect(keys.bodyKey, path).toBe(path);
      // A translation that no longer lines up with the key the client asks for
      // would read as English to a reader who is not reading English.
      expect(translate("de", path), path).not.toBe(translate("en", path));
      expect(translate("de", path), path).not.toBe(path);
    }
  });

  it("resolves the controls on the same card as the states, not alongside them", () => {
    // A port list that omits a path the page names renders the path itself as a
    // label. These four are the product page's whole action lane.
    const controls = [
      "listing.detail.buyNow",
      "listing.detail.makeOffer",
      "listing.detail.messageSeller",
      "listing.detail.browseSimilar",
    ];
    for (const locale of ["en", "de", "ja"] as const) {
      for (const key of controls) {
        const copy = translate(locale, key);
        expect(copy, `${locale} ${key}`).not.toBe(key);
        expect(copy.length).toBeGreaterThan(0);
      }
    }
    // The action lane follows the reader too, not just the state statement.
    for (const key of controls) {
      expect(translate("de", key), key).not.toBe(translate("en", key));
    }
  });

  it("keeps the blocked viewer a distinct statement, not a rewording of one", () => {
    // The block is the viewer's own decision, so it is the only entry named when
    // the listing itself has no reason to state.
    expect(LISTING_BLOCKED_STATE_KEYS.labelKey).toBe("listing.detail.dock.blocked");
    expect(LISTING_BLOCKED_STATE_KEYS.bodyKey).toBe("listing.detail.blockedSeller");
    expect(en(LISTING_BLOCKED_STATE_KEYS)?.label).toBe("Blocked");
    expect(en(LISTING_BLOCKED_STATE_KEYS)?.subtitle).toBe("You blocked this seller");

    // A surface choosing an icon or a treatment compares this key. Comparing the
    // rendered words would make the interface change with the reader's language.
    for (const over of cases) {
      const keys = listingStateCopyKeys(listingCapabilities(row({ ...over }), VIEWER))!;
      expect(keys.labelKey).not.toBe(LISTING_BLOCKED_STATE_KEYS.labelKey);
    }
  });
});
