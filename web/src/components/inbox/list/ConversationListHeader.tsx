'use client';

import { IconButton } from '@/components/ui/IconButton';
import { ScopedSearchField } from '@/components/ui/ScopedSearchField';

interface ConversationListHeaderProps {
  query: string;
  composeOpen: boolean;
  onQueryChange: (q: string) => void;
  onOpenCompose: () => void;
}

export function ConversationListHeader({
  query,
  composeOpen,
  onQueryChange,
  onOpenCompose,
}: ConversationListHeaderProps) {
  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-screen-title text-text-primary">Messages</h1>
        <div className="flex items-center gap-1">
          {/* Saved messages — the collection for per-message saves (the
              toggle lives on every bubble; this is where saved ones are
              found). */}
          <IconButton
            name="bookmark"
            href="/inbox/saved"
            aria-label="Saved messages"
            className="-mr-2"
          />
          <IconButton
            name="edit"
            aria-label="New message"
            aria-haspopup="dialog"
            aria-expanded={composeOpen}
            onClick={onOpenCompose}
            className="-mr-2"
          />
        </div>
      </div>
      <ScopedSearchField
        value={query}
        onChange={onQueryChange}
        onKeyDown={(e) => {
          // Escape clears a live query, then releases the field
          if (e.key === 'Escape') {
            if (query) onQueryChange('');
            else e.currentTarget.blur();
          }
        }}
        placeholder="Search conversations"
        aria-label="Search conversations"
        className="mt-3"
      />
    </>
  );
}
