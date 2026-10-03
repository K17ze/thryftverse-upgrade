'use client';

/**
 * ProfileCompletionNudge — the owner profile's quiet "finish the basics"
 * row (mobile CompletionGrowthPanel grammar flattened to a single line).
 * The first honest gap wins: photo → cover → first listing. Each gap
 * deep-links to the surface that fixes it; dismissal persists per-gap on
 * this device so a dismissed nudge stays down and the next one steps up.
 * A complete profile renders nothing.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { isUsableUri } from '@/lib/utils/media';
import type { User } from '@/lib/contracts/domain';

type NudgeKey = 'avatar' | 'cover' | 'listings';
const STORAGE_KEY = 'thryftverse.web.profile-nudges';

const NUDGE_COPY: Record<
  NudgeKey,
  { icon: AppIconName; text: string; cta: string; href: string }
> = {
  avatar: {
    icon: 'camera',
    text: 'Add a photo so members recognise you.',
    cta: 'Add photo',
    href: '/profile/edit?focus=avatar',
  },
  cover: {
    icon: 'image',
    text: 'Your shop has no cover yet.',
    cta: 'Add a cover',
    href: '/profile/edit?focus=cover',
  },
  listings: {
    icon: 'bag',
    text: 'Nothing for sale yet.',
    cta: 'List your first item',
    href: '/sell',
  },
};

function readDismissed(): NudgeKey[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((k): k is NudgeKey => k in NUDGE_COPY);
  } catch {
    return [];
  }
}

export function ProfileCompletionNudge({
  user,
  listingCount,
  listingsLoading,
}: {
  user: User;
  /** Live listing count — the "first item" gap only fires once the read
   *  settles; a loading closet never flashes a false nudge. */
  listingCount: number;
  listingsLoading: boolean;
}) {
  // null = not yet hydrated from localStorage — render nothing rather
  //  than a flash of the wrong nudge.
  const [dismissed, setDismissed] = useState<NudgeKey[] | null>(null);
  useEffect(() => setDismissed(readDismissed()), []);

  if (dismissed === null) return null;

  const gaps: NudgeKey[] = [
    ...(isUsableUri(user.avatar) ? [] : (['avatar'] as const)),
    ...(user.coverPhoto || user.coverVideo ? [] : (['cover'] as const)),
    ...(!listingsLoading && listingCount === 0 ? (['listings'] as const) : []),
  ];
  const nudge = gaps.find((g) => !dismissed.includes(g));
  if (!nudge) return null;

  const { icon, text, cta, href } = NUDGE_COPY[nudge];

  const dismiss = () => {
    const next = [...dismissed, nudge];
    setDismissed(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable — the dismissal still holds for this session */
    }
  };

  return (
    <div className="mx-4 mt-4 flex items-center gap-3 rounded-xl border border-border-subtle bg-surface-alt px-4 py-3 sm:mx-6">
      <Icon name={icon} size={18} className="shrink-0 text-text-muted" />
      <p className="min-w-0 flex-1 text-body text-text-secondary">{text}</p>
      <Link
        href={href}
        className="pressable shrink-0 rounded-sm text-body font-semibold text-brand"
      >
        {cta}
      </Link>
      <IconButton
        name="close"
        size={16}
        aria-label="Dismiss"
        onClick={dismiss}
        className="-my-2 -mr-2.5"
      />
    </div>
  );
}
