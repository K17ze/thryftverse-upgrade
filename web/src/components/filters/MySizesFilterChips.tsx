'use client';

/**
 * MySizesFilterChips — the buyer's declared sizes (migration 426, /me/sizes)
 * as one-tap chips above the size facet in the filter sheet. eBay
 * MySizesActivity grammar (OBSERVED via REA): the profile exists so the
 * buyer never retypes their sizes into a filter.
 *
 * Fail-closed and quiet: renders nothing for guests, fixture sessions, an
 * empty profile, or a failed read — the facet below works regardless, so a
 * missing profile is absence of a convenience, never a broken control.
 */

import { useQuery } from '@tanstack/react-query';
import { Chip } from '@/components/ui/Chip';
import { DATA_MODE } from '@/lib/api/client';
import { useSession } from '@/lib/session/SessionProvider';
import * as usersService from '@/lib/api/services/users';

interface MySizesFilterChipsProps {
  /** The sheet's open state — the profile is only read while it can be used. */
  active: boolean;
  selected: string[];
  onToggle: (label: string) => void;
}

export function MySizesFilterChips({ active, selected, onToggle }: MySizesFilterChipsProps) {
  const { isGuest, sessionLoading } = useSession();
  const eligible = DATA_MODE === 'live' && !isGuest && !sessionLoading;

  const sizesQuery = useQuery({
    queryKey: ['me', 'sizes'],
    queryFn: ({ signal }) => usersService.fetchMySizes(signal),
    enabled: eligible && active,
    staleTime: 60_000,
  });

  const sizes = sizesQuery.data ?? [];
  if (!eligible || sizes.length === 0) return null;

  return (
    <div className="mb-2">
      <span className="text-meta text-text-muted">Your sizes</span>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {sizes.map((size) => {
          const on = selected.includes(size.sizeLabel);
          return (
            <Chip key={size.id} selected={on} onClick={() => onToggle(size.sizeLabel)}>
              {size.sizeLabel}
            </Chip>
          );
        })}
      </div>
    </div>
  );
}