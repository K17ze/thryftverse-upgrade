'use client';

/**
 * PeopleSearchField — the member-directory search inside the inbox
 * sheets (AddMembersSheet, the new-message contacts/members stages).
 * One ScopedSearchField — the canonical scoped-search grammar — plus
 * the mount-time focus the hand-rolled fields took via autoFocus: a
 * stage mounts this field mid-session where the Sheet's open-time
 * focus handoff doesn't run, so the field pulls focus itself.
 */

import { useCallback } from 'react';
import { ScopedSearchField } from '@/components/ui/ScopedSearchField';

interface PeopleSearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  'aria-label'?: string;
}

export function PeopleSearchField({
  value,
  onChange,
  placeholder = 'Search people',
  'aria-label': ariaLabel = 'Search people',
}: PeopleSearchFieldProps) {
  // ScopedSearchField takes no ref — focus the rendered input once on
  // mount, the same beat the old autoFocus took. A stable callback ref
  // keeps the dispatch mount-only (an inline ref would re-run every
  // render and steal focus on each keystroke).
  const focusOnMount = useCallback((el: HTMLDivElement | null) => {
    el?.querySelector('input')?.focus({ preventScroll: true });
  }, []);

  return (
    <div ref={focusOnMount}>
      <ScopedSearchField
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        aria-label={ariaLabel}
      />
    </div>
  );
}
