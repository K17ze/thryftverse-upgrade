'use client';

/**
 * Upcoming rail — horizontal scheduled shows beyond today. Card media is
 * the object; scheduled time and seller sit on the canvas below. "Remind
 * me" toggles honestly — the flag persists (liveReminders store) and set
 * state reads as set, not faked.
 */

import type { LiveSession } from '@/lib/data/fixtures-media';
import { liveSellerOf } from './useLiveSessions';
import { AppImage } from '@/components/ui/AppImage';
import { MediaBadge } from '@/components/ui/MediaBadge';
import { Rail } from '@/components/ui/Rail';
import { ReminderToggle } from './ReminderToggle';

export function formatScheduled(iso: string): string {
  const date = new Date(iso);
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const now = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfDay(date) - startOfDay(now)) / 86_400_000);
  if (dayDiff <= 0) return `Today ${time}`;
  if (dayDiff === 1) return `Tomorrow ${time}`;
  const day = date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return `${day} · ${time}`;
}

interface UpcomingRailProps {
  sessions: LiveSession[];
}

export function UpcomingRail({ sessions }: UpcomingRailProps) {
  return (
    /* Bleed rail — the scroller runs edge-to-edge under the section
       gutter (-mx + px), so the shared geometry is replaced wholesale. */
    <Rail
      label="Upcoming shows"
      count={sessions.length}
      scrollerClassName="-mx-4 gap-4 px-4 pb-1 sm:-mx-6 sm:px-6"
    >
      {sessions.map((s) => {
        const seller = liveSellerOf(s);
        return (
          <div key={s.id} role="listitem" className="w-50 shrink-0 sm:w-55">
          <article>
            <div className="relative aspect-product w-full overflow-hidden rounded-lg bg-surface-alt">
              <AppImage
                src={s.coverUri}
                alt={s.title}
                fill
                className="h-full w-full"
                sizes="220px"
              />
              {s.scheduledAt ? (
                <MediaBadge className="absolute left-2 top-2">
                  {formatScheduled(s.scheduledAt)}
                </MediaBadge>
              ) : null}
            </div>
            <div className="px-0.5 pt-2.5">
              <h3 className="clamp-2 text-body font-medium text-text-primary">{s.title}</h3>
              {seller?.username ? (
                <p className="mt-1 text-meta text-text-muted">@{seller.username}</p>
              ) : null}
              <div className="mt-2.5">
                <ReminderToggle session={s} />
              </div>
            </div>
          </article>
          </div>
        );
      })}
    </Rail>
  );
}
