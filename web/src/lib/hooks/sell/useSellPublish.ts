'use client';

/**
 * useSellPublish — handles validation, preview toggle, and the atomic publish
 * pipeline for listing creation and editing (both live API and fixture modes).
 */

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import type { Listing, ListingCondition, User } from '@/lib/contracts/domain';
import type { SignupAction } from '@/components/auth/SignupWall';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import * as listingsService from '@/lib/api/services/listings';
import { invalidateListingSurfaces } from '@/lib/queryFamilies';
import { scrollElementTo } from '@/lib/lenis';
import { recordListing, updateListing } from '@/lib/data/fixtures-commerce';
import {
  buildWebShippingOptions,
  composeDescriptionWithTags,
  DESCRIPTION_MIN,
  isSizeRequiredCategory,
  parseMinOfferPct,
  parsePriceInput,
  parseShippingCostMinor,
  type SellDraft,
  type SellErrors,
} from '@/components/sell/constants';
import type { ResolvedMedia } from './useSellMediaUpload';

/** Error key → the field to focus when validation fails. Order is the
 *  composer order so the first blocker scrolls first. */
export const ERROR_FIELD_IDS: Record<string, string> = {
  photos: 'sell-photos',
  title: 'sell-field-title',
  category: 'sell-field-category',
  condition: 'sell-field-condition',
  size: 'sell-field-size',
  description: 'sell-field-description',
  price: 'sell-field-price',
  originalPrice: 'sell-field-original-price',
  minOfferPct: 'sell-field-min-offer',
};

interface UseSellPublishOptions {
  draft: SellDraft;
  editing: Listing | null;
  user: User | null;
  seller: User;
  requireAuth: (action: SignupAction) => boolean;
  ensureMediaUpload: (url: string) => Promise<ResolvedMedia>;
  committedRef: React.MutableRefObject<Set<string>>;
  clearPersistedDraft: () => void;
  /**
   * Server-draft recovery linkage — the listings row created as
   * `status: 'draft'` on the first publish attempt (native recovery
   * context parity). On retry/resume the row is PATCHed to 'active'
   * rather than recreated; persistence writes it onto the stored draft.
   */
  serverListingIdRef?: React.MutableRefObject<string | null>;
  /**
   * Persists the draft immediately (the persistence hook's flushDraft).
   * Called when a publish fails after the draft row exists server-side,
   * so the linkage lands on the localStorage snapshot without waiting
   * for the debounced autosave.
   */
  persistDraftNow?: () => void;
  errors: SellErrors;
  setErrors: React.Dispatch<React.SetStateAction<SellErrors>>;
}

export function useSellPublish({
  draft,
  editing,
  user,
  seller,
  requireAuth,
  ensureMediaUpload,
  committedRef,
  clearPersistedDraft,
  serverListingIdRef,
  persistDraftNow,
  setErrors,
}: UseSellPublishOptions) {
  const qc = useQueryClient();
  const router = useRouter();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishedListing, setPublishedListing] = useState<Listing | null>(null);

  /** A confirmed publish rewrites listing truth on every surface that
   *  carries it — the browse/search grids, the PDP detail (edits), the
   *  member's closet, the seller's inventory and the id-resolution
   *  caches — plus the seller-hub aggregates under 'seller'. Without
   *  this the success screen linked to stale reads until staleTime. */
  const invalidatePublishedReads = () => {
    invalidateListingSurfaces(qc);
    void qc.invalidateQueries({ queryKey: ['seller'] });
  };

  /** The listing id minted for this publish attempt — stable across
   *  retries so a replayed create is a byte-identical idempotent upsert,
   *  never a duplicate listing. Re-armed on every fresh compose. */
  const publishIdRef = useRef<string | null>(null);

  const validate = (): SellErrors => {
    const e: SellErrors = {};
    if (!draft.photos.length) e.photos = 'Add at least one photo';
    const title = draft.title.trim();
    if (!title) e.title = 'Add a title for your item';
    else if (title.length < 3) e.title = 'Give the title at least 3 characters';
    if (!draft.category) e.category = 'Choose a category';
    if (!draft.condition) e.condition = 'Choose a condition';
    if (isSizeRequiredCategory(draft.category, draft.subcategory) && !draft.size) {
      e.size = 'Choose a size';
    }
    if (draft.description.trim().length < DESCRIPTION_MIN) {
      e.description = `Describe the item — at least ${DESCRIPTION_MIN} characters`;
    }
    const price = parsePriceInput(draft.price);
    if (price == null) e.price = 'Set a price';
    else if (price < 1) e.price = 'Minimum price is £1';
    else if (price > 50_000) e.price = 'Maximum price is £50,000';

    const originalPrice = parsePriceInput(draft.originalPrice);
    if (draft.originalPrice.trim() !== '') {
      if (originalPrice == null) {
        e.originalPrice = 'Enter a valid original price';
      } else if (price != null && originalPrice <= price) {
        e.originalPrice =
          'Original price should be higher than your price — it shows as the "was" price';
      }
    }

    // Offer floor — the backend contract is an integer 0–100; the input
    // strips non-digits but 3 chars still allow >100, so it gates here
    // (native parseMinOfferPct, same error copy).
    if (!parseMinOfferPct(draft.minOfferPct).ok) {
      e.minOfferPct = 'Enter a whole number between 0 and 100.';
    }
    return e;
  };

  const openPreview = () => {
    if (!requireAuth('create_listing')) return;
    setPreviewOpen(true);
    window.scrollTo({ top: 0 });
  };

  const closePreview = () => {
    setPreviewOpen(false);
    window.scrollTo({ top: 0 });
  };

  const publish = () => {
    if (!requireAuth('create_listing')) return;
    const next = validate();
    setErrors(next);
    const firstError = Object.keys(ERROR_FIELD_IDS).find((k) => next[k as keyof SellErrors]);
    if (firstError) {
      const id = ERROR_FIELD_IDS[firstError];
      if (previewOpen) {
        setPreviewOpen(false);
        window.setTimeout(() => {
          const el = document.getElementById(id);
          if (el) scrollElementTo(el, 'center');
        }, 60);
      } else {
        const el = document.getElementById(id);
        if (el) scrollElementTo(el, 'center');
      }
      return;
    }

    const condition = draft.condition as ListingCondition;
    setPublishing(true);
    setPublishError(null);

    if (DATA_MODE === 'live') {
      void (async () => {
        try {
          const resolved = await Promise.all(draft.photos.map(ensureMediaUpload));
          const missingVerification = resolved.find(
            (m) => !m.alreadyAttached && !m.finalizationId,
          );
          if (missingVerification) {
            throw new Error(
              'One media item could not be verified — remove it and try again.',
            );
          }

          const originalPrice = parsePriceInput(draft.originalPrice);
          // Offer floor — validated as an integer 0–100 upstream; '' is
          // null on the wire (no floor), same as native's buildServerPatch.
          const floorPct = parseMinOfferPct(draft.minOfferPct);
          const fields = {
            title: draft.title.trim(),
            // Discovery tags remain description hashtags for compatibility.
            // Seller-declared sustainability choices use their own field and
            // do not claim a platform-verified grade.
            description: composeDescriptionWithTags(draft.description.trim(), draft.tags),
            sustainabilityTags:[...draft.sustainabilityTags],
            priceGbp: parsePriceInput(draft.price) ?? 0,
            originalPriceGbp: originalPrice != null && originalPrice > 0 ? originalPrice : undefined,
            category: draft.category,
            brand: draft.brand.trim() || undefined,
            size: draft.size || undefined,
            condition,
            shippingMethod: draft.shippingMethod || undefined,
            shippingPayer: draft.shippingPayer || undefined,
            // Structured shipping contract (mobile's grammar, web mirror in
            // sellDraftTransform) — carries the local-pickup declaration on
            // seller-pays listings; undefined when the composer cannot build
            // one honestly, and JSON.stringify drops it from the wire.
            shippingOptions: buildWebShippingOptions(draft),
            // Seller-declared postage cost (migration 424) — integer pence
            // or null (undeclared). Seller-stated; checkout stays authoritative.
            shippingCostMinor: parseShippingCostMinor(draft.shippingCostText),
            minOfferPct: floorPct.ok ? floorPct.value : null,
            acceptsOffers: draft.acceptsOffers,
            // Declared colour/material (migration 419/413 vocabulary) — the
            // attributes map the write path validates and the facet engine
            // counts. Only declared values ride; an empty field declares
            // nothing (never a fabricated empty string).
            ...(draft.colour.trim() || draft.material.trim()
              ? {
                  attributes: {
                    ...(draft.colour.trim() ? { colour: draft.colour.trim() } : {}),
                    ...(draft.material.trim() ? { material: draft.material.trim() } : {}),
                  },
                }
              : {}),
          };

          const attachMedia = async (listingId: string) => {
            for (let i = 0; i < resolved.length; i++) {
              const m = resolved[i];
              if (!m.finalizationId || m.alreadyAttached) continue;
              await listingsService.attachListingImage({
                id: `${listingId}_att_${i}`,
                listingId,
                imageUrl: m.publicUrl,
                sortOrder: i,
                mediaType: m.kind,
                finalizationId: m.finalizationId,
                mediaWidth: m.width ?? undefined,
                mediaHeight: m.height ?? undefined,
                posterUrl: m.posterUrl ?? null,
                blurhash: m.blurhash ?? null,
              });
            }
          };

          let publishedId: string;
          let publishedStatus: string | undefined;
          let publishedUpdatedAt: string | undefined;

          if (editing) {
            await attachMedia(editing.id);
            const cover = resolved.find(
              (m) => m.kind === 'image' && m.finalizationId && !m.alreadyAttached,
            );
            // Stale-contract guard: when the composer can no longer build a
            // structured contract for the current choices (e.g. the seller
            // switched a previously seller-pays listing to buyer-pays — this
            // composer cannot state the 'calculated' estimate the schema
            // requires), an EXISTING web-shaped 'free' contract must be
            // cleared, not left behind contradicting the new shipping_payer
            // (and its stale localPickup still rendering on the PDP).
            // Contracts the web composer never authored (mobile's
            // 'calculated'/'flat' shapes) are left untouched — destroying a
            // truthful declaration this flow cannot restate is worse than
            // the staleness.
            const existingContract = editing.shippingOptions as
              | { mode?: unknown }
              | null
              | undefined;
            const clearsStaleWebContract =
              fields.shippingOptions === undefined
              && existingContract != null
              && existingContract.mode === 'free';
            const patch: listingsService.ListingPatchInput = {
              ...fields,
              ...(clearsStaleWebContract ? { shippingOptions: null } : {}),
              ...(cover
                ? { imageUrl: cover.publicUrl, coverFinalizationId: cover.finalizationId }
                : {}),
              ...(editing.status === 'draft' ? { status: 'active' } : {}),
              expectedUpdatedAt: editing.updatedAt,
            };
            const res = await listingsService.patchListing(editing.id, patch);
            publishedId = res.listingId;
            publishedStatus = res.status;
            publishedUpdatedAt = res.updatedAt;
          } else {
            const sellerId = user?.id;
            if (!sellerId) throw new Error('Sign in to publish this listing.');

            // Draft-first create: the row lands as `status: 'draft'` (the
            // backend's documented draft path — creates bypass activation
            // completeness), media attaches while it's still private, and
            // the activation PATCH flips it 'active' so the publish gate
            // (risk hold, validation) is the single source of truth — the
            // same shape the native pipeline runs for a resumed draft. A
            // publish interrupted after the create leaves a resumable
            // server draft; the linkage rides the localStorage record via
            // serverListingIdRef so a retry PATCHes the same row instead
            // of minting a twin.
            let listingId = serverListingIdRef?.current ?? null;
            const resumedServerDraft = listingId != null;
            if (!listingId) {
              const cover = resolved.find((m) => m.kind === 'image');
              if (!cover?.publicUrl || !cover.finalizationId) {
                throw new Error(
                  'Add a photo for the cover — a video can’t be the listing cover.',
                );
              }
              publishIdRef.current ??= crypto.randomUUID();
              const created = await listingsService.createListing({
                id: publishIdRef.current,
                sellerId,
                ...fields,
                subcategory: draft.subcategory || undefined,
                imageUrl: cover.publicUrl,
                coverFinalizationId: cover.finalizationId,
                status: 'draft',
              });
              listingId = created.listingId;
              if (serverListingIdRef) serverListingIdRef.current = listingId;
            }

            // Attachment ids are positional upserts — a retry re-drives
            // the same rows rather than duplicating media.
            await attachMedia(listingId);

            const resumedCover = resumedServerDraft
              ? resolved.find((m) => m.kind === 'image' && m.finalizationId)
              : undefined;
            const activation = await listingsService.patchListing(listingId, {
              ...fields,
              ...(resumedCover
                ? {
                    imageUrl: resumedCover.publicUrl,
                    coverFinalizationId: resumedCover.finalizationId,
                  }
                : {}),
              status: 'active',
            });
            publishedId = activation.listingId;
            publishedStatus = activation.status;
            publishedUpdatedAt = activation.updatedAt;
          }

          draft.photos.forEach((url) => committedRef.current.add(url));
          clearPersistedDraft();

          const published: Listing = editing
            ? {
                ...editing,
                title: fields.title,
                brand: fields.brand ?? null,
                size: fields.size ?? null,
                condition: fields.condition as Listing['condition'],
                price: fields.priceGbp,
                originalPrice: fields.originalPriceGbp,
                description: fields.description,
                category: fields.category,
                status: (publishedStatus as Listing['status']) ?? editing.status,
                updatedAt: publishedUpdatedAt ?? editing.updatedAt,
                openToOffers: fields.acceptsOffers,
                minOfferPct: fields.minOfferPct,
              }
            : {
                id: publishedId,
                title: fields.title,
                brand: fields.brand ?? null,
                size: fields.size ?? null,
                condition: fields.condition as Listing['condition'],
                price: fields.priceGbp,
                originalPrice: fields.originalPriceGbp,
                images: resolved.map((m) =>
                  m.kind === 'video' ? (m.posterUrl ?? m.publicUrl) : m.publicUrl,
                ),
                media: resolved.map((m) => ({
                  kind: m.kind,
                  uri: m.publicUrl,
                  poster: m.posterUrl ?? null,
                  width: m.width ?? null,
                  height: m.height ?? null,
                  blurhash: m.blurhash ?? null,
                })),
                likes: 0,
                sellerId: seller.id,
                category: fields.category,
                subcategory: draft.subcategory || null,
                description: fields.description,
                createdAt: new Date().toISOString(),
                status: (publishedStatus as Listing['status']) ?? 'active',
                shippingMethod: fields.shippingMethod ?? null,
                shippingPayer: fields.shippingPayer ?? null,
                shippingCostMinor: fields.shippingCostMinor,
                openToOffers: fields.acceptsOffers,
                minOfferPct: fields.minOfferPct,
                sustainabilityTags:[...draft.sustainabilityTags],
              };

          publishIdRef.current = null;
          if (serverListingIdRef) serverListingIdRef.current = null;
          invalidatePublishedReads();

          // Auction / Co-Own — the dedicated create flows own the format
          // setup, so publish hands off once the item is listed (native:
          // publish → navigate to CreateAuction / CreateCoOwn).
          if (!editing && draft.listingMode !== 'sell_now') {
            router.push(
              draft.listingMode === 'auction'
                ? '/auctions/create'
                : '/co-own/create',
            );
            return;
          }

          setPublishedListing(published);
          setPreviewOpen(false);
          window.scrollTo({ top: 0 });
        } catch (error) {
          const parsed = parseApiError(
            error,
            'Could not publish — try again.',
          );
          // A draft-first row already exists server-side — persist the
          // linkage onto the localStorage draft now so this session's
          // retry and the next session's resume both publish over the
          // same row instead of minting a twin.
          const hasServerDraft = Boolean(serverListingIdRef?.current);
          if (hasServerDraft) persistDraftNow?.();
          setPublishError(
            hasServerDraft
              ? `${parsed.isNetworkError ? 'Could not publish — check your connection.' : parsed.message} Your listing is saved as a draft — resume it to finish publishing.`
              : parsed.isNetworkError
                ? 'Could not publish — check your connection and try again.'
                : parsed.message,
          );
        } finally {
          setPublishing(false);
        }
      })();
      return;
    }

    // Fixture publish
    window.setTimeout(() => {
      draft.photos.forEach((url) => committedRef.current.add(url));
      const input = {
        title: draft.title.trim(),
        brand: draft.brand.trim() || null,
        size: draft.size || null,
        condition,
        price: parsePriceInput(draft.price) ?? 0,
        images: draft.photos,
        category: draft.category,
        subcategory: draft.subcategory || null,
        description: draft.description.trim(),
        tags: draft.tags,
        sustainabilityTags:[...draft.sustainabilityTags],
      };
      const listing = editing
        ? updateListing(editing.id, input)
        : recordListing(input, seller);
      if (!listing) {
        setPublishing(false);
        return;
      }
      listing.shippingMethod = draft.shippingMethod || null;
      listing.shippingPayer = draft.shippingPayer || null;
      listing.shippingCostMinor = parseShippingCostMinor(draft.shippingCostText);
      // Declared local pickup (mobile sell-sheet parity) — the fixture
      // listing carries the same derived fact the wire path persists.
      listing.localPickup = draft.localPickup === true;
      listing.originalPrice = parsePriceInput(draft.originalPrice) ?? undefined;
      listing.openToOffers = draft.acceptsOffers;
      listing.minOfferPct = draft.minOfferPct.trim() === '' ? null : Number(draft.minOfferPct);
      listing.sustainabilityTags=draft.sustainabilityTags.length?[...draft.sustainabilityTags]:[];
      clearPersistedDraft();
      invalidatePublishedReads();
      // Same publish-then-hand-off as live mode — the dedicated create
      // flow owns the format setup after the item exists.
      if (!editing && draft.listingMode !== 'sell_now') {
        setPublishing(false);
        router.push(
          draft.listingMode === 'auction' ? '/auctions/create' : '/co-own/create',
        );
        return;
      }
      setPublishedListing(listing);
      setPreviewOpen(false);
      setPublishing(false);
      window.scrollTo({ top: 0 });
    }, 700);
  };

  const resetPublishState = () => {
    publishIdRef.current = null;
    if (serverListingIdRef) serverListingIdRef.current = null;
    setPublishedListing(null);
    setPublishError(null);
  };

  return {
    previewOpen,
    setPreviewOpen,
    openPreview,
    closePreview,
    publishing,
    publishError,
    publishedListing,
    publishIdRef,
    publish,
    resetPublishState,
    validate,
  };
}
