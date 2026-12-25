'use client';

/**
 * "In Search Of" — the demand board (Vinted's signature feature, migration 421).
 *
 * A buyer posts what they are hunting for; the community's demand becomes a
 * public board and, for sellers with the thing, a matching signal. The board is
 * the dominant object — a grid of quiet "looking for …" requests, the query in
 * the buyer's own words leading, structured hints (brand · category · size ·
 * budget) as a muted second line. The composer is one deliberate action, not a
 * form-page silhouette; your requests and the seller match sit beneath the
 * board, only for signed-in members.
 *
 * Truthfulness: the board is anonymous (a demand board, never a social feed) —
 * no buyer identity is shown. Reads fail closed to an honest empty/error state;
 * nothing is fabricated. In demo mode the live endpoints are absent and the
 * board says so rather than inventing demand.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';
import { useLocale } from '@/lib/i18n';
import {
  fetchWantedItems,
  createWantedItem,
  fetchMyWantedItems,
  withdrawWantedItem,
  fetchWantedMatches,
  fetchMyWantedResponses,
  fetchWantedOffers,
  replyToWantedItem,
  setWantedItemStatus,
  type WantedItem,
  type WantedMatch,
  type WantedResponse,
  type WantedOffer,
} from '@/lib/api/services/wantedItems';

function gbp(value: number): string {
  return `£${value.toFixed(2)}`;
}

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (24 > hours) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** The quiet structured-hint line — brand · category · size · budget. Only the
 *  facts the buyer actually gave; an empty hint line simply doesn't render. */
function hintLine(item: WantedItem): string {
  const parts: string[] = [];
  if (item.brand) parts.push(item.brand);
  if (item.category) parts.push(item.category);
  if (item.size) parts.push(`Size ${item.size}`);
  if (item.maxPriceGbp != null) parts.push(`up to ${gbp(item.maxPriceGbp)}`);
  return parts.join(' · ');
}

type BoardState = 'loading' | 'ready' | 'error' | 'fixture';

const INPUT_CLASS =
  'min-w-0 rounded-md border border-border bg-input px-3 py-2 text-body text-input-text placeholder:text-text-muted focus:border-text-muted focus:outline-none';

export default function WantedItemsPage() {
  const { user } = useSession();
  const { t } = useLocale();
  const signedIn = user != null;

  const [board, setBoard] = useState<{ items: WantedItem[]; nextCursor: string | null } | null>(null);
  const [boardState, setBoardState] = useState<BoardState>('loading');
  const [loadingMore, setLoadingMore] = useState(false);

  const [myItems, setMyItems] = useState<WantedItem[] | null>(null);
  const [matches, setMatches] = useState<WantedMatch[] | null>(null);
  const [myReplies, setMyReplies] = useState<WantedResponse[] | null>(null);
  // Buyer-side offer inbox: lazily fetched per open request, keyed by request id.
  const [offersItemId, setOffersItemId] = useState<string | null>(null);
  const [offersByItem, setOffersByItem] = useState<Record<string, WantedOffer[] | null>>({});
  const [offersLoading, setOffersLoading] = useState(false);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  // The request a wanted_item_match push is about (URL ?highlight=<id> — the
  // web notification tap can't carry native route params). Surfaced as a
  // leading "From your notification" row in the matches section when it's a
  // match for this seller; the board itself stays keyset-paginated.
  const [highlightWantedItemId, setHighlightWantedItemId] = useState<string | null>(null);
  useEffect(() => {
    const highlight = new URLSearchParams(window.location.search).get('highlight');
    setHighlightWantedItemId(highlight && highlight.length >= 2 ? highlight : null);
  }, []);

  // Composer state.
  const [query, setQuery] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [category, setCategory] = useState('');
  const [brand, setBrand] = useState('');
  const [size, setSize] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [repliedIds, setRepliedIds] = useState<Set<string>>(new Set());
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyErrorId, setReplyErrorId] = useState<string | null>(null);

  const loadBoard = useCallback(async (cursor?: string | null) => {
    if (DATA_MODE !== 'live') {
      setBoardState('fixture');
      return;
    }
    const isAppend = Boolean(cursor);
    if (isAppend) setLoadingMore(true);
    const result = await fetchWantedItems(cursor ? { cursor } : undefined);
    if (!result) {
      setBoardState((prev) => (prev === 'ready' ? 'ready' : 'error'));
      if (isAppend) setLoadingMore(false);
      return;
    }
    setBoard((prev) =>
      prev && isAppend
        ? { items: [...prev.items, ...result.items], nextCursor: result.nextCursor }
        : result,
    );
    setBoardState('ready');
    setLoadingMore(false);
  }, []);

  useEffect(() => {
    void loadBoard(null);
  }, [loadBoard]);

  // Signed-in surfaces: your requests + the seller match. Reload when the
  // session identity changes (sign-in / sign-out).
  useEffect(() => {
    if (!signedIn) {
      setMyItems(null);
      setMatches(null);
      setMyReplies(null);
      return;
    }
    let alive = true;
    void (async () => {
      const [mine, matchResult, replies] = await Promise.all([
        fetchMyWantedItems(),
        fetchWantedMatches(),
        fetchMyWantedResponses(),
      ]);
      if (!alive) return;
      setMyItems(mine ?? []);
      setMatches(matchResult ?? []);
      setMyReplies(replies ?? []);
      // Seed the durable "Sent" state from the wire — a seller who already
      // answered a request sees it as replied across sessions, not just locally.
      setRepliedIds(new Set((matchResult ?? []).filter((m) => m.replied).map((m) => m.id)));
    })();
    return () => {
      alive = false;
    };
  }, [signedIn, user?.id]);

  const handlePost = useCallback(async () => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setPostError(t('wantedItems.composer.tooShort'));
      return;
    }
    setPosting(true);
    setPostError(null);
    try {
      const maxPriceNum = maxPrice.trim() === '' ? undefined : Number(maxPrice);
      const created = await createWantedItem({
        query: trimmed,
        category: category.trim() || undefined,
        brand: brand.trim() || undefined,
        size: size.trim() || undefined,
        maxPriceGbp: maxPriceNum != null && Number.isFinite(maxPriceNum) ? maxPriceNum : undefined,
      });
      // The new request leads the board and joins your list.
      setBoard((prev) =>
        prev ? { ...prev, items: [created, ...prev.items] } : { items: [created], nextCursor: null },
      );
      setMyItems((prev) => (prev ? [created, ...prev] : [created]));
      setQuery('');
      setCategory('');
      setBrand('');
      setSize('');
      setMaxPrice('');
      setShowDetails(false);
    } catch (error) {
      setPostError(error instanceof Error ? error.message : t('wantedItems.composer.postError'));
    } finally {
      setPosting(false);
    }
  }, [query, category, brand, size, maxPrice, t]);

  const handleWithdraw = useCallback(async (id: string) => {
    setWithdrawingId(id);
    const ok = await withdrawWantedItem(id);
    setWithdrawingId(null);
    if (!ok) return;
    setMyItems((prev) =>
      prev ? prev.map((item) => (item.id === id ? { ...item, status: 'withdrawn' as const } : item)) : prev,
    );
    setBoard((prev) => (prev ? { ...prev, items: prev.items.filter((item) => item.id !== id) } : prev));
  }, []);

  const handleReply = useCallback(async (match: WantedMatch) => {
    const listing = match.matchedListings[0];
    if (!listing) return;
    setReplyingId(match.id);
    setReplyError(null);
    setReplyErrorId(null);
    try {
      await replyToWantedItem(match.id, listing.listingId);
      setRepliedIds((prev) => {
        const next = new Set(prev);
        next.add(match.id);
        return next;
      });
    } catch (error) {
      setReplyError(error instanceof Error ? error.message : t('wantedItems.matches.replyError'));
      setReplyErrorId(match.id);
    } finally {
      setReplyingId(null);
    }
  }, [t]);

  // Buyer-side: open/close the offer inbox for one of the caller's requests.
  // Lazy fetch — offers are only read when the buyer asks to see them.
  const toggleOffers = useCallback(async (itemId: string) => {
    if (offersItemId === itemId) {
      setOffersItemId(null);
      return;
    }
    setOffersItemId(itemId);
    if (offersByItem[itemId] == null && !offersLoading) {
      setOffersLoading(true);
      const offers = await fetchWantedOffers(itemId);
      setOffersByItem((prev) => ({ ...prev, [itemId]: offers ?? [] }));
      setOffersLoading(false);
    }
  }, [offersItemId, offersByItem, offersLoading]);

  // Buyer closes (or reopens) the loop: fulfilled leaves the public board,
  // reopen puts it back. A failed write leaves the row exactly as it was.
  const handleStatus = useCallback(async (item: WantedItem, status: 'open' | 'fulfilled') => {
    setStatusUpdatingId(item.id);
    const ok = await setWantedItemStatus(item.id, status);
    setStatusUpdatingId(null);
    if (!ok) return;
    setMyItems((prev) =>
      prev ? prev.map((i) => (i.id === item.id ? { ...i, status } : i)) : prev,
    );
    if (status === 'fulfilled' && offersItemId === item.id) setOffersItemId(null);
  }, [offersItemId]);

  const openItems = board?.items ?? [];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-20 pt-8 sm:px-6">
      {/* Header — the surface's purpose in one breath, no decorative eyebrow. */}
      <header className="max-w-2xl">
        <h1 className="text-screen-title text-text-primary">{t('wantedItems.title')}</h1>
        <p className="mt-1 text-caption text-text-secondary">{t('wantedItems.subtitle')}</p>
      </header>

      {/* Composer — one deliberate action. Signed-out viewers get the real auth
          wall, never a form that would 401 on submit. */}
      <section className="mt-6" aria-label="Post a request">
        {signedIn ? (
          <div className="rounded-lg border border-border p-4">
            <label htmlFor="wanted-query" className="text-caption font-medium text-text-secondary">
              {t('wantedItems.composer.label')}
            </label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                id="wanted-query"
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !posting) void handlePost();
                }}
                maxLength={120}
                placeholder={t('wantedItems.composer.placeholder')}
                className={`flex-1 ${INPUT_CLASS}`}
              />
              <button
                type="button"
                onClick={() => void handlePost()}
                disabled={posting || query.trim().length < 2}
                className="shrink-0 rounded-md bg-brand px-4 py-2 text-body font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {posting ? t('wantedItems.composer.posting') : t('wantedItems.composer.post')}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowDetails((prev) => !prev)}
              className="mt-2 text-caption font-medium text-text-secondary underline underline-offset-4"
            >
              {showDetails ? t('wantedItems.composer.hideDetails') : t('wantedItems.composer.addDetails')}
            </button>
            {showDetails ? (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={brand}
                  onChange={(event) => setBrand(event.target.value)}
                  maxLength={80}
                  placeholder={t('wantedItems.composer.brand')}
                  aria-label={t('wantedItems.composer.brand')}
                  className={INPUT_CLASS}
                />
                <input
                  type="text"
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  maxLength={80}
                  placeholder={t('wantedItems.composer.category')}
                  aria-label={t('wantedItems.composer.category')}
                  className={INPUT_CLASS}
                />
                <input
                  type="text"
                  value={size}
                  onChange={(event) => setSize(event.target.value)}
                  maxLength={40}
                  placeholder={t('wantedItems.composer.size')}
                  aria-label={t('wantedItems.composer.size')}
                  className={INPUT_CLASS}
                />
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={maxPrice}
                  onChange={(event) => setMaxPrice(event.target.value)}
                  placeholder={t('wantedItems.composer.maxPrice')}
                  aria-label={t('wantedItems.composer.maxPriceA11y')}
                  className={`tnum ${INPUT_CLASS}`}
                />
              </div>
            ) : null}
            {postError ? (
              <p role="alert" className="mt-2 text-caption text-danger-text">
                {postError}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4">
            <p className="text-body text-text-secondary">{t('wantedItems.guestNote')}</p>
            <Link
              href="/auth/login"
              className="rounded-md bg-brand px-4 py-2 text-body font-semibold text-white"
            >
              Sign in
            </Link>
          </div>
        )}
      </section>

      {/* The board — the dominant object. */}
      <section className="mt-8" aria-label="Community requests">
        <h2 className="text-section-title text-text-primary">{t('wantedItems.board.heading')}</h2>

        {boardState === 'loading' ? (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <div key={index} className="h-24 animate-pulse rounded-lg border border-border" />
            ))}
          </div>
        ) : null}

        {boardState === 'fixture' ? (
          <p className="mt-4 rounded-lg border border-border p-4 text-body text-text-secondary">
            The demand board needs the live backend. It isn&apos;t available in demo mode — nothing here is
            fabricated.
          </p>
        ) : null}

        {boardState === 'error' ? (
          <div className="mt-4 rounded-lg border border-border p-4">
            <p className="text-body text-text-secondary">{t('wantedItems.board.error')}</p>
            <button
              type="button"
              onClick={() => {
                setBoardState('loading');
                void loadBoard(null);
              }}
              className="mt-2 text-caption font-medium text-text-primary underline underline-offset-4"
            >
              {t('wantedItems.board.retry')}
            </button>
          </div>
        ) : null}

        {boardState === 'ready' && openItems.length === 0 ? (
          <p className="mt-4 rounded-lg border border-border p-4 text-body text-text-secondary">
            {t('wantedItems.board.empty')}
          </p>
        ) : null}

        {boardState === 'ready' && openItems.length > 0 ? (
          <>
            <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {openItems.map((item) => {
                const hints = hintLine(item);
                return (
                  <li key={item.id} className="rounded-lg border border-border p-4">
                    <p className="text-body font-medium leading-snug text-text-primary">{item.query}</p>
                    {hints ? (
                      <p className="mt-1.5 truncate text-caption text-text-muted" title={hints}>
                        {hints}
                      </p>
                    ) : null}
                    <p className="mt-2 text-caption text-text-muted">{timeAgo(item.createdAt)}</p>
                  </li>
                );
              })}
            </ul>
            {board?.nextCursor ? (
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => void loadBoard(board.nextCursor)}
                  disabled={loadingMore}
                  className="rounded-md border border-border px-4 py-2 text-body font-medium text-text-primary disabled:opacity-50"
                >
                  {loadingMore ? t('wantedItems.board.loadingMore') : t('wantedItems.board.loadMore')}
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </section>

      {/* Your requests + the seller match — signed-in only, beneath the board. */}
      {signedIn ? (
        <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-2">
          <section aria-label="Your requests">
            <h2 className="text-body font-semibold text-text-primary">{t('wantedItems.mine.heading')}</h2>
            {myItems == null ? (
              <p className="mt-3 text-caption text-text-muted">{t('wantedItems.board.loading')}</p>
            ) : myItems.length === 0 ? (
              <p className="mt-3 text-caption text-text-secondary">{t('wantedItems.mine.empty')}</p>
            ) : (
              <ul className="mt-3 divide-y divide-border-subtle">
                {myItems.map((item) => {
                  const offersOpen = offersItemId === item.id;
                  const offers = offersByItem[item.id];
                  return (
                    <li key={item.id} className="py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-body text-text-primary">{item.query}</p>
                          <p className="mt-0.5 text-caption text-text-muted">
                            {item.status === 'open'
                              ? `${t('wantedItems.mine.open')} · ${timeAgo(item.createdAt)}${item.offerCount && item.offerCount > 0 ? ` · ${t('wantedItems.mine.offerCount', { count: item.offerCount })}` : ''}`
                              : item.status === 'fulfilled'
                                ? t('wantedItems.mine.fulfilled')
                                : t('wantedItems.mine.withdrawn')}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          {item.status === 'open' ? (
                            <button
                              type="button"
                              onClick={() => void toggleOffers(item.id)}
                              aria-expanded={offersOpen}
                              className="text-caption font-medium text-text-secondary underline underline-offset-4"
                            >
                              {offersOpen ? t('wantedItems.mine.hideOffers') : t('wantedItems.mine.offers')}
                            </button>
                          ) : null}
                          {item.status === 'open' ? (
                            <button
                              type="button"
                              onClick={() => void handleWithdraw(item.id)}
                              disabled={withdrawingId === item.id}
                              className="text-caption font-medium text-text-secondary underline underline-offset-4 disabled:opacity-50"
                            >
                              {withdrawingId === item.id ? t('wantedItems.mine.removing') : t('wantedItems.mine.withdraw')}
                            </button>
                          ) : null}
                          {item.status === 'fulfilled' ? (
                            <button
                              type="button"
                              onClick={() => void handleStatus(item, 'open')}
                              disabled={statusUpdatingId === item.id}
                              className="text-caption font-medium text-text-secondary underline underline-offset-4 disabled:opacity-50"
                            >
                              {statusUpdatingId === item.id ? t('wantedItems.mine.saving') : t('wantedItems.mine.reopen')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                      {offersOpen ? (
                        <>
                          {offers == null ? (
                            <p className="mt-2 text-caption text-text-muted">
                              {offersLoading ? t('wantedItems.mine.offersLoading') : t('wantedItems.mine.offersError')}
                            </p>
                          ) : offers.length === 0 ? (
                            <p className="mt-2 text-caption text-text-muted">{t('wantedItems.mine.offersEmpty')}</p>
                          ) : (
                            <ul className="mt-2 divide-y divide-border-subtle">
                              {offers.map((offer) => (
                                <li key={offer.listingId} className="flex items-center gap-3 py-2">
                                  {offer.imageUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={offer.imageUrl}
                                      alt=""
                                      className="h-10 w-10 shrink-0 rounded-md object-cover"
                                    />
                                  ) : null}
                                  <div className="min-w-0 flex-1">
                                    <a
                                      href={`/item/${offer.listingId}`}
                                      className="block truncate text-caption font-medium text-text-primary hover:underline"
                                    >
                                      {offer.title}
                                    </a>
                                    <p className="truncate text-meta text-text-muted">
                                      {gbp(offer.priceGbp)} · @{offer.sellerUsername}
                                    </p>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                          {item.status === 'open' ? (
                            <div className="mt-2 flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => void handleStatus(item, 'fulfilled')}
                                disabled={statusUpdatingId === item.id}
                                className="text-caption font-medium text-text-primary underline underline-offset-4 disabled:opacity-50"
                              >
                                {statusUpdatingId === item.id ? t('wantedItems.mine.saving') : t('wantedItems.mine.markFulfilled')}
                              </button>
                              <span className="text-meta text-text-muted">
                                {t('wantedItems.mine.foundWhatYouWereLookingFor')}
                              </span>
                            </div>
                          ) : null}
                        </>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-label="Matches for your listings">
            <h2 className="text-body font-semibold text-text-primary">{t('wantedItems.matches.heading')}</h2>
            {highlightWantedItemId && matches != null && !matches.some((m) => m.id === highlightWantedItemId) ? (
              <p className="mt-2 text-caption text-text-muted" role="status">
                {t('wantedItems.matches.noLongerMatch')}
              </p>
            ) : null}
            {(() => {
              // The request the demand-push notification is about leads the
              // list when it's still an open match — the seller lands on the
              // exact request, not one row among many. The board itself stays
              // keyset-paginated (newest first); only this lead row moves.
              const highlighted =
                highlightWantedItemId != null
                  ? matches?.find((m) => m.id === highlightWantedItemId) ?? null
                  : null;
              const ordered = highlighted
                ? [highlighted, ...(matches ?? []).filter((m) => m.id !== highlighted.id)]
                : matches;
              if (ordered == null) {
                return <p className="mt-3 text-caption text-text-muted">{t('wantedItems.board.loading')}</p>;
              }
              if (ordered.length === 0) {
                return (
                  <p className="mt-3 text-caption text-text-secondary">
                    {t('wantedItems.matches.empty')}
                  </p>
                );
              }
              return (
                <>
                  {highlighted ? (
                    <p className="mt-2 text-meta font-medium text-brand" role="status">
                      {t('wantedItems.matches.fromNotification')}
                    </p>
                  ) : null}
                  <ul className="mt-3 divide-y divide-border-subtle">
                    {ordered.map((match) => (
                  <li key={match.id} className="py-3">
                    <p className="text-body font-medium text-text-primary">{match.query}</p>
                    {match.matchedListings.length > 0 ? (
                      <p className="mt-1 text-caption text-text-muted">
                        {match.matchedListings.length === 1
                          ? t('wantedItems.matches.matchedOne')
                          : t('wantedItems.matches.matchedOther', { count: match.matchedListings.length })}
                        : {match.matchedListings
                            .slice(0, 2)
                            .map((listing) => listing.title)
                            .join(', ')}
                        {match.matchedListings.length > 2 ? '…' : ''}
                      </p>
                    ) : null}
                    {match.matchedListings.length > 0 ? (
                      <div className="mt-2 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void handleReply(match)}
                          disabled={replyingId === match.id || repliedIds.has(match.id)}
                          className="rounded-md border border-border px-3 py-1.5 text-caption font-medium text-text-primary disabled:opacity-50"
                        >
                          {replyingId === match.id ? t('wantedItems.matches.sending') : repliedIds.has(match.id) ? t('wantedItems.matches.sent') : t('wantedItems.matches.reply')}
                        </button>
                        {replyError && replyErrorId === match.id ? (
                          <span className="text-caption text-danger-text">{replyError}</span>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                    ))}
                  </ul>
                </>
              );
            })()}
          </section>

          <section aria-label="My replies">
            <h2 className="text-body font-semibold text-text-primary">{t('wantedItems.replies.heading')}</h2>
            {myReplies == null ? (
              <p className="mt-3 text-caption text-text-muted">{t('wantedItems.board.loading')}</p>
            ) : myReplies.length === 0 ? (
              <p className="mt-3 text-caption text-text-secondary">
                {t('wantedItems.replies.empty')}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-border-subtle">
                {myReplies.map((reply) => (
                  <li key={reply.wantedItemId} className="py-3">
                    <p className="text-body font-medium text-text-primary">{reply.query}</p>
                    <p className="mt-1 text-caption text-text-muted">
                      {t('wantedItems.replies.offered', { title: reply.listingTitle ?? t('wantedItems.replies.aListing') })}
                      {reply.requestStatus !== 'open'
                        ? ` · ${reply.requestStatus === 'fulfilled' ? t('wantedItems.mine.fulfilled') : t('wantedItems.mine.withdrawn')}`
                        : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </main>
  );
}