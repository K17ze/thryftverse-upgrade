'use client';

/**
 * /galleria/desk — the member's own editorial desk.
 *
 * This is the surface that answers "there is no feature to make Galleria
 * posts". It is deliberately not an admin panel. An admin panel tells a person
 * they are operating a system; the desk tells them they are writing for a
 * publication. Three choices carry that:
 *
 * 1. The list of a member's own pieces uses the hub's contents-page grammar —
 *    a numbered gutter, a serif headline, a meta line. Recognition matters:
 *    your writing should look like the department's writing, or it will feel
 *    like a form you filled in somewhere else. Separation comes from space,
 *    not from rules between every row.
 * 2. The composer is set at the reading measure (`max-w-compact`, ~66
 *    characters). Wide text areas produce wide, careless prose. Writing at the
 *    width you intend to be read at is the cheapest quality improvement
 *    available in a text editor, and it is the same measure the rendered
 *    article uses, so what you write is close to what you get.
 * 3. Read time is shown while you write, derived from your own words
 *    (`readMinutesFor`). A published "5 min read" that nobody counted is one
 *    of the surest tells of machine-made editorial. Showing the arithmetic
 *    teaches the writer what a paragraph costs.
 *
 * What the composer can write is a paragraph and a subhead — the two things a
 * person can author on their own. A pull quote and a list are the desk's
 * editorial decisions: a quote needs a source and a credit it can stand behind,
 * and a form field cannot supply either honestly.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { MY_LISTINGS } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import * as listingsService from '@/lib/api/services/listings';
import type { EditorialBlock } from '@/lib/data/fixtures-media';
import { readMinutesFor } from '@/lib/data/fixtures-media';
import {
  deskDraftSchema,
  useGalleriaDeskSurface,
  type DeskDraftInput,
  type DeskPostView,
} from '@/lib/hooks/galleria-desk';
import { formatDate } from '@/lib/utils/format';

// Form grammar shared with the rest of the app's writing surfaces — the same
// control heights, fills and focus treatment as the go-live flow, so a member
// is not learning a second form language here.
const FIELD_LABEL = 'text-label text-text-secondary';
const INPUT =
  'h-12 w-full rounded-lg border border-border bg-input px-4 text-body text-input-text placeholder:text-text-muted focus:border-text-muted';
/** A paragraph is written at the reading role, not at a UI body size: writing
 *  and reading should happen at the same size, or the draft lies about itself. */
const WRITING =
  'w-full min-h-28 resize-y rounded-lg border border-border bg-input px-4 py-3 text-prose text-input-text placeholder:text-text-muted focus:border-text-muted';
const PRIMARY =
  'pressable inline-flex h-11 items-center justify-center rounded-md bg-brand px-5 text-body font-semibold text-text-inverse hover:bg-brand-pressed disabled:opacity-50';
const GHOST =
  'pressable inline-flex h-11 items-center justify-center rounded-md border border-border px-4 text-body font-semibold text-text-secondary hover:border-text-muted hover:text-text-primary';
const ROW_ACTION =
  'pressable text-caption font-semibold text-text-secondary underline-offset-4 hover:text-text-primary hover:underline';

/** The limits are the API's, stated once, shown where they bind. */
const LIMITS = { title: 200, dek: 600, theme: 80 };

/** A block while it is being written. A checklist holds its items one per line
 *  because that is how a list is typed; it becomes items[] on submit. A pull
 *  quote carries the line it came from in the same shape it is stored in — a
 *  quote whose source cannot be named is decoration, which is the one thing this
 *  desk exists to avoid, so the credit is part of the block, not an optional
 *  extra attached to it. */
type DraftBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h2'; text: string }
  | { kind: 'list'; items: string }
  | { kind: 'quote'; text: string; credit: string };

interface DraftForm {
  title: string;
  dek: string;
  theme: string;
  heroUri: string;
  listingIds: string[];
  blocks: DraftBlock[];
}

const EMPTY_FORM: DraftForm = {
  title: '',
  dek: '',
  theme: '',
  heroUri: '',
  listingIds: [],
  blocks: [{ kind: 'p', text: '' }],
};

function formFromPost(post: DeskPostView): DraftForm {
  return {
    title: post.title,
    dek: post.dek,
    theme: post.theme === 'Member post' ? '' : post.theme,
    heroUri: post.heroUri,
    listingIds: post.listingIds,
    // Everything a story can be made of comes back into the editor. An edit
    // that quietly dropped the checklist or the pull quote it did not retype
    // would destroy part of the piece on save.
    blocks: post.blocks.map((block): DraftBlock => {
      if (block.kind === 'list') return { kind: 'list', items: block.items.join('\n') };
      if (block.kind === 'quote') return { kind: 'quote', text: block.text, credit: block.credit };
      return block.kind === 'h2'
        ? { kind: 'h2', text: block.text }
        : { kind: 'p', text: block.text };
    }),
  };
}

/** The one conversion used by both the arithmetic shown while writing and the
 *  story that gets submitted, so the reading time on the screen is the reading
 *  time that is stored. Empty blocks are dropped here rather than stored and
 *  tidied up somewhere else. */
function toBlocks(blocks: DraftBlock[]): EditorialBlock[] {
  const out: EditorialBlock[] = [];
  for (const block of blocks) {
    if (block.kind === 'p' || block.kind === 'h2') {
      const text = block.text.trim();
      if (text) out.push({ kind: block.kind, text });
    } else if (block.kind === 'list') {
      const items = block.items
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      if (items.length) out.push({ kind: 'list', items });
    } else {
      const text = block.text.trim();
      const credit = block.credit.trim();
      if (text && credit) out.push({ kind: 'quote', text, credit });
    }
  }
  return out;
}

/** A quote with words and no source is not finished yet. Saying so beats
 *  dropping it silently: a writer never told the credit matters learns it is
 *  optional, and the story ends with an unattributed line in a large box. */
function unsourcedQuoteError(blocks: DraftBlock[]): string | null {
  const pending = blocks.some(
    (block) => block.kind === 'quote' && block.text.trim().length > 0 && !block.credit.trim(),
  );
  return pending ? 'A pull quote needs the line it came from. Name it, or make it a paragraph.' : null;
}

function wordCount(blocks: EditorialBlock[]): number {
  return blocks
    .flatMap((block) => (block.kind === 'list' ? block.items : [block.text]))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
}

function toInput(form: DraftForm, status: 'draft' | 'published'): DeskDraftInput {
  return {
    title: form.title,
    dek: form.dek,
    theme: form.theme,
    heroUri: form.heroUri,
    listingIds: form.listingIds,
    blocks: toBlocks(form.blocks),
    status,
  };
}

/** A cover is chosen from the member's own listings, never from a stock
 *  suggestion: a story about something you own should carry something you own,
 *  and the piece chosen becomes a real shoppable link inside the story. */
function useDeskCovers() {
  const isLive = DATA_MODE === 'live';
  const own = useQuery({
    queryKey: ['galleria', 'desk', 'own-listings'],
    queryFn: async ({ signal }) => (await listingsService.fetchMyListings({ limit: 24 }, signal)).items,
    enabled: isLive,
    staleTime: 60_000,
  });
  const listings = isLive ? (own.data ?? []) : MY_LISTINGS;
  return {
    options: listings
      .map((listing) => ({
        id: listing.id,
        title: listing.title,
        uri: listing.images[0] ?? '',
      }))
      .filter((option) => option.uri),
    loading: isLive && own.isLoading,
  };
}

export function GalleriaDeskView() {
  const desk = useGalleriaDeskSurface();
  const covers = useDeskCovers();

  const [editingId, setEditingId] = useState<string | null>(null);
  // The desk store is this browser's own storage, so during the server render
  // and the hydration frame that follows it it has not been opened yet. The
  // first frame therefore has to be the same one the server produced, and the
  // member's real contents only appear once the store has been read. A
  // surface that guessed its initial state from data it could not yet see
  // would hand a returning member a blank writer where their desk should be.
  const [deskReady, setDeskReady] = useState(false);
  const invitedRef = useRef(false);
  const [composing, setComposing] = useState(false);
  useEffect(() => setDeskReady(true), []);
  useEffect(() => {
    if (!deskReady || invitedRef.current || desk.isLoading) return;
    invitedRef.current = true;
    // An empty desk opens with the writing already on the page. An empty state
    // with a button in it is a dashboard's idea of an invitation.
    if (desk.posts.length === 0) setComposing(true);
  }, [deskReady, desk.isLoading, desk.posts.length]);
  const [form, setForm] = useState<DraftForm>(EMPTY_FORM);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Nothing is invalid before it has been submitted. Red text on a form nobody
  // has typed into yet is not guidance, it is a warning that you are already
  // failing, and it is the fastest way to make a writer stop.
  const [attempted, setAttempted] = useState(false);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);

  // The same conversion the submit path uses: the words and the minutes shown
  // while writing are the words and the minutes of the story that gets stored.
  const draftBlocks = toBlocks(form.blocks);
  const words = wordCount(draftBlocks);
  const readMinutes = readMinutesFor(draftBlocks);

  const openComposer = (post?: DeskPostView) => {
    setEditingId(post?.id ?? null);
    setForm(post ? formFromPost(post) : EMPTY_FORM);
    setComposing(true);
    setNotice(null);
    setError(null);
    setAttempted(false);
  };

  const closeComposer = () => {
    setComposing(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const patch = (next: Partial<DraftForm>) => setForm((current) => ({ ...current, ...next }));

  const save = async (status: 'draft' | 'published') => {
    setAttempted(true);
    // Checked before submitting, not repaired afterwards: an unattributed pull
    // quote is the one shape of sentence this desk should not put on a page.
    const blocked = unsourcedQuoteError(form.blocks);
    if (blocked) {
      setError(blocked);
      return;
    }
    setError(null);
    const result = editingId
      ? await desk.update(editingId, toInput(form, status))
      : await desk.create(toInput(form, status));
    if (!result.ok) {
      setError(result.error ?? 'Could not save this story.');
      return;
    }
    setNotice(
      status === 'published'
        ? editingId
          ? 'Updated and published.'
          : desk.isLive
            ? 'Published to the Galleria.'
            : 'Published on your desk. This build keeps your writing on this device.'
        : 'Draft saved.',
    );
    closeComposer();
  };

  const withdraw = async (id: string) => {
    setError(null);
    const result = await desk.remove(id);
    setWithdrawing(null);
    if (!result.ok) {
      setError(result.error ?? 'Could not withdraw this story.');
      return;
    }
    setNotice('Withdrawn.');
  };

  const counts = useMemo(() => {
    const drafts = desk.posts.filter((post) => post.status === 'draft').length;
    const published = desk.posts.length - drafts;
    return { drafts, published };
  }, [desk.posts]);

  const fieldError = (key: keyof DeskDraftInput) => {
    if (!attempted) return null;
    const issue = deskDraftSchema.safeParse(toInput(form, 'draft')).error?.issues.find(
      (entry) => entry.path[0] === key,
    );
    return issue?.message ?? null;
  };

  if (desk.sessionLoading) {
    return (
      <div role="status" className="mx-auto w-full max-w-content px-4 pt-6 sm:px-6" aria-busy aria-label="Loading your desk">
        <Skeleton className="h-7 w-44 rounded-md" />
        <Skeleton className="mt-6 h-12 w-full rounded-lg" />
        <Skeleton className="mt-4 h-28 w-full rounded-lg" />
      </div>
    );
  }

  if (desk.isGuest) {
    return (
      <div className="mx-auto w-full max-w-copy px-4 pt-8 sm:px-6">
        <h1 className="text-editorial-title text-text-primary">The desk</h1>
        <p className="mt-4 max-w-compact text-prose text-text-secondary">
          Members write for the Galleria about the things they sell — the repair they made, the price they
          set and why, the piece they keep. Sign in to start one.
        </p>
        <Link href="/login" className={`${GHOST} mt-6`}>
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-content px-4 pb-16 pt-6 sm:px-6">
      {/* Masthead line: what this place is, in one sentence, and the count of
          what is in it. A department without a stated purpose reads like a
          queue. */}
      <header>
        <p className="text-label text-text-muted">The Galleria · The desk</p>
        <h1 className="mt-2 text-editorial-display text-text-primary">Write for the desk</h1>
        <p className="mt-4 max-w-compact text-prose text-text-secondary">
          A desk post is a short piece of editorial about something you actually own or sell. It carries
          your own photographs, your own prices, and your own words. Drafts are yours alone; the desk
          publishes.
        </p>
        <p className="mt-4 text-meta text-text-muted tnum">
          {desk.posts.length === 0
            ? 'Nothing written yet'
            : `${counts.drafts} ${counts.drafts === 1 ? 'draft' : 'drafts'} · ${counts.published} ${counts.published === 1 ? 'story' : 'stories'} published`}
        </p>
      </header>

      {desk.isError ? (
        <div role="alert" className="mt-8 rounded-lg bg-danger-subtle px-4 py-3">
          <p className="text-caption text-danger-text">{desk.error}</p>
          <button type="button" onClick={desk.retry} className={`${ROW_ACTION} mt-2`}>
            Try again
          </button>
        </div>
      ) : null}

      {notice ? (
        <p className="mt-6 rounded-lg bg-success-subtle px-4 py-3 text-caption text-success-text">{notice}</p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-6 rounded-lg bg-danger-subtle px-4 py-3 text-caption text-danger-text">
          {error}
        </p>
      ) : null}

      {composing ? (
        <section aria-labelledby="desk-composer-heading" className="mt-10">
          <h2 id="desk-composer-heading" className="text-section-title font-semibold text-text-primary">
            {editingId ? 'Editing' : 'New story'}
          </h2>

          <div className="mt-6 max-w-compact">
            <label htmlFor="desk-title" className={FIELD_LABEL}>
              Headline
            </label>
            <input
              id="desk-title"
              value={form.title}
              maxLength={LIMITS.title}
              placeholder="Two prices, one blazer"
              onChange={(event) => patch({ title: event.target.value })}
              className={`${INPUT} mt-2`}
            />
            <div className="mt-1.5 flex items-baseline justify-between gap-4">
              {fieldError('title') ? (
                <p role="alert" className="text-caption text-danger-text">{fieldError('title')}</p>
              ) : (
                <p className="text-meta text-text-muted">
                  A headline names the thing the story is about. Keep it to the claim, not the mood.
                </p>
              )}
              {form.title.length > LIMITS.title * 0.8 ? (
                <span className="text-meta text-text-muted tnum shrink-0">
                  {form.title.length}/{LIMITS.title}
                </span>
              ) : null}
            </div>

            <label htmlFor="desk-dek" className={`${FIELD_LABEL} mt-7 block`}>
              Standfirst
            </label>
            <textarea
              id="desk-dek"
              value={form.dek}
              maxLength={LIMITS.dek}
              rows={3}
              placeholder="One or two sentences a reader sees before they decide to read."
              onChange={(event) => patch({ dek: event.target.value })}
              className={`${WRITING} mt-2`}
            />
            <p className="mt-1.5 text-meta text-text-muted">
              The standfirst is what the contents page shows. It is the promise the body has to keep.
            </p>

            <label htmlFor="desk-theme" className={`${FIELD_LABEL} mt-7 block`}>
              Section <span className="font-normal">(optional)</span>
            </label>
            <input
              id="desk-theme"
              value={form.theme}
              maxLength={LIMITS.theme}
              placeholder="Seller profile, The market desk, How to buy here"
              onChange={(event) => patch({ theme: event.target.value })}
              className={`${INPUT} mt-2`}
            />
            <p className="mt-1.5 text-meta text-text-muted">
              Where your piece sits. Left empty, it reads as a member post.
            </p>

            <fieldset className="mt-7">
              <legend className={FIELD_LABEL}>Cover, and the piece it shows</legend>
              {covers.loading ? (
                <div className="mt-3 flex gap-2.5">
                  {[0, 1, 2, 3].map((n) => (
                    <Skeleton key={n} className="h-18 w-18 rounded-md" />
                  ))}
                </div>
              ) : (
                <>
                  <div role="radiogroup" aria-label="Choose a cover from your own listings" className="no-scrollbar mt-3 flex gap-2.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={form.heroUri === ''}
                      onClick={() => patch({ heroUri: '', listingIds: [] })}
                      className="pressable flex h-18 w-18 shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border text-text-muted transition-colors hover:border-text-muted hover:text-text-secondary"
                    >
                      <Icon name="camera" size={20} />
                      {/* The visible words are the accessible name. A separate
                          aria-label here would disagree with what is on the
                          tile, which is the kind of small inconsistency a
                          screen reader user has to pay for. */}
                      <span className="text-meta">No cover</span>
                    </button>
                    {covers.options.map((option) => {
                      const selected = form.heroUri === option.uri;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={`Cover: ${option.title}`}
                          onClick={() =>
                            patch({
                              heroUri: option.uri,
                              // Choosing a cover is choosing what the story is
                              // about: the piece becomes a real link a reader
                              // can buy, not decoration beside the text.
                              listingIds: [option.id],
                            })
                          }
                          className={`pressable relative h-18 w-18 shrink-0 overflow-hidden rounded-md border ${
                            selected ? 'border-text-primary' : 'border-border'
                          }`}
                        >
                          <AppImage src={option.uri} alt="" fill sizes="72px" className="h-full w-full" />
                          {selected ? (
                            <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-scrim-text-primary text-scrim-ink">
                              <Icon name="check" size={12} />
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-meta text-text-muted">
                    Your own listings only. A cover here is also the piece the story links to.
                  </p>
                </>
              )}
            </fieldset>

            <fieldset className="mt-7">
              <legend className={FIELD_LABEL}>Body</legend>
              <ol className="mt-3 space-y-4">
                {form.blocks.map((block, index) => (
                  <li key={index} className="relative pl-10">
                    <span aria-hidden className="tnum absolute left-0 top-3 text-meta font-semibold text-text-muted">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    {block.kind === 'quote' ? (
                      <>
                        <textarea
                          value={block.text}
                          rows={4}
                          placeholder="A line worth lifting: from the listing, from a buyer, from you"
                          aria-label={`Pull quote ${index + 1}`}
                          onChange={(event) =>
                            patch({
                              blocks: form.blocks.map((entry, position) =>
                                position === index ? { ...entry, text: event.target.value } : entry,
                              ),
                            })
                          }
                          className={`${WRITING} italic`}
                        />
                        <input
                          value={block.credit}
                          type="text"
                          maxLength={300}
                          placeholder="Where it came from — a listing line, a buyer's message, your own note"
                          aria-label={`Source of pull quote ${index + 1}`}
                          onChange={(event) =>
                            patch({
                              blocks: form.blocks.map((entry, position) =>
                                position === index
                                  ? { ...entry, credit: event.target.value }
                                  : entry,
                              ),
                            })
                          }
                          className={`${WRITING} mt-2 h-9 border-b border-border-strong pb-1 text-meta text-text-secondary`}
                        />
                        <p className="mt-1 text-meta text-text-muted">
                          The source is not optional. A line nobody can say where it came from is
                          decoration, and this desk does not print decoration.
                        </p>
                      </>
                    ) : block.kind === 'list' ? (
                      <>
                        <textarea
                          value={block.items}
                          rows={4}
                          placeholder={'The seam\nThe label\nThe lining'}
                          aria-label={`Checklist ${index + 1}`}
                          onChange={(event) =>
                            patch({
                              blocks: form.blocks.map((entry, position) =>
                                position === index ? { ...entry, items: event.target.value } : entry,
                              ),
                            })
                          }
                          className={WRITING}
                        />
                        <p className="mt-1 text-meta text-text-muted">
                          One thing per line. Each line becomes one item.
                        </p>
                      </>
                    ) : (
                      <textarea
                        value={block.text}
                        rows={block.kind === 'h2' ? 2 : 6}
                        placeholder={block.kind === 'h2' ? 'A subhead a skimming reader can follow' : 'Write the paragraph. Say the specific thing.'}
                        aria-label={block.kind === 'h2' ? `Subhead ${index + 1}` : `Paragraph ${index + 1}`}
                        onChange={(event) =>
                          patch({
                            blocks: form.blocks.map((entry, position) =>
                              position === index ? { ...entry, text: event.target.value } : entry,
                            ),
                          })
                        }
                        className={`${WRITING} ${block.kind === 'h2' ? 'font-semibold' : ''}`}
                      />
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                      {block.kind === 'p' || block.kind === 'h2' ? (
                        <button
                          type="button"
                          aria-pressed={block.kind === 'h2'}
                          onClick={() =>
                            patch({
                              blocks: form.blocks.map((entry, position) => {
                                if (position !== index) return entry;
                                if (entry.kind === 'list' || entry.kind === 'quote') return entry;
                                return entry.kind === 'h2'
                                  ? { kind: 'p', text: entry.text }
                                  : { kind: 'h2', text: entry.text };
                              }),
                            })
                          }
                          className={ROW_ACTION}
                        >
                          {block.kind === 'h2' ? 'This is a subhead' : 'Make it a subhead'}
                        </button>
                      ) : null}
                      {form.blocks.length > 1 ? (
                        <button
                          type="button"
                          onClick={() =>
                            patch({ blocks: form.blocks.filter((_, position) => position !== index) })
                          }
                          className={ROW_ACTION}
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
              {/* Four kinds of block, chosen because these are the four things a
                  real piece of writing about a real object actually uses: prose,
                  a way through it, what to look for, and a line with its source
                  named. Nothing here exists to make the form look capable. */}
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1">
                <button
                  type="button"
                  onClick={() => patch({ blocks: [...form.blocks, { kind: 'p', text: '' }] })}
                  className={ROW_ACTION}
                >
                  Add a paragraph
                </button>
                <button
                  type="button"
                  onClick={() => patch({ blocks: [...form.blocks, { kind: 'h2', text: '' }] })}
                  className={ROW_ACTION}
                >
                  Add a subhead
                </button>
                <button
                  type="button"
                  onClick={() => patch({ blocks: [...form.blocks, { kind: 'list', items: '' }] })}
                  className={ROW_ACTION}
                >
                  Add a checklist
                </button>
                <button
                  type="button"
                  onClick={() => patch({ blocks: [...form.blocks, { kind: 'quote', text: '', credit: '' }] })}
                  className={ROW_ACTION}
                >
                  Add a pull quote
                </button>
              </div>
            </fieldset>

            {/* The arithmetic, shown while writing. Read time is a derived fact
                about this text, so the writer sees it change as they write — and
                an empty document gets no estimate, because it has none. */}
            <p className="mt-7 text-meta text-text-muted tnum">
              {words} {words === 1 ? 'word' : 'words'}
              {words > 0 ? (
                <>
                  {' '}
                  · about {readMinutes} {readMinutes === 1 ? 'minute' : 'minutes'} to read
                </>
              ) : null}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void save('draft')}
                disabled={desk.isSaving}
                className={GHOST}
              >
                Save draft
              </button>
              <button
                type="button"
                onClick={() => void save('published')}
                disabled={desk.isSaving}
                className={PRIMARY}
              >
                Publish
              </button>
              <button type="button" onClick={closeComposer} className={`${ROW_ACTION} ml-auto`}>
                Cancel
              </button>
            </div>
            <p className="mt-3 text-meta text-text-muted">
              {desk.isLive
                ? 'Any member can hold a draft. Publishing is the editorial desk’s call, and it answers your account directly.'
                : 'This preview build keeps your writing on this device. The rules are the platform’s: a draft is private, publishing belongs to the desk.'}
            </p>
          </div>
        </section>
      ) : null}

      {!composing ? (
        <section aria-labelledby="desk-list-heading" className="mt-10">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <h2 id="desk-list-heading" className="text-section-title font-semibold text-text-primary">
              Your desk
            </h2>
            <button type="button" onClick={() => openComposer()} className={`${ROW_ACTION}`}>
              Start a story
            </button>
          </div>

          {desk.isLoading || !deskReady ? (
            <div className="mt-6 space-y-4" role="status" aria-busy aria-label="Loading your desk">
              {[0, 1, 2].map((n) => (
                <Skeleton key={n} className="h-24 w-full rounded-lg" />
              ))}
            </div>
          ) : desk.posts.length === 0 ? (
            <p className="mt-5 max-w-compact text-prose text-text-secondary">
              Nothing here yet. A desk post starts from one true thing — the price you paid, the repair you
              made, the size that fits. Write that, and it is already a story.
            </p>
          ) : (
            // Contents-page grammar, no rules between rows: the numbered gutter
            // and the space around each entry carry the structure. Hairlines
            // everywhere is how a table looks; a contents page is how writing
            // looks.
            <ol className="mt-5">
              {desk.posts.map((post, index) => (
                <li key={post.id} className="group rounded-lg px-0 py-5 hover:bg-surface-alt sm:px-3">
                  <div className="flex gap-4">
                    <span aria-hidden className="tnum shrink-0 text-meta font-semibold text-text-muted">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={
                            post.status === 'published'
                              ? 'rounded-sm bg-success-subtle px-1.5 py-0.5 text-meta font-semibold text-success-text'
                              : 'rounded-sm bg-surface-alt px-1.5 py-0.5 text-meta font-semibold text-text-secondary'
                          }
                        >
                          {post.status === 'published' ? 'Published' : 'Draft'}
                        </span>
                        <span className="text-meta text-text-muted">
                          {post.theme || 'Member post'} · {post.readMinutes} min · edited{' '}
                          {post.editedAt ? formatDate(post.editedAt) : '—'}
                        </span>
                      </div>
                      <Link
                        href={`/galleria/editorial/${post.id}`}
                        className="mt-2 block text-item-title text-text-primary group-hover:underline"
                      >
                        {post.title || 'Untitled draft'}
                      </Link>
                      {post.dek ? (
                        <p className="mt-1.5 clamp-2 text-caption text-text-secondary">{post.dek}</p>
                      ) : null}
                      <div className="mt-3 flex flex-wrap items-center gap-x-4">
                        <button type="button" onClick={() => openComposer(post)} className={ROW_ACTION}>
                          Edit
                        </button>
                        {withdrawing === post.id ? (
                          <span className="flex items-center gap-3">
                            <span className="text-caption text-text-secondary">Withdraw this story?</span>
                            <button
                              type="button"
                              onClick={() => void withdraw(post.id)}
                              className={ROW_ACTION}
                            >
                              Withdraw
                            </button>
                            <button
                              type="button"
                              onClick={() => setWithdrawing(null)}
                              className={ROW_ACTION}
                            >
                              Keep
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setWithdrawing(post.id)}
                            className={ROW_ACTION}
                          >
                            Withdraw
                          </button>
                        )}
                      </div>
                    </div>
                    {post.heroUri ? (
                      <Link
                        href={`/galleria/editorial/${post.id}`}
                        tabIndex={-1}
                        aria-hidden
                        className="relative h-18 w-18 shrink-0 overflow-hidden rounded-md border border-border"
                      >
                        <AppImage src={post.heroUri} alt="" fill sizes="72px" className="h-full w-full" />
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      ) : null}

      {/* The hub keeps its own contents. The desk is where the member's writing
          is managed; the hub is where it is read. Saying that distinction out
          loud is cheaper than a navigation bar that pretends otherwise. */}
      <nav className="mt-12">
        <Link href="/galleria" className={`${ROW_ACTION}`}>
          Back to the Galleria
        </Link>
      </nav>
    </div>
  );
}
