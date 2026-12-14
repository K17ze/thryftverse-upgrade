import { namespaceT } from '../i18n/i18n';
import type { AuctionActivityFrame } from '../../../packages/domain/auctionStatus';
import { AUCTION_STATUS_LABEL_KEYS, AUCTION_TIME_LABEL_KEYS } from '../../../packages/domain/auctionStatus';
import { BID_LEDGER_COVERAGE_STATES } from '../../../packages/domain/auctionBidLedger';
import type { BidLedgerCoverage, BidRetractionRecord } from '../../../packages/domain/auctionBidLedger';

/**
 * Copy resolution for the auction department.
 *
 * The shared domain module names catalogue entries and never qualifies them: a namespace belongs to
 * the client that renders them, and only one client renders auction copy. Qualification therefore
 * lives here, once, instead of being re-declared in each module that needs a word.
 */
export function auctionCopyKey(key: string): string {
  return `auction.${key}`;
}

/**
 * Which frame a remaining duration earns, and the numbers it takes.
 *
 * Two coarse "time left" lines used to decide this separately: the rails cut to days as soon as a
 * day was left, the detail screen's payment deadline only after 48 hours. The same 30 hours read
 * "1d left" on a card and "30h 0m left" on the screen that card opens. A coarse line about a
 * deadline is one decision, whichever surface is printing it.
 *
 * A ticking clock is deliberately not this function's subject. The detail dock's seconds-precision
 * bar and the final-minutes MM:SS readout are a different information design — they show what is
 * happening, not what is left — and they keep their own precision.
 *
 * Returns null for a duration that is not still running. A lot whose clock has run out and a
 * payment whose window has passed are different facts, and each surface names its own one
 * (`count.ended` and `count.expired`); neither is a 0-minute reading of the other.
 */
export function resolveAuctionTimeLeftCopy(msRemaining: number): string | null {
  if (!Number.isFinite(msRemaining) || msRemaining <= 0) return null;

  const totalMinutes = Math.floor(msRemaining / 60_000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  const t = namespaceT('commerce');
  if (days > 0) return t(auctionCopyKey(AUCTION_TIME_LABEL_KEYS.daysLeft), { days });
  if (hours > 0) return t(auctionCopyKey(AUCTION_TIME_LABEL_KEYS.hoursMinutesLeft), { hours, minutes });
  return t(auctionCopyKey(AUCTION_TIME_LABEL_KEYS.minutesLeft), { minutes });
}

/**
 * A lot's clock has run out. The same entry the resolved state itself is named by
 * (`AUCTION_STATUS_LABEL_KEYS.ended`), so a countdown that finished and a card that says the lot
 * ended cannot disagree, and neither can spell the word in its own language.
 */
export function resolveAuctionClockEndedCopy(): string {
  return namespaceT('commerce')(auctionCopyKey(AUCTION_STATUS_LABEL_KEYS.ended));
}

/**
 * The line for a schedule whose instants cannot answer the question at all. The API replies to the
 * same condition with `AUCTION_SCHEDULE_INVALID`; the app says the deadline is unavailable rather
 * than rendering a blank or a 0.
 */
export function resolveAuctionDeadlineUnavailableCopy(): string {
  return namespaceT('commerce')(auctionCopyKey(AUCTION_TIME_LABEL_KEYS.deadlineUnavailable));
}

/**
 * A length of time, stated on its own.
 *
 * Every shipped countdown frame says "left", which is correct for a deadline and wrong inside a sentence
 * that is not about one — "Starts in 2d left", "a bid in the last 30m left". Two surfaces needed a bare
 * duration and each grew its own unit abbreviations in JavaScript: the auction home's coarse "1d 6h" and
 * the rules sheet's server-declared "1h"/"15m". Those letters are copy, and a unit symbol written in code
 * is unreachable to the pass that translates the rest of the surface. Both now read the same frames.
 *
 * The two grammars stay separate because they answer different questions. A coarse reading carries the two
 * largest units, because its job is magnitude at a glance. A policy window carries one unit, because its
 * job is precision — a one-hour window is "1h", and "1h 0m" claims a minute nobody measured.
 */
export function resolveAuctionDurationCopy(ms: number): string {
  const t = namespaceT('commerce');
  if (!Number.isFinite(ms) || ms <= 0) return t(auctionCopyKey('presentation.duration.minutes'), { minutes: 0 });
  const totalMinutes = Math.floor(ms / 60_000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return t(auctionCopyKey('presentation.duration.daysHours'), { days, hours });
  if (hours > 0) return t(auctionCopyKey('presentation.duration.hoursMinutes'), { hours, minutes });
  return t(auctionCopyKey('presentation.duration.minutes'), { minutes });
}

/**
 * A window the server declared, read back exactly as it was declared. Returns null when the policy does
 * not state one — an absent window is not a zero-length window, and the line that would show it has its
 * own entry saying the close does not move.
 */
export function resolveAuctionWindowCopy(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const t = namespaceT('commerce');
  if (seconds % 3600 === 0) return t(auctionCopyKey('presentation.duration.hours'), { hours: seconds / 3600 });
  if (seconds % 60 === 0) return t(auctionCopyKey('presentation.duration.minutes'), { minutes: seconds / 60 });
  return t(auctionCopyKey('presentation.duration.seconds'), { seconds });
}

/**
 * An amount a money surface was asked to print and cannot. This is a statement about what the app
 * can read, not about the item: a missing number is not "no value", and a lot nobody bid on is not
 * an amount-unavailable case — that standing has its own entry (`presentation.price.noBids`), which
 * `resolvePriceText` already returns. Two surfaces needed this one, so the key path lives here
 * rather than being typed at each call site.
 */
export function resolveAuctionAmountUnavailableCopy(): string {
  return namespaceT('commerce')(auctionCopyKey('presentation.misc.amountUnavailable'));
}

/**
 * A bid tally. Eleven surfaces wrote this themselves as
 * `${n} ${n === 1 ? 'bid' : 'bids'}`, which is English grammar applied to thirteen languages: Arabic
 * has four plural forms, Russian three, Hindi two. The frame already exists and is what the My Bids
 * row uses for its accessible label, so every surface that shows a bid count now shows the same one
 * the accessibility reader would hear.
 *
 * Whether a lot with no bids shows a tally at all is the calling surface's decision, not this one's:
 * a card has nothing to say about a lot nobody bid on, and says so with its own entry
 * (`presentation.price.noBids`), while the detail's bid-activity row states "0 bids" because that row
 * is a record of the book and an empty cell in it reads as missing data.
 */
export function resolveAuctionBidCountText(count: number): string {
  if (!Number.isFinite(count)) return '';
  return namespaceT('commerce')(auctionCopyKey('activity.bids'), { count });
}

/**
 * The bid-activity line: the heading a lot in this state earns, the tally beside it, and the public
 * watcher count appended where there is one.
 *
 * The heading used to be a ternary in the transaction surface over two booleans its parent handed it,
 * and the pre-bid tally was built with English plural grammar. `resolveAuctionActivityFrame` already
 * decides which frame a state earns; this function is the only place that turns a frame into a line,
 * so a card, a sheet and the detail cannot each word the same tally differently. The separator between
 * the tally and the watcher count is composition, not copy: the frames carry no spacing.
 */
export function resolveAuctionActivityCopy(
  frame: AuctionActivityFrame,
  counts: { bidCount: number; preBidCount?: number; watcherCount?: number },
): { label: string; value: string } {
  const t = namespaceT('commerce');
  const count = frame.kind === 'preBids' ? (counts.preBidCount ?? 0) : counts.bidCount;
  const tally = count === 0 && frame.emptyKey
    ? t(auctionCopyKey(frame.emptyKey))
    : t(auctionCopyKey(frame.tallyKey), { count });
  const watcherCount = counts.watcherCount ?? 0;
  const watchers = watcherCount > 0
    ? ` · ${t(auctionCopyKey('activity.watchingCount'), { count: watcherCount })}`
    : '';
  return {
    label: t(auctionCopyKey(frame.labelKey)),
    value: `${tally}${watchers}`,
  };
}

/**
 * The words of the record section itself — the section that shows the standing leader and opens the bid
 * history. These do not depend on the lot's state: the record is the record whether or not the book is
 * still open. The heading is the frame's neutral entry, so the transaction line above it and this
 * section cannot name the same subject two different ways.
 *
 * There is no failure entry here, and that is deliberate. This section reads the lot's own record, so a
 * read that failed is the detail screen's failure and not a state of this section. It once carried
 * "Pull to refresh and try again." for a flag no route ever set — copy describing a control the surface
 * does not wire, in a branch nothing reached.
 */
export function resolveAuctionBidRecordCopy(): {
  sectionLabel: string;
  leadingBidLabel: string;
} {
  const t = namespaceT('commerce');
  return {
    sectionLabel: t(auctionCopyKey('activity.bidActivity')),
    leadingBidLabel: t(auctionCopyKey('activity.leadingBid')),
  };
}

/**
 * The disclosure that opens the bid history. It offers the archive and claims nothing about its length.
 *
 * The number is not decoration — it would be useful — but no number the detail holds is the right one.
 * `bid_count` counts *standing* bids; the history the row opens also holds the withdrawn ones. A lot
 * with four standing bids and two withdrawn ones would say "View all 4 bids" and open six rows. The
 * count belongs to the reading, so it belongs to the surface that has done the reading: the ledger sheet
 * states its own bounds when its read reaches them.
 */
export function resolveAuctionBidHistoryDisclosure(): { label: string; accessibilityLabel: string } {
  const t = namespaceT('commerce');
  const label = t(auctionCopyKey('activity.viewBidHistory'));
  return { label, accessibilityLabel: label };
}

/**
 * A label beside a value the bidder is entitled to read back: the minimum that would put them in the
 * lead, and the maximum they armed for automatic bidding.
 *
 * These are the only two entries here that are not `auction.*`. They belong to `bidSheet.context`, the
 * block the bidding flow already uses for the values it reports beside a bid box — the minimum is
 * already there and translated in every locale, and the maximum now lives beside it. A panel that
 * prints a value the bidding flow also explains should not carry its own copy of the label for it, so
 * it reaches into that block instead of `auctionCopyKey`, which exists to qualify the rest.
 */
export function resolveAuctionBidderValueLabels(): { minimumToLead: string; yourMaxBid: string } {
  const t = namespaceT('commerce');
  return {
    minimumToLead: t('bidSheet.context.minToLead'),
    yourMaxBid: t('bidSheet.context.yourMaxBid'),
  };
}

/**
 * The words of the bid ledger itself.
 *
 * The ledger's own heading, its states, and the row markers — the reader's own bid, the standing
 * leader, a bid the proxy placed for them. The count beside the heading is the shared tally entry the
 * rest of the auction surfaces use, because a sheet titled "Bid history" and the line above it are
 * describing one book.
 */
export function resolveAuctionBidLedgerCopy(): {
  title: string;
  loading: string;
  unavailable: string;
  retryUnavailable: string;
  loadMoreFailed: string;
  retryMore: string;
  /** The continuation itself: the label, its accessibility hint, and the sentence that closes the
   *  sequence once the reader has walked it to the end. */
  loadMore: string;
  loadMoreHint: string;
  loadMoreLoading: string;
  endOfList: string;
  empty: string;
  viewerBadge: string;
  topBid: string;
  automatic: string;
  retractLabel: string;
  retractAccessibilityLabel: (amount: string) => string;
  /** The seller's row action — a different act on a different row: the
   *  bidder retracts their own bid; the seller removes the bidder's. */
  removeLabel: string;
  removeAccessibilityLabel: (amount: string) => string;
} {
  const t = namespaceT('commerce');
  return {
    title: t(auctionCopyKey('bidHistory.title')),
    loading: t(auctionCopyKey('bidHistory.loading')),
    unavailable: t(auctionCopyKey('bidHistory.unavailable')),
    retryUnavailable: t(auctionCopyKey('bidHistory.retryUnavailable')),
    loadMoreFailed: t(auctionCopyKey('bidHistory.loadMoreFailed')),
    retryMore: t(auctionCopyKey('bidHistory.retryMore')),
    loadMore: t(auctionCopyKey('bidHistory.loadMore')),
    loadMoreHint: t(auctionCopyKey('bidHistory.loadMoreHint')),
    loadMoreLoading: t(auctionCopyKey('bidHistory.loadMoreLoading')),
    endOfList: t(auctionCopyKey('bidHistory.endOfList')),
    empty: t(auctionCopyKey('bidHistory.empty')),
    viewerBadge: t(auctionCopyKey('bidHistory.you')),
    topBid: t(auctionCopyKey('bidHistory.topBid')),
    automatic: t(auctionCopyKey('bidHistory.automatic')),
    retractLabel: t(auctionCopyKey('bidHistory.retract')),
    retractAccessibilityLabel: (amount: string) =>
      t(auctionCopyKey('bidHistory.retractA11y'), { amount }),
    removeLabel: t(auctionCopyKey('bidHistory.remove')),
    removeAccessibilityLabel: (amount: string) =>
      t(auctionCopyKey('bidHistory.removeA11y'), { amount }),
  };
}

/**
 * The item block on an auction detail.
 *
 * These are not auction facts. An auction lot is a listing, and the heading of its item block and the
 * label of its condition row are the words the listing detail already uses for the same object — the
 * condition label there is already maintained in every locale. An auction surface that spells "Item
 * details" and "Condition" itself is a second place to be wrong about the same item, and a copy of the
 * same sentence that cannot be translated with the rest of the surface. So this reaches into the
 * `listing` catalogue rather than `auctionCopyKey`, the same way the bidder-value labels reach into
 * `bidSheet.context`: an entry belongs to the surface that owns the fact.
 */
export function resolveAuctionItemBlockCopy(): { sectionLabel: string; conditionLabel: string } {
  const t = namespaceT('listing');
  return {
    sectionLabel: t('detail.itemDetails.sectionLabel'),
    conditionLabel: t('detail.itemCondition'),
  };
}

/**
 * The row that opens the lot's terms, and the claim its protection flag authorises.
 *
 * The words that name the auction's terms surface. `rulesLabel` is the name of the sheet, so the row that
 * opens it and the sheet's own header read the same entry and cannot drift apart.
 *
 * `rules.termsHeading` is a different thing and stays what it is: the heading of the lot-specific terms block
 * inside that sheet, not the name of the sheet.
 *
 * The protection sentence is gated by the contract's `buyerProtection` flag and says what that flag
 * means for the money. It was an English literal in the component while the dock beside it resolved
 * the same fact from the catalogue. The wording is unchanged; only its home moved, so the translation
 * pass can reach it.
 */
export function resolveAuctionTermsSurfaceCopy(): { rulesLabel: string; protectionLine: string } {
  const t = namespaceT('commerce');
  const rulesLabel = t(auctionCopyKey('rules.title'));
  return {
    rulesLabel,
    protectionLine: t(auctionCopyKey('detail.protectionLine')),
  };
}

/**
 * What a withdrawn row is allowed to say.
 *
 * The record — who the evidence says acted, and the reason if there is one — is decided by
 * `resolveBidRetractionRecord`. This only speaks it. The reason sits beside the record rather than
 * replacing it, and only when there is a reason to state: a bid the seller removed, or a withdrawal
 * the app cannot attribute, gets no invented explanation in parentheses.
 */
export function resolveBidRetractionCopy(record: BidRetractionRecord): { label: string; reason: string | null } {
  const t = namespaceT('commerce');
  return {
    label: t(auctionCopyKey(record.labelKey)),
    reason: record.reasonKey ? t(auctionCopyKey(record.reasonKey)) : null,
  };
}

/**
 * The claim a bid ledger makes about its own completeness, or none.
 *
 * Only a read that returned exactly as many rows as it asked for may say "the most recent N";
 * `resolveBidLedgerCoverage` separates that from a read that came back short — which is the whole
 * history — and from a surface still painting a seed, which has asked for nothing. Silence is the honest
 * treatment for both of the latter: the alternative is a line that describes a limit the read never
 * reached.
 */
export function resolveBidLedgerCoverageCopy(coverage: BidLedgerCoverage): string | null {
  if (coverage.state !== BID_LEDGER_COVERAGE_STATES.bounded) return null;
  const t = namespaceT('commerce');
  return t(auctionCopyKey('bidHistory.coverage.bounded'), { count: coverage.shown });
}
