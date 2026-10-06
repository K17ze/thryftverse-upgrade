'use client';

/**
 * CategoryIndex — expandable category → subcategory list for /categories.
 * One open row at a time; categories without children link straight
 * through to their landing page. Counts are fixture-truth (live items
 * per category / subcategory).
 */

import { useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { useCategoryDirectory } from './useCategoryDirectory';

export function CategoryIndex() {
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const { categories } = useCategoryDirectory();

  return (
    <ul className="divide-y divide-border-subtle border-y border-border-subtle">
      {categories.map((cat) => {
        const subs = cat.subcategories;
        const count = cat.count;
        const open = openSlug === cat.slug;

        if (subs.length === 0) {
          // Leaf category — the row is the link.
          return (
            <li key={cat.slug}>
              <Link
                href={`/category/${cat.slug}`}
                className="pressable flex h-14 items-center justify-between px-1 hover:bg-row active:bg-row-pressed"
              >
                <span className="text-body-emphasis font-medium text-text-primary">
                  {cat.name}
                </span>
                <span className="flex items-center gap-2 text-text-muted">
                  {count > 0 ? (
                    <span className="tnum text-caption">{count}</span>
                  ) : null}
                  <Icon name="forward" size={16} />
                </span>
              </Link>
            </li>
          );
        }

        return (
          <li key={cat.slug}>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpenSlug(open ? null : cat.slug)}
              className="pressable flex h-14 w-full items-center justify-between px-1 text-left hover:bg-row active:bg-row-pressed"
            >
              <span className="text-body-emphasis font-medium text-text-primary">
                {cat.name}
              </span>
              <span className="flex items-center gap-2 text-text-muted">
                <span className="text-caption">
                  {subs.length} subcategories
                </span>
                <Icon
                  name="chevronDown"
                  size={16}
                  className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
                />
              </span>
            </button>

            {open ? (
              <ul className="border-t border-border-subtle pb-1">
                <li>
                  <Link
                    href={`/category/${cat.slug}`}
                    className="pressable flex h-11 items-center justify-between px-1 pl-4 text-body font-semibold text-text-primary hover:bg-row active:bg-row-pressed"
                  >
                    All {cat.name}
                    <Icon
                      name="forward"
                      size={14}
                      className="text-text-muted"
                    />
                  </Link>
                </li>
                {subs.map((s) => {
                  const subCount = s.count;
                  return (
                    <li key={s.id}>
                      <Link
                        href={`/category/${cat.slug}?sub=${encodeURIComponent(s.id)}`}
                        className="pressable flex h-11 items-center justify-between px-1 pl-4 text-body text-text-secondary hover:bg-row hover:text-text-primary active:bg-row-pressed"
                      >
                        {s.name}
                        <span className="flex items-center gap-2 text-text-muted">
                          {subCount > 0 ? (
                            <span className="tnum text-caption">
                              {subCount}
                            </span>
                          ) : null}
                          <Icon
                            name="forward"
                            size={14}
                          />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
