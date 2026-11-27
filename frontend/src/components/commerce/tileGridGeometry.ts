/**
 * tileGridGeometry — the single named grid-geometry contract for commerce
 * tiles. Radius/gutter/edge policy come from published tokens; tiles opt into
 * a named variant instead of hand-painting Radius.xl / Space.sm literals.
 *
 * Label OBSERVED naming only (REA wave 9, `Pin` query): Pinterest ships named
 * `PinterestStaggeredGridLayoutManager` / `PinterestGridLayoutManager`. Class
 * names do not prove measured geometry; the values below are our own tokens.
 */
import { Radius, Space } from '../../theme/designTokens';

export type CommerceGridVariant = 'mosaic' | 'browse' | 'rail';

export interface CommerceGridGeometry {
  /** Media-frame corner radius (published Radius rung). */
  mediaRadius: number;
  /** Gap/margin between neighbouring tiles (published Space rung). */
  gutter: number;
  /** How the grid meets the screen edge. */
  edge: 'edge-to-edge' | 'inset';
}

/** Fixed rail geometry — reserved before media loads, never measured at runtime. */
export interface RailGridGeometry extends CommerceGridGeometry {
  tileWidth: number;
  mediaHeight: number;
}

export const COMMERCE_GRID_GEOMETRY = {
  // Profile storefront: edge-to-edge 3-column mosaic, 16pt media corner, 8pt gap.
  mosaic: {
    mediaRadius: Radius.xl,
    gutter: Space.sm,
    edge: 'edge-to-edge',
  },
  // Browse/discovery masonry and the full card: inset grid, same corner grammar.
  browse: {
    mediaRadius: Radius.xl,
    gutter: Space.sm,
    edge: 'inset',
  },
  // Home shelves: fixed 148×185 rail cell, inset, same corner grammar.
  rail: {
    mediaRadius: Radius.xl,
    gutter: Space.sm,
    edge: 'inset',
    tileWidth: 148,
    mediaHeight: 185,
  },
} as const satisfies Record<CommerceGridVariant, CommerceGridGeometry | RailGridGeometry>;
