'use client';

/**
 * ScopedSearchField — the compact sibling of the canonical SearchField:
 * a pill field for filtering inside a scope (a list, a board, a help
 * index), never site-wide search. One size down from SearchField —
 * h-9, 16px glyph, quiet input surface — same grammar: leading search
 * icon, clear affordance while the value is non-empty. Clearing keeps
 * focus in the field so the query can be retyped immediately.
 */

import { useRef } from 'react';
import { Icon } from './Icon';

interface ScopedSearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  'aria-label': string;
  'aria-describedby'?: string;
  clearLabel?: string;
  placeholder?: string;
  maxLength?: number;
  className?: string;
  /** Forwarded to the input — scoped lists use it for Escape-to-clear
      and Enter-to-activate-the-top-result idioms. */
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: (e: React.FocusEvent<HTMLInputElement>) => void;
}

export function ScopedSearchField({
  value,
  onChange,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  clearLabel = 'Clear search',
  placeholder,
  maxLength,
  className = '',
  onKeyDown,
  onFocus,
}: ScopedSearchFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <label className={`relative block ${className}`}>
      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted">
        <Icon name="search" size={16} />
      </span>
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        placeholder={placeholder}
        maxLength={maxLength}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        autoComplete="off"
        enterKeyHint="search"
        className="h-9 w-full rounded-full border border-border bg-input pl-9 pr-9 text-body text-input-text placeholder:text-text-muted focus:border-text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          aria-label={clearLabel}
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
          /* 28px visible target, 44px hit area via inset bleed — the
             shared small-control idiom. */
          className="pressable absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-text-muted hover:text-text-primary after:absolute after:-inset-2 after:content-['']"
        >
          <Icon name="close" size={14} />
        </button>
      ) : null}
    </label>
  );
}
