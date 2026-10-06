import { AppImage } from '@/components/ui/AppImage';

/** Square asset thumbnail — media is the color, hairline edge via appimg. */
export function AssetThumb({
  src,
  alt,
  className = '',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  return (
    <AppImage
      src={src}
      alt={alt}
      sizes="96px"
      className={`aspect-square rounded-lg ${className}`}
    />
  );
}
