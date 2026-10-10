'use client';

import Link from 'next/link';
import { Avatar } from '@/components/ui/Avatar';
import { IconButton } from '@/components/ui/IconButton';
import { Icon } from '@/components/ui/Icon';
import type { User } from '@/lib/contracts/domain';

interface AuctionIdentityProps {
  title: string;
  seller:
    | (Pick<User, 'username' | 'isVerified'> & {
        avatar: string | null;
        rating: number | null;
        reviewCount: number | null;
      })
    | null;
  isSeller: boolean;
  messagePending: boolean;
  onBack: () => void;
  onMessage: () => void;
  onShare: () => void;
}

export function AuctionIdentity({
  title,
  seller,
  isSeller,
  messagePending,
  onBack,
  onMessage,
  onShare,
}: AuctionIdentityProps) {
  return (
    <header className="px-4 pt-4 sm:px-6 lg:pt-6">
      <div className="mb-3 lg:hidden">
        <IconButton
          name="back"
          aria-label="Back to auctions"
          onClick={onBack}
          className="-ml-2"
        />
      </div>

      {/* Title + seller */}
      <h1 className="text-screen-title text-text-primary">{title}</h1>
      {seller ? (
        <div className="mt-3 flex items-center gap-2">
          <Link
            href={`/u/${seller.username}`}
            className="pressable flex min-w-0 items-center gap-2.5"
          >
            <Avatar src={seller.avatar} name={seller.username} size={40} />
            <span className="flex flex-col">
              <span className="flex items-center gap-1 text-body font-semibold text-text-primary">
                <span className="clamp-1">@{seller.username}</span>
                {seller.isVerified ? (
                  <Icon name="verified" size={14} className="text-commerce-trust" />
                ) : null}
              </span>
              <span className="tnum text-meta text-text-muted">
                {seller.rating != null ? `${seller.rating} · ` : ''}
                {seller.reviewCount != null ? `${seller.reviewCount} reviews` : 'Seller'}
              </span>
            </span>
          </Link>
          {/* Contact + share — quiet text/icon grammar beside the
              seller row; the message verb is account-bound (the
              wall gates guests), share works for everyone. */}
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {!isSeller ? (
              <button
                type="button"
                onClick={onMessage}
                disabled={messagePending}
                className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-sm px-2 text-caption font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50"
              >
                <Icon name="chat" size={16} />
                Message seller
              </button>
            ) : null}
            <IconButton
              name="share"
              size={18}
              aria-label="Share this auction"
              onClick={onShare}
              className="-mr-2"
            />
          </span>
        </div>
      ) : null}
    </header>
  );
}
