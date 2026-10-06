'use client';

/**
 * VisualSearchRefinementBar — detected attributes as removable chips,
 * plus W26-G server refinement guides.
 *
 * The detected row is unchanged: colour (from the photo's pixels),
 * category and brand (filename cues or the modal values of the
 * colour-ranked candidates); removing a chip drops that hard filter and
 * re-matches instantly.
 *
 * The guides row renders only in live mode when the serve supplied
 * `refinementGuides` — the dominant facets of the match pool itself
 * (category/brand counts plus colour-vocabulary hits in the pool's own
 * text). A guide chip applies as the corresponding single-value manual
 * filter (the same commit path as the filter panel's Apply) and toggles
 * off when it's already the active value. When no guides arrive, the bar
 * is exactly the pre-W26 detected-chips row.
 */

import { Chip } from '@/components/ui/Chip';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import type { VisualSearchRefinementGuides } from '@/lib/api/services/visualSearch';
import type {
  DetectedAttribute,
  VisualSearchManualFilters,
} from './visualSearchTypes';

interface VisualSearchRefinementBarProps {
  attributes: DetectedAttribute[];
  inactiveKinds: ReadonlySet<DetectedAttribute['kind']>;
  onToggle: (kind: DetectedAttribute['kind']) => void;
  onReset: () => void;
  /** Server-derived match-pool facets — live serves only. */
  guides?: VisualSearchRefinementGuides | null;
  /** Committed manual filters — read for the guides' active state. */
  manualFilters?: VisualSearchManualFilters;
  onToggleGuide?: (
    kind: 'category' | 'brand' | 'color',
    value: string,
  ) => void;
}

const KIND_ICON: Record<DetectedAttribute['kind'], AppIconName> = {
  color: 'palette',
  category: 'tag',
  brand: 'pricetag',
};

const KIND_LABEL: Record<DetectedAttribute['kind'], string> = {
  color: 'Colour',
  category: 'Category',
  brand: 'Brand',
};

type GuideKind = 'category' | 'brand' | 'color';

function guideActive(
  kind: GuideKind,
  value: string,
  manual: VisualSearchManualFilters | undefined,
): boolean {
  if (!manual) return false;
  if (kind === 'category') {
    return manual.category?.toLowerCase() === value.toLowerCase();
  }
  if (kind === 'brand') {
    return manual.brand.trim().toLowerCase() === value.toLowerCase();
  }
  return manual.color?.toLowerCase() === value.toLowerCase();
}

export function VisualSearchRefinementBar({
  attributes,
  inactiveKinds,
  onToggle,
  onReset,
  guides,
  manualFilters,
  onToggleGuide,
}: VisualSearchRefinementBarProps) {
  const guideEntries: { kind: GuideKind; value: string; count: number }[] = [
    ...(guides?.categories ?? []).map((g) => ({
      kind: 'category' as const,
      ...g,
    })),
    ...(guides?.brands ?? []).map((g) => ({ kind: 'brand' as const, ...g })),
    ...(guides?.colors ?? []).map((g) => ({ kind: 'color' as const, ...g })),
  ];
  const showGuides = guideEntries.length > 0 && onToggleGuide !== undefined;

  if (attributes.length === 0 && !showGuides) return null;
  const removedCount = inactiveKinds.size;

  return (
    <div>
      {attributes.length > 0 ? (
        <>
          <div className="flex items-center justify-between">
            <h2 className="text-label text-text-muted">
              Detected in your photo
            </h2>
            {removedCount > 0 ? (
              <button
                type="button"
                onClick={onReset}
                className="pressable -mr-2 rounded-md px-2 py-1 text-caption font-medium text-text-secondary hover:text-text-primary"
              >
                Restore
              </button>
            ) : null}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Detected attributes — remove to widen results">
            {attributes.map((attr) => {
              const active = !inactiveKinds.has(attr.kind);
              return (
                <Chip
                  key={attr.kind}
                  onClick={() => onToggle(attr.kind)}
                  selected={active}
                  aria-label={`${KIND_LABEL[attr.kind]} ${attr.label} — ${
                    active ? 'filtering results, remove' : 'removed, reapply'
                  }`}
                  title={attr.source === 'results' ? 'Guessed from top colour matches' : undefined}
                >
                  {attr.kind === 'color' && attr.rgb ? (
                    <span
                      className="h-3.5 w-3.5 rounded-full ring-1 ring-inset ring-border"
                      style={{ backgroundColor: `rgb(${attr.rgb[0]},${attr.rgb[1]},${attr.rgb[2]})` }}
                      aria-hidden
                    />
                  ) : (
                    <Icon name={KIND_ICON[attr.kind]} size={14} />
                  )}
                  <span className="text-caption opacity-70">{KIND_LABEL[attr.kind]}</span>
                  {attr.label}
                  <Icon name="close" size={14} className="opacity-60" />
                </Chip>
              );
            })}
          </div>
        </>
      ) : null}

      {showGuides ? (
        <div className={attributes.length > 0 ? 'mt-5' : undefined}>
          <h3 className="text-label text-text-muted">In these results</h3>
          <div
            className="mt-2.5 flex flex-wrap gap-1.5"
            role="group"
            aria-label="Common values in these results — tap to narrow"
          >
            {guideEntries.map((guide) => {
              const active = guideActive(guide.kind, guide.value, manualFilters);
              return (
                <Chip
                  key={`${guide.kind}:${guide.value}`}
                  onClick={() => onToggleGuide(guide.kind, guide.value)}
                  selected={active}
                  aria-pressed={active}
                  aria-label={`Narrow to ${guide.value} — ${guide.count} result${guide.count === 1 ? '' : 's'}${
                    active ? ', applied' : ''
                  }`}
                >
                  {guide.value}
                  <span className="tnum text-caption opacity-60">
                    {guide.count}
                  </span>
                </Chip>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
