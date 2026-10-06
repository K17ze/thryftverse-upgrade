'use client';

/**
 * SellPreviewCard — the listing as it will appear in the feed.
 * Renders the real TileMetadata on the draft's preview projection so the
 * mock can never drift from the shipped tile grammar. The seller row
 * belongs to the PDP, not the tile — the preview stays honest about that.
 */

import type { User } from '@/lib/contracts/domain';
import { mapListingToDiscoverySummary } from '@/lib/contracts/domain';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { TileMetadata } from '@/components/cards/TileMetadata';
import { draftToPreviewListing } from './model/sellDraftTransform';
import { parsePriceInput, type SellDraft } from './constants';

interface SellPreviewCardProps {
  draft: SellDraft;
  seller: User;
  /** Staged-media lookup — a video slot's tile shows its poster still. */
  mediaOf?: (src: string) => { kind?: 'image' | 'video'; poster?: string | null } | undefined;
}

export function SellPreviewCard({ draft, seller, mediaOf }: SellPreviewCardProps) {
  const summary = mapListingToDiscoverySummary(
    draftToPreviewListing(draft, seller, mediaOf),
  );
  // The PDP projection fills a £0 placeholder so the buy panel has a
  // number — the tile must not (a zero price reads as a real ask).
  if (parsePriceInput(draft.price) == null) summary.price = null;

  return (
    <article className="w-full max-w-75">
      <div className="relative overflow-hidden rounded-lg bg-surface-alt">
        <AppImage
          src={summary.images[0] ?? null}
          alt={summary.title}
          className="aspect-portrait"
          sizes="300px"
          fallbackIcon="image"
        />
        {/* Static heart — marks where the save control sits on the real
            tile; decorative here, so it's hidden from assistive tech. */}
        <span
          aria-hidden
          className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center"
        >
          <Icon name="heart" size={20} className="text-scrim-text-primary drop-scrim" />
        </span>
      </div>
      <TileMetadata item={summary} />
    </article>
  );
}
