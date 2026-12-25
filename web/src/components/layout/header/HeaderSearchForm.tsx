'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { IconButton } from '@/components/ui/IconButton';
import {
  SearchSuggestions,
  useSuggestionOptions,
  suggestionOptionId,
  type SuggestionOption,
} from '../SearchSuggestions';
import { aiFeatureOn, useAIPrefs } from '@/lib/store/aiPrefs';
import { useRecentSearches } from '@/components/search/searchHistory';
import { useLocale } from '@/lib/i18n';
import { isFocusRestore, restoreFocus } from '@/lib/a11y/focus';

const SEARCH_LISTBOX_ID = 'header-search-listbox';

/** Keep query-dependent hydration inside its own boundary so static
 * pages still render the header and its editable field on the server. */
function SearchQuerySync({ onChange }: { onChange: (query: string) => void }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const query = pathname === '/search' ? (params.get('q') ?? '').trim() : '';
  useEffect(() => onChange(query), [query, onChange]);
  return null;
}

export function HeaderSearchForm() {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useLocale();

  const [q, setQ] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeOption, setActiveOption] = useState(-1);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { recent, add: addRecent, remove: removeRecent } = useRecentSearches();

  // One canonical placeholder — the header field rests quiet; query
  // shortcuts live in the suggestion layer and on the /search landing.
  const searchPlaceholder = t('chrome.header.searchPlaceholder');

  // Device AI preference (/settings/recommendations) — off drops the wire
  // autocomplete reads (useSuggestionOptions gates them internally), but the
  // panel's recents + trending tiers are basic search UX, not AI: they stay
  // visible and keyboard-navigable so an empty focus is never a dead field.
  const autocompleteOn = useAIPrefs((s) =>
    aiFeatureOn(s, 'searchAutocomplete'),
  );
  const suggestions = useSuggestionOptions(q, recent, autocompleteOn);
  const suggestionsVisible = searchOpen;

  const closeSuggestions = () => {
    setSearchOpen(false);
    setActiveOption(-1);
  };

  const selectTerm = (term: string) => {
    const trimmed = term.trim();
    if (trimmed) {
      addRecent(trimmed);
      setQ(trimmed);
    }
    closeSuggestions();
    router.push(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
  };

  /** Direct destinations (member profiles) navigate; terms run a search. */
  const selectOption = (option: SuggestionOption) => {
    if (option.href) {
      closeSuggestions();
      router.push(option.href);
      return;
    }
    selectTerm(option.term);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    selectTerm(q);
  };

  // Close on route change — a selection (or the pinned visual-search
  // link) navigates; the panel must not linger across the transition.
  useEffect(() => {
    setSearchOpen(false);
    setActiveOption(-1);
  }, [pathname]);

  // Option lists can shrink without a keystroke (live-mode queries
  // resolve after the debounce; a recent-term removal drops a row) —
  // clamp the highlight so Enter never commits a stale index.
  useEffect(() => {
    setActiveOption((i) => Math.min(i, suggestions.length - 1));
  }, [suggestions.length]);

  // Close on pointer-down outside the field + panel.
  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!searchBoxRef.current?.contains(e.target as Node)) {
        closeSuggestions();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [searchOpen]);

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // The suggestion layer always carries recents + trending, so arrow/Enter
    // navigation works regardless of the AI preference; the preference only
    // suppresses the wire-assist rows inside useSuggestionOptions.
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!searchOpen) setSearchOpen(true);
      if (suggestions.length) {
        setActiveOption((i) => (i + 1) % suggestions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (suggestions.length) {
        setActiveOption((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
      }
    } else if (e.key === 'Enter') {
      if (searchOpen && activeOption >= 0 && suggestions[activeOption]) {
        e.preventDefault();
        selectOption(suggestions[activeOption]);
      }
    } else if (e.key === 'Home' || e.key === 'End') {
      // ⌘K parity — jump the highlight to the edges while the panel is
      // open; closed, Home/End keep their native caret behaviour.
      if (searchOpen && suggestions.length) {
        e.preventDefault();
        setActiveOption(e.key === 'Home' ? 0 : suggestions.length - 1);
      }
    }
  };

  return (
    <form onSubmit={submit} role="search" className="mx-auto hidden w-full min-w-0 max-w-column flex-1 md:block">
      <Suspense fallback={null}>
        <SearchQuerySync onChange={setQ} />
      </Suspense>
      <div
        ref={searchBoxRef}
        className="relative"
        onKeyDown={(e) => {
          // Esc dismisses from anywhere inside the box — the field
          // itself or the pinned visual-search row — and returns
          // focus to the field (APG combobox close).
          if (e.key === 'Escape' && suggestionsVisible) {
            e.preventDefault();
            e.stopPropagation();
            closeSuggestions();
            // restoreFocus so the refocus doesn't re-open the layer
            // via the input's own onFocus.
            restoreFocus(searchInputRef.current);
          }
        }}
      >
        <label className="relative block">
          <input
            ref={searchInputRef}
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSearchOpen(true);
              setActiveOption(-1);
            }}
            onFocus={() => {
              // A focus restore (overlay Esc handing focus back, or
              // the combobox's own collapse) is not the user
              // re-entering the field — the layer must stay closed.
              if (isFocusRestore()) return;
              setSearchOpen(true);
            }}
            onBlur={(e) => {
              if (!searchBoxRef.current?.contains(e.relatedTarget as Node)) {
                closeSuggestions();
              }
            }}
            onKeyDown={onSearchKeyDown}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            role="combobox"
            aria-expanded={suggestionsVisible}
            // eBay MIND combobox follows ARIA 1.0 — aria-owns is the
            // required relationship there; aria-controls stays as the
            // ARIA 1.2 idiom for parsers that read it. Both idrefs are
            // emitted only while the listbox is actually mounted — a
            // dangling reference is worse than none (same ruling as
            // SearchField/Tabs) and axe can't resolve one either.
            aria-owns={suggestionsVisible ? SEARCH_LISTBOX_ID : undefined}
            aria-controls={suggestionsVisible ? SEARCH_LISTBOX_ID : undefined}
            // MIND's instruction string — screen readers don't convey
            // combobox operation, so the role carries the how-to.
            aria-roledescription="Use up and down arrow keys to navigate combobox options. Combobox options may change based on input."
            aria-haspopup="listbox"
            aria-autocomplete="list"
            aria-activedescendant={
              suggestionsVisible && activeOption >= 0
                ? suggestionOptionId(SEARCH_LISTBOX_ID, activeOption)
                : undefined
            }
            autoComplete="off"
            className="h-11 w-full rounded-full border border-transparent bg-surface-alt pl-4 pr-12 text-body text-input-text placeholder:text-text-muted focus:border-border focus:bg-surface-raised"
          />
        </label>
        <IconButton
          name="search"
          type="submit"
          aria-label="Search"
          size={20}
          className="absolute right-0 top-0 hover:text-brand"
        />
        {suggestionsVisible ? (
          <SearchSuggestions
            listboxId={SEARCH_LISTBOX_ID}
            options={suggestions}
            activeIndex={activeOption}
            onActiveIndex={setActiveOption}
            onSelect={selectOption}
            onRemoveRecent={(term) => {
              removeRecent(term);
              setActiveOption(-1);
            }}
          />
        ) : null}
      </div>
    </form>
  );
}
