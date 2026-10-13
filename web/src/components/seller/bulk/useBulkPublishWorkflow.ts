'use client';

/**
 * useBulkPublishWorkflow — the /seller-hub/bulk publish orchestration.
 * Owns the draft batch (save/remove/validate) and the sequential
 * publish run: each ready row publishes through the single-item path —
 * live mode stages blob photos through the presign → finalize upload
 * pipeline, creates the listing, then attaches the media; fixture mode
 * commits to MY_LISTINGS so the shelf, PDP and management surfaces all
 * resolve the new rows. The run is item-by-item with per-row progress —
 * a partial batch is a truthful outcome, never silently rolled back.
 * Matches the sibling workflow-hook pattern (useSellerListingsWorkflow)
 * so the page stays an orchestrator.
 */

import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';
import * as listingsService from '@/lib/api/services/listings';
import { uploadImageFile } from '@/lib/api/services/uploads';
import { recordListing } from '@/lib/data/fixtures-commerce';
import { CURRENT_USER, MY_LISTINGS } from '@/lib/data/fixtures';
import type { Listing, ListingCondition } from '@/lib/contracts/domain';
import { validateBulkDraft, type BulkDraftItem } from './bulkListingModel';

const tick = (ms = 380) => new Promise((r) => setTimeout(r, ms));

export function useBulkPublishWorkflow() {
  const qc = useQueryClient();
  const { show } = useToast();
  const { user } = useSession();
  const seller = user ?? CURRENT_USER;
  const { requireAuth, wall } = useSignupWall();

  const [items, setItems] = useState<BulkDraftItem[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const readyCount = useMemo(
    () => items.filter((i) => i.status === 'ready').length,
    [items],
  );
  const publishedCount = useMemo(
    () => items.filter((i) => i.status === 'published').length,
    [items],
  );

  const saveDraft = (draft: BulkDraftItem) => {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.tempId === draft.tempId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = draft;
        return next;
      }
      return [...prev, draft];
    });
  };

  const removeDraft = (item: BulkDraftItem) =>
    setItems((prev) => prev.filter((i) => i.tempId !== item.tempId));

  /** Clear all — unpublished rows are discarded; published listings stay
   *  on the shelf, and the stale run progress signs off with them. */
  const clearUnpublished = () => {
    setItems((prev) => prev.filter((i) => i.status === 'published'));
    setProgress(null);
  };

  const validateAll = () => {
    const validated = items.map((it) => {
      const r = validateBulkDraft(it);
      return { ...it, status: (r.valid ? 'ready' : 'error') as BulkDraftItem['status'], errors: r.errors };
    });
    setItems(validated);
    const ready = validated.filter((i) => i.status === 'ready').length;
    show(
      ready === validated.length
        ? `All ${ready} item${ready === 1 ? '' : 's'} ready to publish`
        : `${ready} ready · ${validated.length - ready} need${validated.length - ready === 1 ? 's' : ''} attention`,
      ready ? 'success' : 'info',
    );
  };

  /** One publish path — live POSTs /listings per row (blob photos upload
   *  through the presign flow first); fixture commits to MY_LISTINGS so the
   *  shelf, PDP and management surfaces all resolve the new rows. */
  const publishOne = async (item: BulkDraftItem): Promise<string> => {
    if (DATA_MODE === 'live' && user) {
      // The verified upload pipeline — each staged photo presigns, PUTs
      // and finalizes; remote URIs can't be re-verified here, so they're
      // not sent (bulk drafts only stage local file picks anyway).
      const uploads: { publicUrl: string; finalizationId: string; kind: 'image' | 'video' }[] = [];
      for (const photo of item.images) {
        if (!photo.startsWith('blob:')) continue;
        const blob = await (await fetch(photo)).blob();
        const contentType = blob.type || 'image/jpeg';
        const file = new File([blob], `photo-${uploads.length}.jpg`, {
          type: contentType,
        });
        const media = await uploadImageFile(file, 'listing');
        uploads.push({
          publicUrl: media.publicUrl,
          finalizationId: media.finalizationId,
          kind: media.mediaKind === 'video' ? 'video' : 'image',
        });
      }
      const cover = uploads.find((u) => u.kind === 'image');
      if (!cover) {
        throw new Error('A verified cover photo is required to publish.');
      }
      // tempId is the draft row's stable identity — reusing it as the
      // listing id makes a retried row an idempotent upsert, never a
      // duplicate listing.
      const { listingId, status } = await listingsService.createListing({
        id: item.tempId,
        sellerId: user.id,
        title: item.title.trim(),
        description: item.description.trim(),
        priceGbp: item.price,
        category: item.category,
        brand: item.brand.trim() || undefined,
        size: item.size.trim() || undefined,
        condition: item.condition,
        imageUrl: cover.publicUrl,
        coverFinalizationId: cover.finalizationId,
        status: 'active',
      });
      // Media writes only land on draft/active rows — a gate-held listing
      // keeps its cover and reports its held status truthfully.
      if (status !== 'risk_pending') {
        for (let i = 0; i < uploads.length; i++) {
          await listingsService.attachListingImage({
            id: `${listingId}_att_${i}`,
            listingId,
            imageUrl: uploads[i].publicUrl,
            sortOrder: i,
            mediaType: uploads[i].kind,
            finalizationId: uploads[i].finalizationId,
          });
        }
      }
      return listingId;
    }
    await tick();
    const listing: Listing = recordListing(
      {
        title: item.title.trim(),
        brand: item.brand.trim() || null,
        size: item.size.trim() || null,
        condition: item.condition as ListingCondition,
        price: item.price,
        images: [...item.images],
        category: item.category,
        subcategory: null,
        description: item.description.trim(),
      },
      seller,
    );
    return listing.id;
  };

  const publishAll = async () => {
    if (!requireAuth('create_listing')) return;
    // Validation is the gate — the button offers "Publish ready", but a
    // stale 'ready' badge after an edit is re-earned here before a single
    // item is committed.
    const validated = items.map((it) => {
      if (it.status === 'published' || it.status === 'publishing') return it;
      const r = validateBulkDraft(it);
      return { ...it, status: (r.valid ? 'ready' : 'error') as BulkDraftItem['status'], errors: r.errors };
    });
    setItems(validated);
    const queue = validated.filter((i) => i.status === 'ready');
    if (!queue.length) {
      show('Nothing is ready to publish yet', 'info');
      return;
    }

    setPublishing(true);
    setProgress({ done: 0, total: queue.length });
    let succeeded = 0;
    let failed = 0;
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i]!;
      setItems((prev) =>
        prev.map((it) => (it.tempId === item.tempId ? { ...it, status: 'publishing' } : it)),
      );
      try {
        const listingId = await publishOne(item);
        succeeded += 1;
        setItems((prev) =>
          prev.map((it) =>
            it.tempId === item.tempId
              ? { ...it, status: 'published', listingId, errors: [] }
              : it,
          ),
        );
      } catch (err) {
        failed += 1;
        setItems((prev) =>
          prev.map((it) =>
            it.tempId === item.tempId
              ? {
                  ...it,
                  status: 'failed',
                  publishError:
                    err instanceof Error && err.message
                      ? err.message
                      : 'Could not publish — try again',
                }
              : it,
          ),
        );
      }
      setProgress({ done: i + 1, total: queue.length });
    }
    setPublishing(false);
    // Fixture commits are in-place — refresh readers (same posture as the
    // batch command's settled handler).
    qc.setQueryData(['my-listings'], [...MY_LISTINGS]);
    void qc.invalidateQueries({ queryKey: ['my-listings'] });
    void qc.invalidateQueries({ queryKey: ['seller'] });
    show(
      failed
        ? `Published ${succeeded} · ${failed} failed — fix and retry`
        : `Published ${succeeded} item${succeeded === 1 ? '' : 's'}`,
      failed ? 'info' : 'success',
    );
  };

  return {
    items,
    saveDraft,
    removeDraft,
    clearUnpublished,
    validateAll,
    publishAll,
    publishing,
    progress,
    readyCount,
    publishedCount,
    wall,
  };
}
