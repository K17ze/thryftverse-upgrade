'use client';

/**
 * QrCode — SVG QR render via the `qrcode` package (same lib the native app
 * uses). One <path> for the dark modules, quiet zone built into the
 * viewBox. `currentColor` fill so the print stylesheet's forced ink colour
 * applies — a dark theme never prints a white-on-dark code.
 */

import { useMemo } from 'react';
import QRCode from 'qrcode';

const QUIET_MODULES = 4;

export function QrCode({
  value,
  size = 128,
  className,
  ariaLabel,
}: {
  value: string;
  /** Rendered edge length in px — the code stays square. */
  size?: number;
  className?: string;
  ariaLabel: string;
}) {
  const path = useMemo(() => {
    if (!value) return null;
    try {
      const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' });
      const { size: n, data } = modules;
      let d = '';
      for (let row = 0; row < n; row += 1) {
        for (let col = 0; col < n; col += 1) {
          if (data[row * n + col]) {
            d += `M${col + QUIET_MODULES} ${row + QUIET_MODULES}h1v1h-1z`;
          }
        }
      }
      return { d, extent: n + QUIET_MODULES * 2 };
    } catch {
      return null;
    }
  }, [value]);

  if (!path) return null;

  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      width={size}
      height={size}
      viewBox={`0 0 ${path.extent} ${path.extent}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <path d={path.d} fill="currentColor" />
    </svg>
  );
}
