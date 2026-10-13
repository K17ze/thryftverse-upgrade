'use client';

/**
 * GalleriaDeskBand — the member's own writing, on the hub.
 *
 * It exists so authoring is a feature and not a hidden route: a department you
 * can only reach by knowing its URL is a route, not a feature. The band sits
 * after the issue's contents because that is the order a reader is in — read
 * the desk's stories, then see what you have started.
 *
 * It is deliberately not a card. A boxed "feature" panel with an icon is the
 * shape a dashboard uses; this is one line of prose and, when there is
 * something to show, three contents rows in the same grammar the issue's own
 * table of contents uses. Drafts stay marked as drafts: a private draft is not
 * part of the issue, and pretending otherwise is how a product starts lying
 * about its own content.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { useGalleriaDeskSurface } from '@/lib/hooks/galleria-desk';

const MAX_ROWS = 3;

export function GalleriaDeskBand() {
  const desk = useGalleriaDeskSurface();

  // The desk's rows come from the member's own storage or their own account,
  // neither of which the server can see. Both are read after mount, so the
  // band contributes nothing to the first frame — it cannot render a claim
  // about a member's writing before it has read it.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  if (!ready || desk.sessionLoading || desk.isGuest) return null;

  if (desk.posts.length === 0) {
    return (
      <div className="mt-10">
        <p className="text-label text-text-muted">The desk</p>
        <p className="mt-2 max-w-compact text-caption text-text-secondary">
          Members write here about the things they sell — the price they set and why, the repair they made,
          the piece they keep.{' '}
          <Link href="/galleria/desk" className="font-semibold text-text-primary underline-offset-4 hover:underline">
            Start a story
          </Link>
        </p>
      </div>
    );
  }

  const drafts = desk.posts.filter((post) => post.status === 'draft').length;

  return (
    <section aria-labelledby="desk-band-heading" className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 id="desk-band-heading" className="text-section-title font-semibold text-text-primary">
          From your desk
        </h2>
        <Link
          href="/galleria/desk"
          className="pressable text-caption font-semibold text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
        >
          {drafts > 0
            ? `Open your desk · ${drafts} ${drafts === 1 ? 'draft' : 'drafts'}`
            : 'Open your desk'}
        </Link>
      </div>

      <ol className="mt-4">
        {desk.posts.slice(0, MAX_ROWS).map((post) => (
          <li key={post.id} className="group flex gap-4 rounded-lg py-4 hover:bg-surface-alt sm:px-3">
            {post.heroUri ? (
              <Link
                href={`/galleria/editorial/${post.id}`}
                tabIndex={-1}
                aria-hidden
                className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md border border-border"
              >
                <AppImage src={post.heroUri} alt="" fill sizes="56px" className="h-full w-full" />
              </Link>
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="text-meta text-text-muted">
                {post.status === 'published' ? 'Published by you' : 'Draft — only you can see this'} ·{' '}
                {post.readMinutes} min
              </p>
              <Link
                href={`/galleria/editorial/${post.id}`}
                className="mt-1 block clamp-2 text-item-title text-text-primary group-hover:underline"
              >
                {post.title || 'Untitled draft'}
              </Link>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
