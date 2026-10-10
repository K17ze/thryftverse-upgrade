interface SkeletonProps {
  className?: string;
  style?: React.CSSProperties;
}

/** Skeleton block — shimmer over surfaceAlt, restrained. */
export function Skeleton({ className = '', style }: SkeletonProps) {
  return <div className={`skeleton rounded-md ${className}`} style={style} aria-hidden />;
}

/** Deterministic 0..1 hash — the skeleton's ratio draw must be identical
 *  on the server render and every client mount; Math.random() would tear
 *  hydration and reshuffle tile heights each pass. */
function ratioSample(seed: number): number {
  let a = (seed + 0x9e3779b9) >>> 0;
  a = Math.imul(a ^ (a >>> 16), 0x21f0aaad);
  a = Math.imul(a ^ (a >>> 15), 0x735a2d97);
  a ^= a >>> 15;
  return (a >>> 0) / 4294967296;
}

/** Feed listing media carries server-truth ratios in a portrait band
 *  (≈0.7–1.0, median ~0.8). The skeleton draws from the same band — the
 *  average of two uniform samples biases toward the median, matching the
 *  feed's real ratio spread instead of a uniform grey-box grid that
 *  re-flows when the tiles land. */
function skeletonTileRatio(index: number): number {
  const a = ratioSample(index * 2 + 11);
  const b = ratioSample(index * 2 + 97);
  return 0.68 + ((a + b) / 2) * 0.32;
}

/** Metadata share of a column width — ProductTile's TileMetadata budget
 *  (title → facts → price) lands near a third of a feed column. */
const SKELETON_META_WEIGHT = 0.3;

/** Masonry skeleton — a first-viewport of variable-height tiles in the
 *  feed's own rhythm: band padding (px-1.5 sm:px-2 lg:px-4), density
 *  gutters and greedy shortest-column slotting over the seeded ratio
 *  draw, so populated tiles land on a silhouette that doesn't re-flow.
 *  Render `columns * 3` tiles — enough rows to fill the viewport at any
 *  column count (a six-tile grid collapses to one row on wide canvases
 *  and the loaded feed doubles the page height). */
export function MasonrySkeleton({ columns = 4 }: { columns?: number }) {
  const cols = Math.max(1, Math.round(columns));
  const heights = new Array<number>(cols).fill(0);
  const lanes: number[][] = Array.from({ length: cols }, () => []);
  for (let i = 0; i < cols * 3; i += 1) {
    let target = 0;
    for (let c = 1; c < cols; c += 1) {
      if (heights[c] < heights[target]) target = c;
    }
    lanes[target].push(i);
    // Height in column-width units — the same media + metadata balance
    // the result-grid distributors use.
    heights[target] += 1 / skeletonTileRatio(i) + SKELETON_META_WEIGHT;
  }
  return (
    <div
      className="flex items-start gap-[max(4px,var(--density-row-gap))] px-1.5 sm:px-2 lg:px-4"
      role="status"
      aria-busy
      aria-label="Loading feed"
    >
      {lanes.map((lane, c) => (
        <div
          key={c}
          className="flex min-w-0 flex-1 flex-col gap-[max(4px,var(--density-row-gap))]"
        >
          {lane.map((i) => (
            <div key={i}>
              {/* rounded-xl — the media-radius rung, matching the real
                  tile frame (ProductTile) so the skeleton doesn't
                  re-shape when media lands. */}
              <Skeleton
                className="w-full rounded-xl"
                style={{ aspectRatio: String(skeletonTileRatio(i)) }}
              />
              {/* Info block — mirrors TileMetadata's geometry
                  (px-0.5 pt-2; identity 2-line → price → facts lines) so the
                  real metadata lands inside the reserved budget. */}
              <div className="flex flex-col gap-1 px-0.5 pt-2">
                <Skeleton className="h-3.5 w-[82%]" />
                <Skeleton className="h-3.5 w-[55%]" />
                <Skeleton className="mt-0.5 h-4 w-[30%]" />
                <Skeleton className="h-3 w-[52%]" />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
