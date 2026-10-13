'use client';

import { AppImage } from './AppImage';
import { FACE_FOCAL_POINT, isUsableUri } from '@/lib/utils/media';
import { Icon } from './Icon';

interface AvatarProps {
  src?: string | null;
  name?: string | null;
  size?: number;
  className?: string;
  ring?: boolean;
  /**
   * The identity is already written out beside the circle — a handle, a name,
   * a row. The picture is then decoration, not information: it carries no alt
   * text and no initials, so it adds nothing to the accessible name of the
   * link or row that contains it. Without this, a link that reads "@you · 5h
   * ago" also announces "you" from the avatar, which is the duplicate axe
   * reports as a name/label mismatch and a screen reader hears as noise.
   */
  decorative?: boolean;
}

/** Avatar — circular identity image with initials/person fallback. */
export function Avatar({ src, name, size = 40, className = '', ring, decorative }: AvatarProps) {
  const initials = (name ?? '')
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-full ${ring ? 'ring-2 ring-text-primary' : ''} ${className}`}
      style={{ width: size, height: size }}
      aria-hidden={decorative || undefined}
    >
      {isUsableUri(src) ? (
        <AppImage
          src={src}
          alt={decorative ? '' : (name ?? 'Avatar')}
          fill
          focalPoint={FACE_FOCAL_POINT}
          sizes={`${size}px`}
          className="h-full w-full"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-surface-alt text-text-muted">
          {initials ? (
            <span className="font-bold" style={{ fontSize: size * 0.34 }}>
              {initials}
            </span>
          ) : (
            <Icon name="profile" size={size * 0.5} filled />
          )}
        </div>
      )}
    </div>
  );
}
