'use client';

/**
 * AuctionsBoardRail — the desktop (lg+) left rail for the auction hall:
 * scope navigation on top, facet groups beneath, sticky beside the
 * board (SettingsRail grammar). Hidden below lg, where the Tabs +
 * chip-strip grammar stays in charge — both controls drive the same
 * scope/facet state in useAuctionsHubWorkflow, never a fork.
 *
 * Honest controls only: every row is a native input (the stretched
 * invisible input owns the whole row's hit area, focus ring and
 * keyboard grammar — arrow keys walk same-name radios natively). The
 * scope group is a radiogroup, the facet groups are real checkboxes
 * and radios; a group renders only while it carries an actual choice
 * (same gates the mobile chips use), and facet counts come straight
 * off the facets envelope — nothing fabricated.
 */

import { useId } from 'react';
import { CheckMark, RadioMark } from '@/components/ui/CheckMark';
import {
  type AuctionPriceBand,
  type AuctionScope,
  AUCTION_PRICE_BANDS,
  AUCTION_SCOPES,
  priceBandVisible,
} from './AuctionsHubPrimitives';
import type { useAuctionFacets } from '@/lib/hooks/auction-queries';

/** The invisible native input stretched over its label row — it owns
 *  the hit area, so its :focus-visible outline lands on the row and
 *  label clicks toggle for free. */
const ROW_INPUT =
  'absolute inset-0 m-0 cursor-pointer appearance-none rounded-md opacity-0';

export function AuctionsBoardRail({
  scope,
  counts,
  onSelectScope,
  panelId,
  facets,
  selectedCategories,
  onToggleCategory,
  priceBand,
  onSelectPrice,
  filtersActive,
  onClearFilters,
}: {
  scope: AuctionScope;
  /** Honest per-scope totals (facet-derived) — muted meta, never a badge. */
  counts: Record<AuctionScope, number>;
  onSelectScope: (scope: AuctionScope) => void;
  /** The board's tabpanel id — the checked radio claims it via
   *  aria-controls, mirroring the hidden tab's wiring. */
  panelId: string;
  facets?: ReturnType<typeof useAuctionFacets>['facets'];
  selectedCategories: ReadonlySet<string>;
  onToggleCategory: (categoryId: string) => void;
  /** Single-select band; "Any price" clears it. */
  priceBand: AuctionPriceBand | null;
  onSelectPrice: (band: AuctionPriceBand | null) => void;
  filtersActive: boolean;
  onClearFilters: () => void;
}) {
  const ids = useId();

  // Facets belong to the shared board — the watching scope is a personal
  // list with no filter controls (mobile parity).
  const categories = scope !== 'watching' ? (facets?.categories ?? []) : [];
  const priceBands =
    scope !== 'watching' && facets && facets.price.min < facets.price.max
      ? AUCTION_PRICE_BANDS.filter((band) =>
          priceBandVisible(band, facets.price.min, facets.price.max),
        )
      : [];

  return (
    <div
      role="complementary"
      aria-label="Auction scopes and filters"
      className="hidden lg:block"
    >
      <div className="sticky top-26 max-h-[calc(100dvh-7.5rem)] overflow-y-auto pb-10 pr-1">
        {/* Scope nav — a radiogroup, not a tablist: the APG tab grammar
            stays on the mobile control; here same-name native radios
            carry selection + arrow-key movement natively. */}
        <div role="radiogroup" aria-label="Auction scopes" className="space-y-px">
          {AUCTION_SCOPES.map((s) => {
            const active = s.value === scope;
            return (
              <label
                key={s.value}
                className={`pressable relative flex min-h-11 cursor-pointer items-center rounded-md px-3 text-body ${
                  active
                    ? 'bg-surface-alt font-medium text-text-primary'
                    : 'text-text-secondary hover:bg-row hover:text-text-primary'
                }`}
              >
                <input
                  type="radio"
                  name={`${ids}-scope`}
                  value={s.value}
                  checked={active}
                  onChange={() => onSelectScope(s.value)}
                  aria-controls={active ? panelId : undefined}
                  className={ROW_INPUT}
                />
                <span className="clamp-1">{s.label}</span>
                {counts[s.value] > 0 ? (
                  <span className="tnum ml-auto pl-3 text-meta font-normal text-text-muted">
                    {counts[s.value]}
                  </span>
                ) : null}
              </label>
            );
          })}
        </div>

        {/* Category facet — every option the current constraints can
            still match, with its real count. A single-category board
            has no choice to make, so the group omits itself. */}
        {categories.length > 1 ? (
          <div className="mt-6">
            <p
              id={`${ids}-cat-heading`}
              className="px-3 pb-1.5 text-caption font-medium text-text-muted"
            >
              Category
            </p>
            <div
              role="group"
              aria-labelledby={`${ids}-cat-heading`}
              className="space-y-px"
            >
              {categories.map((category) => {
                const active = selectedCategories.has(category.id);
                return (
                  <label
                    key={category.id}
                    className={`pressable relative flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-3 text-body ${
                      active
                        ? 'text-text-primary'
                        : 'text-text-secondary hover:bg-row hover:text-text-primary'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => onToggleCategory(category.id)}
                      className={ROW_INPUT}
                    />
                    <CheckMark checked={active} />
                    <span className="clamp-1">
                      {category.label.charAt(0).toUpperCase() + category.label.slice(1)}
                    </span>
                    <span className="tnum ml-auto pl-3 text-meta text-text-muted">
                      {category.count}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Price facet — single-select over the facet's real spectrum;
            only bands that can still match are offered. */}
        {priceBands.length > 0 ? (
          <div className="mt-6">
            <p
              id={`${ids}-price-heading`}
              className="px-3 pb-1.5 text-caption font-medium text-text-muted"
            >
              Price
            </p>
            <div
              role="group"
              aria-labelledby={`${ids}-price-heading`}
              className="space-y-px"
            >
              {[{ key: 'any', label: 'Any price' } as const, ...priceBands].map(
                (band) => {
                  const active =
                    band.key === 'any' ? priceBand === null : priceBand?.key === band.key;
                  return (
                    <label
                      key={band.key}
                      className={`pressable relative flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-3 text-body ${
                        active
                          ? 'text-text-primary'
                          : 'text-text-secondary hover:bg-row hover:text-text-primary'
                      }`}
                    >
                      <input
                        type="radio"
                        name={`${ids}-price`}
                        value={band.key}
                        checked={active}
                        onChange={() =>
                          onSelectPrice(band.key === 'any' ? null : band)
                        }
                        className={ROW_INPUT}
                      />
                      <RadioMark checked={active} />
                      <span className="clamp-1">{band.label}</span>
                    </label>
                  );
                },
              )}
            </div>
          </div>
        ) : null}

        {/* Applied-filter recovery — quiet text action, only while a
            constraint is actually live. */}
        {filtersActive ? (
          <div className="mt-6 border-t border-border-subtle px-3 pt-4">
            <button
              type="button"
              onClick={onClearFilters}
              className="pressable text-caption font-medium text-text-secondary hover:text-text-primary"
            >
              Clear all filters
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
