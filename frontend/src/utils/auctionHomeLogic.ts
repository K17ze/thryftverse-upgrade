import { resolveAuctionTiming, formatCountdown, type AuctionTimingInput, type AuctionEffectiveState } from '../hooks/useServerClock';
import type { AuctionScope, AuctionSortMode, AuctionCoverMedia, MarketAuction, AttentionReason, CategoryWorld, AuctionHomeActivity, SellerSummary } from '../services/marketApi';
import type { AuctionViewerStateContract } from '../../../packages/contracts/auctions.js';
import { DEFAULT_CURRENCY_CODE } from '../constants/currencies';
import type { useFormattedPrice } from '../hooks/useFormattedPrice';
import { namespaceT } from '../i18n/i18n';
import {
  auctionCopyKey,
  resolveAuctionClockEndedCopy,
  resolveAuctionDeadlineUnavailableCopy,
  resolveAuctionDurationCopy,
  resolveAuctionTimeLeftCopy,
} from './auctionCopyResolution';
import {
  AUCTION_EXPIRING_STATUSES,
  AUCTION_NO_BID_OUTCOME_LABEL_KEY,
  AUCTION_PRICE_LABEL_KEYS,
  AUCTION_SALE_OUTCOME_LABEL_KEYS,
  AUCTION_SALE_PENDING_LABEL_KEY,
  AUCTION_TIME_LABEL_KEYS,
  AUCTION_VIEWER_LABEL_KEYS,
  auctionStatusLabelKey,
  normaliseAuctionStatus,
  resolveAuctionPriceStanding,
  resolveAuctionSaleFact,
  resolveAuctionUrgencyBand,
  type AuctionPriceStanding,
  type AuctionUrgencyBand,
} from '../../../packages/domain/auctionStatus';

/** Per-viewer standing on the run — canonical wire vocabulary
 *  (packages/contracts/auctions.d.ts), re-exported under the name the
 *  detail/home logic modules already use. */
export type AuctionViewerState = AuctionViewerStateContract;

// ── Canonical browse state (Phase 2 — one taxonomy, not three) ──

export type AuctionBrowseSort = 'recommended' | AuctionSortMode;

export interface AuctionBrowseState {
  scope: AuctionScope;
  sort: AuctionBrowseSort;
  categories: string[];
  priceMin?: number;
  priceMax?: number;
  query?: string;
}

export const DEFAULT_BROWSE_STATE: AuctionBrowseState = {
  scope: 'live',
  sort: 'recommended',
  categories: [],
};

export function hasActiveFilters(state: AuctionBrowseState): boolean {
  return (
    state.sort !== 'recommended' ||
    state.categories.length > 0 ||
    state.priceMin != null ||
    state.priceMax != null ||
    (state.query != null && state.query.trim().length > 0)
  );
}

export function scopeToApiStatus(scope: AuctionScope): 'live' | 'scheduled' | 'ended' | 'all' | undefined {
  switch (scope) {
    case 'live': return 'live';
    case 'upcoming': return 'scheduled';
    case 'results': return 'ended';
    case 'watching': return undefined;
  }
}

export function scopeUsesWatchedOnly(scope: AuctionScope): boolean {
  return scope === 'watching';
}

export function sortToApiSort(sort: AuctionBrowseSort): AuctionSortMode | undefined {
  if (sort === 'recommended') return undefined;
  return sort;
}

export interface AuctionHomeItem {
  id: string;
  listingId: string;
  sellerId: string;
  sellerUsername: string;
  sellerDisplayName: string | null;
  sellerAvatarUrl: string | null;
  title: string;
  imageUrl: string;
  brand: string | null;
  startsAt: string;
  endsAt: string;
  startingBidGbp: number;
  currentBidGbp: number;
  minimumNextBidGbp: number;
  bidCount: number;
  /** Pending absentee commitments on a scheduled lot — the public
   *  count only; the wire never projects amounts to spectators. */
  preBidCount?: number;
  /** Total watchers — present once the server emits it on list/home
   *  rows (G-15); cards render "N watching" only when the fact exists. */
  watcherCount?: number;
  buyNowPriceGbp: number | null;
  reservePriceGbp: number | null;
  viewerState: AuctionViewerState;
  isWatched: boolean;
  /** Whether the lot has a winner — the public fact; the identity beside
   *  it is served only to the winner and the seller (fail-closed). */
  hasWinner?: boolean | null;
  winnerBidderId: string | null;
  cancelledAt: string | null;
  settledAt: string | null;
  lifecycle: string;
  terminalReason: string | null;
  category?: string | null;
  /** Cover-media placeholder grammar for `imageUrl` — the blurhash/LQIP/
   *  focal/rendition ladder of the media row that owns the cover URL.
   *  Null/absent when the wire carries no media for the lot: cards then
   *  render the plain image exactly as before (fail-closed, no
   *  fabricated placeholder). */
  coverMedia?: AuctionCoverMedia | null;
}

// ── Urgency bands ──
//
// The rails used to own these thresholds here, and the detail surfaces each kept their own copy:
// the countdown bar compared with `<`, the countdown line with `<=`, and the payment banner decided
// by looking for `m left` in the formatted text. A lot could therefore be "ending soon" on a rail
// and ordinary on its own detail page, and in any language but English the banner's urgency
// treatment did not fire at all. The bands are the shared authority's now, and this keeps only the
// rule that belongs to the rails: a band describes a live lot's remaining time, so a lot that is
// not live has none.

export type UrgencyLevel = AuctionUrgencyBand;

export function resolveUrgency(timing: { effectiveState: AuctionEffectiveState; msToEnd: number }): UrgencyLevel {
  if (timing.effectiveState !== 'live') return 'none';
  return resolveAuctionUrgencyBand(timing.msToEnd);
}

// ── Price standing resolver ──

/**
 * The auction department's copy lives under `auction.` inside the `commerce` namespace. The
 * shared module names the entry below that prefix, because the prefix is this app's file
 * layout rather than part of the vocabulary — the same split the listing shelf uses with
 * `listing.status.*`. The qualification is declared once, in `auctionCopyResolution`, because
 * the rails and the detail screen both need it.
 */

/**
 * Which price this card is showing. The answer comes from the shared auction authority, which
 * decides it from the post-auction classification every state word and every bid gate already
 * use. It used to be decided here, from a list of states that was shorter than the API's, so a
 * lot closed for failing its reserve read "Current bid" on the card and "Final bid" on the
 * screen it opened — the same disagreement on money that `resolvePriceAmount` exists to prevent
 * for amounts.
 */
export function resolvePriceStanding(
  item: AuctionHomeItem,
  timing: { effectiveState: AuctionEffectiveState }
): AuctionPriceStanding {
  return resolveAuctionPriceStanding({ effectiveState: timing.effectiveState, bidCount: item.bidCount });
}

/**
 * The word for a standing. The four words are the ones the detail screen already resolves —
 * `auction.price.starting|current|final|noBids` — so a lot cannot be labelled one thing by its
 * card and another by its own detail.
 */
export function resolvePriceLabel(standing: AuctionPriceStanding): string {
  const t = namespaceT('commerce');
  return t(auctionCopyKey(AUCTION_PRICE_LABEL_KEYS[standing]));
}

/**
 * Canonical headline amount for an auction: the live bid once bids exist,
 * else the starting ask. Every surface that prints or announces a price
 * (fiat text, 1ZE headline, accessibility label) must select through this
 * resolver so they can never disagree — e.g. `bidCount > 0` with a zeroed
 * `currentBidGbp` (retracted bids) announces the current standing and must
 * print the same amount, not silently fall back to the starting ask.
 */
export function resolvePriceAmount(item: AuctionHomeItem): number {
  return item.bidCount > 0 ? item.currentBidGbp : item.startingBidGbp;
}

export function resolvePriceText(
  item: AuctionHomeItem,
  timing: { effectiveState: AuctionEffectiveState },
  standing: AuctionPriceStanding,
  formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat']
): string {
  if (standing === 'no_bids') return resolvePriceLabel('no_bids');
  const amount = resolvePriceAmount(item);
  return formatFromFiat(amount, DEFAULT_CURRENCY_CODE);
}

/**
 * The three things a price surface needs, decided once: which standing the lot is at, the word
 * for it, and the amount or absence to print beside it. A card that took the standing from one
 * resolver and the number from another is where the disagreement started.
 */
export function resolvePriceDisplay(
  item: AuctionHomeItem,
  timing: { effectiveState: AuctionEffectiveState },
  formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat']
): { standing: AuctionPriceStanding; label: string; text: string } {
  const standing = resolvePriceStanding(item, timing);
  const text = resolvePriceText(item, timing, standing, formatFromFiat);
  return { standing, label: resolvePriceLabel(standing), text };
}

// ── Time label resolver ──

/**
 * The one line an auction card says about time.
 *
 * Every word in it comes from the auction entries the app already ships — the same
 * `presentation.state.*`, `presentation.count.*` and `dock.countdown.*` entries the detail
 * screen and the detail dock resolve. This resolver used to re-bake all nine of them in
 * English here, which had two costs: the rails showed English state words in every language
 * the app ships, and one lot could be called one thing by the card and something else by the
 * screen it opens.
 *
 * The order is the product's order. A lot in progress gets a countdown rather than the word
 * for its state, because "3h 42m left" is what a card on the home rails is for;
 * `presentation.state.live` and `presentation.state.scheduled` exist for surfaces that name
 * the state instead of the time. A lot that is over gets its state word. A lot the app
 * cannot describe says so: `count.deadlineUnavailable` is the honest line for a schedule whose
 * instants cannot answer — the same condition the API replies to with `AUCTION_SCHEDULE_INVALID`
 * — where the rails previously rendered an empty string.
 *
 * The frames take the numbers (`{{days}}`, `{{hours}}/{{minutes}}`, `{{minutes}}`) rather than
 * a sentence assembled here, because a language that puts the duration after the words cannot
 * be served by a formatter. The day band drops the hours for the same reason the payment
 * deadline does: the frame the catalogue carries is `{{days}}d left`, and a frame that only
 * exists in English would put this card back to half-translated. `formatCountdown`'s
 * seconds-precision is the detail screen's ticking clock and a deliberately different thing;
 * a card should not show seconds it cannot keep up with.
 */
export function resolveTimeLabel(timing: { effectiveState: AuctionEffectiveState; msToStart: number; msToEnd: number }): string {
  const t = namespaceT('commerce');

  if (timing.effectiveState === 'upcoming') {
    return t(auctionCopyKey(AUCTION_TIME_LABEL_KEYS.startsIn), { text: resolveAuctionDurationCopy(timing.msToStart) });
  }

  if (timing.effectiveState === 'live') {
    // A lot whose clock has run out is ended, whatever the payload still calls it. The card
    // and the countdown agree instead of writing "0m left".
    if (timing.msToEnd <= 0) return resolveAuctionClockEndedCopy();
    return resolveAuctionTimeLeftCopy(timing.msToEnd) ?? resolveAuctionDeadlineUnavailableCopy();
  }

  const stateCopy = auctionStatusLabelKey(timing.effectiveState);
  if (stateCopy !== null) return t(auctionCopyKey(stateCopy));

  return resolveAuctionDeadlineUnavailableCopy();
}

/**
 * The final-minutes readout: MM:SS, ticking. This is a different information design from a coarse
 * "3h 42m left" line, not a more precise version of it, so it keeps its own precision. What it
 * must not do is spell the word for having finished: a clock that ran out prints the same entry
 * the card prints.
 */
export function formatFinalMinutesCountdown(ms: number): string {
  if (ms <= 0) return resolveAuctionClockEndedCopy();
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

// ── Result outcome for a closed lot ──

/**
 * What a result reads as, commercially. Not a colour: the row owns its palette, this names the
 * kind of news it is.
 */
export type ResultOutcomeTone = 'acquired' | 'missed' | 'completed' | 'not_completed';

export interface ResultOutcome {
  /** Qualified entry under `auction.` in the `commerce` namespace. */
  key: string;
  tone: ResultOutcomeTone;
}

/**
 * The word that names a closed lot for someone reading a results ledger.
 *
 * The ledger decided this inside itself, from three payload fields and five words it authored:
 * Won, Lost, Cancelled, No bids, and Sold for everything else. `Sold` was the default, so a lot
 * that closed for failing its reserve, and a lot whose payment window expired, were both reported
 * as completed sales. A cancelled lot with bids in it was reported by whichever of the two
 * happened to be checked first.
 *
 * The order now is the order of what is actually true. A cancelled lot never happened, so no
 * standing in it means anything. A lot nobody bid on is described by the absence of bids, which
 * is also why the row prints no value for it. Where the reader was a bidder, the result they are
 * reading for is their own standing — the same word the rails and the detail screen use for it.
 * Only after that does the lot's own commercial outcome speak, and each of those has its own
 * entry: a settled sale, a sale awaiting payment, an ended sale whose settlement is unconfirmed,
 * a reserve that was not met, a payment that expired, a second chance on offer.
 *
 * A lot that is still running has no result to name, and the row says nothing rather than
 * guessing — the same fail-closed rule that leaves an unresolvable schedule unlabelled.
 */
export function resolveResultOutcome(
  item: AuctionHomeItem,
  timing: { effectiveState: AuctionEffectiveState },
): ResultOutcome | null {
  const state = normaliseAuctionStatus(timing.effectiveState);
  const fact = resolveAuctionSaleFact({
    effectiveState: state,
    bidCount: item.bidCount,
    // A third-party row carries the fact without the identity — the
    // completion reading must survive the mask.
    hasWinner: item.hasWinner ?? null,
    winnerBidderId: item.winnerBidderId,
    terminalReason: item.terminalReason,
  });
  if (state === 'unknown' || AUCTION_EXPIRING_STATUSES.has(state) || fact === null) return null;

  if (state === 'cancelled') return { key: AUCTION_SALE_OUTCOME_LABEL_KEYS.cancelled, tone: 'not_completed' };

  const standing = resolveAuctionPriceStanding({ effectiveState: state, bidCount: item.bidCount });
  if (standing === 'no_bids') return { key: AUCTION_NO_BID_OUTCOME_LABEL_KEY, tone: 'not_completed' };

  switch (item.viewerState) {
    case 'won':
      return { key: AUCTION_VIEWER_LABEL_KEYS.won, tone: 'acquired' };
    case 'lost':
      return { key: AUCTION_VIEWER_LABEL_KEYS.lost, tone: 'missed' };
    default:
      break;
  }

  const tone: ResultOutcomeTone = fact === 'completed' || fact === 'in_flight' ? 'completed' : 'not_completed';
  if (state === 'ended') return { key: AUCTION_SALE_PENDING_LABEL_KEY, tone };
  const outcomeKey = AUCTION_SALE_OUTCOME_LABEL_KEYS[state as keyof typeof AUCTION_SALE_OUTCOME_LABEL_KEYS];
  if (!outcomeKey) return null;
  return { key: outcomeKey, tone };
}

/** The words the result line is made of. The ledger authored its own copies of all five. */
export function resolveResultOutcomeLabel(outcome: ResultOutcome): string {
  const t = namespaceT('commerce');
  return t(auctionCopyKey(outcome.key));
}

// ── Viewer state presentation ──

export interface ViewerStatePresentation {
  text: string;
  colorKey: 'danger' | 'brand' | 'success' | 'textSecondary' | 'textMuted';
  icon: string;
  priority: number;
}

/**
 * How a lot is standing for the person looking at it.
 *
 * The words are the ones the detail screen already uses for the same states — the rails and
 * the detail of one lot cannot call "outbid" something else — and the icons and priorities
 * are the ordering the rails need, which is presentation, not copy.
 */
export function resolveViewerStatePresentation(state: AuctionViewerState): ViewerStatePresentation | null {
  const t = namespaceT('commerce');
  switch (state) {
    case 'outbid':
      return { text: t(auctionCopyKey(AUCTION_VIEWER_LABEL_KEYS.outbid)), colorKey: 'danger', icon: 'trending-up-outline', priority: 1 };
    case 'leading':
      return { text: t(auctionCopyKey(AUCTION_VIEWER_LABEL_KEYS.leading)), colorKey: 'success', icon: 'trophy-outline', priority: 2 };
    case 'won':
      return { text: t(auctionCopyKey(AUCTION_VIEWER_LABEL_KEYS.won)), colorKey: 'success', icon: 'trophy', priority: 3 };
    case 'lost':
      return { text: t(auctionCopyKey(AUCTION_VIEWER_LABEL_KEYS.lost)), colorKey: 'textMuted', icon: 'close-circle-outline', priority: 5 };
    case 'watching':
      return { text: t(auctionCopyKey(AUCTION_VIEWER_LABEL_KEYS.watching)), colorKey: 'textSecondary', icon: 'eye-outline', priority: 6 };
    case 'seller':
      return { text: t(auctionCopyKey(AUCTION_VIEWER_LABEL_KEYS.seller)), colorKey: 'brand', icon: 'storefront-outline', priority: 4 };
    case 'not_participating':
      return null;
  }
}

// ── Attention resolver ──

export function isAttentionItem(item: AuctionHomeItem, nowMs: number): boolean {
  const timing = resolveAuctionTiming(item as AuctionTimingInput, nowMs);
  if (timing.effectiveState === 'cancelled') return false;
  if (timing.effectiveState === 'settled') return false;
  if (timing.effectiveState === 'ended') {
    if (item.viewerState === 'won') return true;
    return false;
  }
  if (timing.effectiveState === 'live' && item.viewerState === 'outbid') return true;
  return false;
}

/** Whether this lot belongs in an "ending soonest" view: a live lot whose close falls in a closing
 *  band. The band is the shared authority's, so the lots a rail sorts to the top are the same lots
 *  the surfaces beside it treat as closing. */
export function isEndingSoon(item: AuctionHomeItem, nowMs: number): boolean {
  const timing = resolveAuctionTiming(item as AuctionTimingInput, nowMs);
  if (timing.effectiveState !== 'live') return false;
  return resolveAuctionUrgencyBand(timing.msToEnd) !== 'none';
}

// ── Deduplication: canonical unique map before attention filtering ──

export function buildCanonicalMap(collections: AuctionHomeItem[][]): Map<string, AuctionHomeItem> {
  const map = new Map<string, AuctionHomeItem>();
  for (const collection of collections) {
    for (const item of collection) {
      if (!map.has(item.id)) {
        map.set(item.id, item);
      }
    }
  }
  return map;
}

// ── Seller initials fallback ──

export function getSellerInitials(displayName: string | null, username: string): string {
  const name = displayName ?? username;
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

// ── Accessibility label builder ──

export function buildAuctionAccessibilityLabel(
  item: AuctionHomeItem,
  timing: { effectiveState: AuctionEffectiveState; msToStart: number; msToEnd: number },
  standing: AuctionPriceStanding,
  priceText: string
): string {
  const timeLabel = resolveTimeLabel(timing);
  const viewerPresentation = resolveViewerStatePresentation(item.viewerState);
  const viewerText = viewerPresentation ? `, ${viewerPresentation.text}` : '';
  /* The shipped frame already carries the comma, because this label is a sentence and the count
   * is appended to it. It used to be baked here in English while all thirteen locales already
   * had the same phrase. */
  const t = namespaceT('commerce');
  const bidText = item.bidCount > 0 ? t(auctionCopyKey('presentation.a11y.bids'), { count: item.bidCount }) : '';
  if (standing === 'no_bids') {
    return `${item.title}, ${resolvePriceLabel('no_bids')}${viewerText}, ${timeLabel}`;
  }
  return `${item.title}, ${resolvePriceLabel(standing)} ${priceText}${viewerText}, ${timeLabel}${bidText}`;
}

// ── PASS 2: Server-time fallback selection ──

export interface ServerTimeSource {
  serverNow: string | null;
}

export function selectFirstServerTime<T extends ServerTimeSource>(
  sources: T[]
): string | null {
  for (const s of sources) {
    if (s.serverNow) return s.serverNow;
  }
  return null;
}

// ── PASS 2: All-failed detection ──

export function isAllRejected(results: PromiseSettledResult<unknown>[]): boolean {
  return results.length > 0 && results.every(r => r.status === 'rejected');
}

export function fulfilledCount(results: PromiseSettledResult<unknown>[]): number {
  return results.filter(r => r.status === 'fulfilled').length;
}

// ── PASS 3: Section load state ──

export type SectionLoadState =
  | { status: 'ready'; items: AuctionHomeItem[] }
  | { status: 'empty'; items: [] }
  | { status: 'error'; items: [] };

export function makeSectionLoadState(items: AuctionHomeItem[], hasError: boolean): SectionLoadState {
  if (hasError) return { status: 'error', items: [] };
  if (items.length === 0) return { status: 'empty', items: [] };
  return { status: 'ready', items };
}

// ── PASS 4: Search state model ──

export type SearchStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export interface AuctionSearchState {
  query: string;
  status: SearchStatus;
  items: AuctionHomeItem[];
  cursor: string | null;
}

export const IDLE_SEARCH_STATE: AuctionSearchState = {
  query: '',
  status: 'idle',
  items: [],
  cursor: null,
};

export function createSearchState(
  query: string,
  status: SearchStatus,
  items: AuctionHomeItem[] = [],
  cursor: string | null = null
): AuctionSearchState {
  return { query, status, items, cursor };
}

// ── API → view-model mapper ──

export function toViewModel(api: MarketAuction): AuctionHomeItem {
  return {
    id: api.id,
    listingId: api.listingId,
    sellerId: api.seller.id,
    sellerUsername: api.seller.username,
    sellerDisplayName: api.seller.displayName,
    sellerAvatarUrl: api.seller.avatarUrl,
    title: api.title,
    imageUrl: api.imageUrl ?? '',
    brand: api.brand,
    startsAt: api.startsAt,
    endsAt: api.endsAt,
    startingBidGbp: api.startingBidGbp,
    currentBidGbp: api.currentBidGbp,
    minimumNextBidGbp: api.minimumNextBidGbp,
    bidCount: api.bidCount,
    preBidCount: api.preBidCount,
    watcherCount: api.watcherCount,
    buyNowPriceGbp: api.buyNowPriceGbp,
    reservePriceGbp: api.reservePriceGbp ?? null,
    viewerState: api.viewerState,
    isWatched: api.isWatched,
    // Identity-privacy pair — the fact survives the mask; the raw id
    // only reaches the winner and the seller.
    hasWinner: api.hasWinner ?? null,
    winnerBidderId: api.winnerBidderId ?? null,
    cancelledAt: api.cancelledAt ?? null,
    settledAt: api.settledAt ?? null,
    lifecycle: api.lifecycle,
    terminalReason: api.terminalReason,
    category: api.category,
    // Cover-media projection — the card family's placeholder grammar.
    // Null passes through as null: the cards render the plain image.
    coverMedia: api.coverMedia ?? null,
  };
}

// ── Home data shape from /auctions/home ──

export interface HomeData {
  attentionItem: AuctionHomeItem | null;
  attentionReason: AttentionReason;
  activity: AuctionHomeActivity;
  closingSoon: AuctionHomeItem[];
  live: AuctionHomeItem[];
  upcoming: AuctionHomeItem[];
  categoryWorlds: CategoryWorld[];
  recentlyClosed: AuctionHomeItem[];
  sellerSummary?: SellerSummary;
  sellerAuctions: AuctionHomeItem[];
  watchlist: AuctionHomeItem[];
  serverNow: string | null;
}

export const EMPTY_HOME_DATA: HomeData = {
  attentionItem: null,
  attentionReason: null,
  activity: { activeCount: 0, needsAttentionCount: 0, leadingCount: 0, outbidCount: 0, watchingCount: 0, unresolvedWonCount: 0 },
  closingSoon: [],
  live: [],
  upcoming: [],
  categoryWorlds: [],
  recentlyClosed: [],
  sellerAuctions: [],
  watchlist: [],
  serverNow: null,
};

// ── Filter sheet options ──

export const SORT_OPTIONS: { key: AuctionBrowseSort; label: string }[] = [
  { key: 'recommended', label: 'Recommended' },
  { key: 'endingSoon', label: 'Ending soon' },
  { key: 'newest', label: 'Newest' },
  { key: 'mostBids', label: 'Most bids' },
  { key: 'priceLow', label: 'Price: low to high' },
  { key: 'priceHigh', label: 'Price: high to low' },
];

export const PRICE_PRESETS: { min?: number; max?: number }[] = [
  { max: 50 },
  { min: 50, max: 200 },
  { min: 200, max: 500 },
  { min: 500 },
];
