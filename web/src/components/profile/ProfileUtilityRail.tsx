'use client';

/**
 * ProfileUtilityRail — the owner profile's marketplace shortcuts (mobile
 * ProfileUtilityRail grammar): a quiet tile row between hairlines — icon,
 * label, and an optional value line when the tile carries real data.
 * Destinations are the surfaces the member actually owns; a tile that has
 * nothing to count never fabricates a value.
 */

import Link from 'next/link';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { useCoOwnPositions } from '@/lib/hooks/coown-queries';

interface UtilityTile {
  icon: AppIconName;
  label: string;
  href: string;
  value?: string;
}

export function ProfileUtilityRail() {
  // The portfolio count is a real read — live mode hits the positions
  // endpoint, fixture mode the persisted holdings. Zero holdings renders a
  // plain tile, never "0 assets".
  const positions = useCoOwnPositions();
  const holdings = positions.data?.length ?? 0;

  const tiles: UtilityTile[] = [
    { icon: 'store', label: 'Seller Hub', href: '/seller-hub' },
    { icon: 'auction', label: 'My auctions', href: '/auctions/my-bids' },
    {
      icon: 'layers',
      label: 'Co-Own',
      href: '/co-own/portfolio',
      value: holdings > 0 ? `${holdings} ${holdings === 1 ? 'asset' : 'assets'}` : undefined,
    },
  ];

  return (
    <nav aria-label="Marketplace shortcuts" className="mt-6 border-y border-border-subtle">
      <div className="no-scrollbar flex gap-1 overflow-x-auto px-3 sm:px-5">
        {tiles.map((tile) => (
          <Link
            key={tile.label}
            href={tile.href}
            className="pressable flex w-28 shrink-0 flex-col items-center gap-1 rounded-sm py-3.5"
          >
            <Icon
              name={tile.icon}
              size={20}
              className={tile.value ? 'text-brand' : 'text-text-primary'}
            />
            <span className="text-meta font-semibold text-text-primary">{tile.label}</span>
            {/* Fixed-height value line — the row's tiles stay baseline-
                aligned whether or not this tile carries data. */}
            <span
              className={`text-meta ${
                tile.value ? 'font-semibold text-brand' : 'text-transparent'
              }`}
              aria-hidden={tile.value ? undefined : true}
            >
              {tile.value ?? '—'}
            </span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
