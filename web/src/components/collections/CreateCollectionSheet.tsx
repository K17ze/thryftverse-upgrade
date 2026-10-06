'use client';

/**
 * CreateCollectionSheet — name + privacy form for a new board. Flat rows
 * over hairlines (mobile SaveToCollectionModal grammar); writes to the
 * session collection store and returns the created board so the caller can
 * navigate to it.
 */

import { useState } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { RadioMark } from '@/components/ui/CheckMark';
import { Icon } from '@/components/ui/Icon';
import { useCollectionActions } from '@/lib/hooks/collections-queries';
import type { UserCollection } from '@/lib/data/fixtures-collections';

type Privacy = 'public' | 'private';

const PRIVACY_OPTIONS: {
  key: Privacy;
  icon: 'globe' | 'lock';
  title: string;
  subtitle: string;
}[] = [
  {
    key: 'public',
    icon: 'globe',
    title: 'Public',
    subtitle: 'Anyone can see this collection',
  },
  {
    key: 'private',
    icon: 'lock',
    title: 'Private',
    subtitle: 'Only you can see this collection',
  },
];

interface CreateCollectionSheetProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (collection: UserCollection) => void;
}

export function CreateCollectionSheet({
  open,
  onClose,
  onCreated,
}: CreateCollectionSheetProps) {
  const { createCollection } = useCollectionActions();
  const [name, setName] = useState('');
  const [privacy, setPrivacy] = useState<Privacy>('public');
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setName('');
    setPrivacy('public');
    setSubmitting(false);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    const collection = await createCollection({ name: trimmed, isPrivate: privacy === 'private' });
    reset();
    onClose();
    onCreated?.(collection);
  };

  return (
    <Sheet open={open} onClose={handleClose} title="New collection" maxWidth={480}>
      <div className="px-5 py-5">
        <label
          htmlFor="collection-name"
          className="text-label text-text-muted"
        >
          Name
        </label>
        <input
          id="collection-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleCreate();
          }}
          placeholder="e.g. Winter capsule"
          maxLength={60}
          autoFocus
          className="mt-2 h-11 w-full rounded-md border border-border bg-input px-3.5 text-body text-input-text placeholder:text-text-muted transition-colors focus:border-text-muted"
        />

        <p className="mt-5 text-label text-text-muted">
          Privacy
        </p>
        {/* APG radiogroup: one tab stop (the checked option), arrows and
            Home/End select AND focus the next option (automatic
            activation — the pattern the checkout SelectionList uses). */}
        <div
          role="radiogroup"
          aria-label="Collection privacy"
          onKeyDown={(e) => {
            const idx = PRIVACY_OPTIONS.findIndex((o) => o.key === privacy);
            let next = -1;
            if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
              next = (idx + 1) % PRIVACY_OPTIONS.length;
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
              next = idx <= 0 ? PRIVACY_OPTIONS.length - 1 : idx - 1;
            } else if (e.key === 'Home') {
              next = 0;
            } else if (e.key === 'End') {
              next = PRIVACY_OPTIONS.length - 1;
            } else {
              return;
            }
            e.preventDefault();
            const opt = PRIVACY_OPTIONS[next];
            if (!opt) return;
            setPrivacy(opt.key);
            e.currentTarget
              .querySelectorAll<HTMLElement>('[role="radio"]')
              [next]?.focus();
          }}
        >
          {PRIVACY_OPTIONS.map((opt) => {
            const selected = privacy === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="radio"
                aria-checked={selected}
                // One tab stop — the checked radio (privacy always
                // resolves to an option, so exactly one is tabbable).
                tabIndex={selected ? 0 : -1}
                onClick={() => setPrivacy(opt.key)}
                className="pressable flex w-full items-center justify-between gap-3 border-b border-border-subtle py-3.5 text-left last:border-b-0"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Icon
                    name={opt.icon}
                    size={20}
                    className={selected ? 'text-text-primary' : 'text-text-muted'}
                  />
                  <span className="min-w-0">
                    <span className="block text-body-emphasis font-semibold text-text-primary">
                      {opt.title}
                    </span>
                    <span className="block text-meta text-text-muted">{opt.subtitle}</span>
                  </span>
                </span>
                <RadioMark checked={selected} />
              </button>
            );
          })}
        </div>

        <Button
          fullWidth
          size="lg"
          className="mt-5"
          disabled={!name.trim() || submitting}
          onClick={handleCreate}
        >
          Create collection
        </Button>
      </div>
    </Sheet>
  );
}
