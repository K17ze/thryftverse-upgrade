'use client';

/**
 * ThemeRows — the text-row form of the "Explore themes" band: the
 * same authored TRENDING_TOPICS destinations as
 * quiet hairline-separated rows instead of portrait tiles. The compact
 * Explore composition interleaves at most two merchandising modules and
 * they differ in weight — CategoryShelf is the media break, this is the
 * text-row one. Labels are the only claims; no fabricated counts.
 */

import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { ModuleSection } from '@/components/home/modules/ModuleSection';
import { TRENDING_TOPICS } from './topics';

export function ThemeRows() {
  if (TRENDING_TOPICS.length === 0) return null;
  return (
    <ModuleSection title="Explore themes" href="/search">
      {/* Same quiet-row grammar as ClosetsToFollow — hairline-separated,
          44px rows, identity is the link. */}
      <ul className="divide-y divide-border-subtle px-4 sm:px-6" aria-label="Explore themes">
        {TRENDING_TOPICS.map((topic) => (
          <li key={topic.label}>
            <Link
              href={topic.href}
              aria-label={`${topic.label} — explore the theme`}
              className="pressable flex min-h-11 items-center justify-between gap-3 text-body font-medium text-text-primary"
            >
              <span className="clamp-1 min-w-0">{topic.label}</span>
              <Icon
                name="forward"
                size={14}
                className="shrink-0 text-text-muted"
              />
            </Link>
          </li>
        ))}
      </ul>
    </ModuleSection>
  );
}
