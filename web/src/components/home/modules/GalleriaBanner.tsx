'use client';

/**
 * GalleriaBanner — slim editorial module band linking to /galleria.
 * Depop's color-block grammar: a flat surface panel carrying the serif
 * (Playfair) headline beside the cover media — the one place in the
 * feed where the editorial voice interrupts the catalogue. No scrim,
 * no overlay stack.
 */

import Link from 'next/link';
import { GALLERIA_HERO } from '@/lib/data/fixtures-media';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { DATA_MODE } from '@/lib/api/client';
import { useGalleriaCover } from '@/lib/hooks/galleria-queries';
import { useModuleFatigue, type ModuleCompositionProps } from './ModuleSection';

const isLive = DATA_MODE === 'live';

export function GalleriaBanner({ renderSection, enabled = true }: ModuleCompositionProps = {}) {
  const { cover } = useGalleriaCover(enabled);
  // Same module-fatigue channel as the rail bands — the banner has no
  // ModuleSection chrome, so the dismiss control sits on the media.
  const fatigue = useModuleFatigue('galleria');

  // Live mode shows the real cover story — none published means no banner,
  // not a fixture promo for content that doesn't exist.
  const kicker = isLive ? (cover?.issueLabel ?? '') : GALLERIA_HERO.kicker;
  const headline = isLive ? (cover?.title ?? '') : GALLERIA_HERO.headline;
  const mediaUri = isLive ? (cover?.heroUri ?? '') : GALLERIA_HERO.mediaUri;
  const focalPoint = isLive ? cover?.focalPoint : GALLERIA_HERO.focalPoint;
  const section = !enabled || !mediaUri || fatigue.suppressed ? null : (
    <section
      ref={fatigue.sectionRef}
      aria-label="The Galleria"
      className="border-t border-border-subtle py-5 sm:py-6"
      onClickCapture={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('[data-module-dismiss]')) return;
        if (target.closest('a[href],button')) fatigue.noteEngagement();
      }}
    >
      <div className="relative mx-4 sm:mx-6">
        <Link
          href="/galleria"
          className="pressable group grid overflow-hidden rounded-xl sm:grid-cols-2"
        >
        {/* Flat copy half — the editorial voice lives on a plain surface,
            never on a scrim. Media leads visually on small viewports. */}
        <div className="order-2 flex flex-col justify-center bg-surface-alt px-5 py-6 sm:order-1 sm:px-8 sm:py-8">
          <p className="text-label text-text-muted">
            {isLive ? `The Galleria · ${kicker}` : kicker}
          </p>
          <p className="clamp-3 mt-1.5 whitespace-pre-line text-editorial-display text-text-primary">
            {headline}
          </p>
          <span className="mt-3 flex items-center gap-1 text-body font-semibold text-brand">
            Read the issue
            <Icon name="forward" size={16} />
          </span>
        </div>
        <div className="relative order-1 h-42 sm:order-2 sm:h-55">
          <AppImage
            src={mediaUri}
            alt={headline.replace('\n', ' ')}
            fill
            focalPoint={focalPoint}
            sizes="(max-width: 640px) 100vw, 50vw"
            className="h-full w-full"
          />
        </div>
        </Link>
        {/* Dismiss — on-media grammar: 44px transparent target, glyph
            scrim for legibility, no rest-state chrome circle. */}
        <IconButton
          name="close"
          size={16}
          onMedia
          data-module-dismiss
          onClick={() => fatigue.dismiss('The Galleria')}
          aria-label="Hide The Galleria"
          className="absolute right-1.5 top-1.5 z-elevated"
        />
      </div>
    </section>
  );
  return renderSection ? renderSection(section) : section;
}
