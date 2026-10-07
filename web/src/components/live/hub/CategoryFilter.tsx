'use client';

import React from 'react';

interface CategoryFilterProps {
  categories: string[];
  category: string;
  onChange: (next: string) => void;
  className?: string;
}

export function CategoryFilter({
  categories,
  category,
  onChange,
  className,
}: CategoryFilterProps) {
  // The house text-toggle grammar (auctions filter bar): quiet options
  // separated by hairlines, weight marks the active one — no pills.
  const options = [{ key: 'all', label: 'All' }].concat(
    categories.map((name) => ({ key: name, label: name })),
  );
  return (
    <div
      className={`flex items-center gap-x-2 gap-y-1 ${className ?? ''}`}
      role="group"
      aria-label="Filter by category"
    >
      {options.map((option, index) => {
        const active = category === option.key;
        return (
          <React.Fragment key={option.key}>
            {index > 0 ? (
              <span aria-hidden className="h-3.5 w-px bg-border-subtle" />
            ) : null}
            <button
              type="button"
              aria-pressed={active}
              onClick={() => onChange(option.key)}
              className={`pressable relative whitespace-nowrap text-body after:absolute after:-inset-y-1 after:content-[""] ${
                active
                  ? 'font-semibold text-text-primary'
                  : 'font-medium text-text-secondary hover:text-text-primary'
              }`}
            >
              {option.label}
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}
