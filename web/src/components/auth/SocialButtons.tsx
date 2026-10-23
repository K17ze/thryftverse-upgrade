'use client';

/**
 * SocialButtons — quiet outline social auth paths. Same io5 icon family,
 * same button grammar; brand glyphs stay monochrome. A provider that isn't
 * configured on this deployment doesn't get a dead button — the caller
 * passes `providers` so only real paths render.
 */

import { IoLogoApple, IoLogoGoogle } from 'react-icons/io5';

interface SocialButtonsProps {
  loading?: 'google' | 'apple' | null;
  onGoogle: () => void;
  onApple: () => void;
  /** Which providers render — omit a provider when its SDK/client id isn't
   *  provisioned (defaults to both, the fixture/demo surface). */
  providers?: { google?: boolean; apple?: boolean };
}

const BTN =
  'pressable inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-md border border-border px-5 text-body font-semibold text-text-primary transition-colors hover:border-text-muted disabled:pointer-events-none disabled:opacity-50';

export function SocialButtons({ loading, onGoogle, onApple, providers }: SocialButtonsProps) {
  const showGoogle = providers?.google !== false;
  const showApple = providers?.apple !== false;
  if (!showGoogle && !showApple) return null;

  return (
    <div className="grid grid-cols-1 gap-2.5">
      {showGoogle ? (
        <button type="button" onClick={onGoogle} disabled={!!loading} className={BTN}>
          <IoLogoGoogle size={18} aria-hidden />
          {loading === 'google' ? 'Continuing' : 'Continue with Google'}
        </button>
      ) : null}
      {showApple ? (
        <button type="button" onClick={onApple} disabled={!!loading} className={BTN}>
          <IoLogoApple size={18} aria-hidden />
          {loading === 'apple' ? 'Continuing' : 'Continue with Apple'}
        </button>
      ) : null}
    </div>
  );
}
