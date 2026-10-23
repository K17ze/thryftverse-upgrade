'use client';

/**
 * ChatListingContext — flat header strip for the item under discussion in
 * marketplace conversations: thumbnail, price, sold state, PDP link. Canvas
 * + hairline, not a card — it is a context line, not an object in the stream.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { SellerStandingLine } from '@/components/ui/SellerStandingLine';
import { formatPrice } from '@/lib/utils/format';

interface ListingContextData {
  id: string;
  title: string;
  price: number;
  image?: string;
  isSold?: boolean;
  /** The listing owner's published standing, from the server's own reading of their reviews. */
  sellerRating?: number | null;
  sellerReviewCount?: number;
}

interface ChatListingContextProps {
  listing?: ListingContextData | null;
}

export function ChatListingContext({ listing }: ChatListingContextProps) {
  if (!listing) return null;

  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-border-subtle px-3 py-2.5 md:px-4">
      {listing.image ? (
        <AppImage
          src={listing.image}
          alt={listing.title}
          sizes="44px"
          className="h-11 w-11 shrink-0 rounded-md"
          fallbackIcon="bag"
        />
      ) : null}
      <div className="min-w-0 flex-1">
        <p className="clamp-1 text-body font-medium text-text-primary">
          {listing.title}
        </p>
        <p className="mt-0.5 flex items-center gap-2 text-body font-semibold text-text-primary">
          <span className="tnum">{formatPrice(listing.price)}</span>
          {listing.isSold ? (
            <span className="text-caption font-semibold text-text-muted">Sold</span>
          ) : null}
        </p>
        {/* The item this thread is about has an owner, and the reader deciding whether to trade
            with them should be able to see what that record says without leaving the thread. The
            strip stated the item and nothing about the person. This is where a marketplace card
            carries trust (§36.3: search card → PDP → checkout), and it is why eBay's chat
            surface puts it on `MemberConversation.itemCard` rather than in `TitleBar`. */}
        <SellerStandingLine
          facts={{
            rating: listing.sellerRating,
            reviewCount: listing.sellerReviewCount,
          }}
        />
      </div>
      <Link
        href={`/item/${listing.id}`}
        className="pressable inline-flex shrink-0 items-center gap-1 text-body font-semibold text-text-primary"
      >
        View
        <Icon name="forward" size={14} />
      </Link>
    </div>
  );
}
