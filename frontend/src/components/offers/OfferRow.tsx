import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Control, HitSlop, Radius, Space, ThumbSize, RowGeometry } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatTime } from '../../utils/dateFormat';
import { resolveHoldLiveness } from '../../utils/orderDetailLogic';
import { getReservationNoticeState } from '../../utils/reservationNotice';
import type { ListingOffer, ListingOfferStatus } from '../../services/listingOffersApi';
import { isPrivateOfferRow, offerAuthorId, readOfferMessage, readDeclineReason, type ChainRound } from './offerChains';
import { IconSize } from '../../theme/iconTokens';

type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

export type OfferRowAction = 'accept' | 'counter' | 'decline' | 'cancel';

/**
 * A countdown, and what a countdown is allowed to mean.
 *
 * The server states liveness: every offer read projects the database's own
 * answer about each row, so `offer.status` is already the authority at the
 * instant it says (`serverNow` on the list response carries that instant). A
 * handset clock is only allowed to draw the remaining time.
 *
 * When a countdown runs past the deadline while the server still called the row
 * pending, that is not a verdict this client is entitled to keep: the surface
 * re-reads. Until the answer arrives the row renders the terminal state, and
 * `outranTheServer` says out loud why.
 */
export interface OfferCountdown {
  /** Status exactly as the server stated it. */
  serverStatus: ListingOfferStatus;
  /** What this row may render right now. */
  displayStatus: ListingOfferStatus;
  /** Milliseconds of deadline left; 0 when nothing is counting. */
  msRemaining: number;
  /** True while there is a real countdown left to draw. */
  isCounting: boolean;
  /** True when the countdown outran the server's answer: re-read this row. */
  outranTheServer: boolean;
}

export function resolveOfferCountdown(
  offer: ListingOffer,
  serverNowMs: number,
): OfferCountdown {
  const serverStatus = offer.status;
  const deadlineMs = Date.parse(offer.expiresAt);
  const remaining = Number.isFinite(deadlineMs) ? deadlineMs - serverNowMs : Number.NaN;
  const isPending = serverStatus === 'pending';
  const pastDeadline = isPending && Number.isFinite(remaining) && remaining <= 0;

  return {
    serverStatus,
    displayStatus: pastDeadline ? 'expired' : serverStatus,
    msRemaining: isPending && Number.isFinite(remaining) && remaining > 0 ? remaining : 0,
    isCounting: isPending && Number.isFinite(remaining) && remaining > 0,
    outranTheServer: pastDeadline,
  };
}

/**
 * Display status for one row. Kept as a named helper because several surfaces
 * and the ordering rules only want the rendered status; it is the presentation
 * half of `resolveOfferCountdown` and nothing more.
 */
export function effectiveOfferStatus(offer: ListingOffer, serverNowMs: number): ListingOfferStatus {
  return resolveOfferCountdown(offer, serverNowMs).displayStatus;
}

/**
 * The checkout hold an accepted offer owns, and how long the row's answer about
 * it stays trustworthy.
 *
 * An accepted offer is only a deal while its checkout hold stands. The server
 * already says so on the row — `reservationStatus`, `reservationExpiresAt` and
 * `reservationExpired` come from the same statement that read the offer
 * (`backend/api/src/routes/listingOffers.ts`, the `checkout_hold` lateral),
 * judged by the same clock the pay path enforces (410
 * CHECKOUT_RESERVATION_EXPIRED). Reading them any other way is the second-clock
 * defect again: a device that decided the hold was live would offer a
 * continuation the API refuses, and a device that decided it had lapsed would
 * write off money the buyer still has time to pay.
 *
 * So this defers exactly as the order surfaces do — `resolveHoldLiveness` takes
 * the server's answer first and consults the device only for a payload that
 * carries no answer at all. `answerExpiresAtMs` is the honest self-report: the
 * instant at which a stated-live hold stops being evidence, which is when this
 * surface should ask again rather than keep rendering the old answer.
 */
export interface OfferHold {
  /** 'held' | 'lapsed', or null when this offer owns no hold to describe. */
  state: 'held' | 'lapsed' | null;
  /** The deadline the authority named, exactly as it sent it. */
  expiresAt: string | null;
  /** Epoch ms at which a live hold's answer goes stale; null when nothing here
   *  is timing out. */
  answerExpiresAtMs: number | null;
}

export function resolveOfferHold(offer: ListingOffer, serverNowMs: number): OfferHold {
  const serverAnswered = offer.reservationExpired !== null && offer.reservationExpired !== undefined;
  // Only a payload with no server answer falls back to the device clock, and
  // then only as a display approximation — the same rule OrderHoldNotice runs.
  const clockState = serverAnswered
    ? null
    : getReservationNoticeState(offer.reservationExpiresAt, serverNowMs);
  const state = resolveHoldLiveness(offer.reservationStatus, offer.reservationExpired, clockState);
  const expiresMs = state === null ? Number.NaN : Date.parse(offer.reservationExpiresAt ?? '');

  return {
    state,
    expiresAt: offer.reservationExpiresAt,
    answerExpiresAtMs: state === 'held' && Number.isFinite(expiresMs) ? expiresMs : null,
  };
}

/**
 * True when this row's server answer has run out: the offer deadline it called
 * pending has passed, or the hold it said was live has reached the instant it
 * named. Nothing here re-judges the row. The answer is stale, so the surface
 * goes back and asks — the rule the reference app runs for its own expired
 * tickers.
 */
export function offerAnswerIsStale(offer: ListingOffer, nowMs: number): boolean {
  if (resolveOfferCountdown(offer, nowMs).outranTheServer) return true;
  const { answerExpiresAtMs } = resolveOfferHold(offer, nowMs);
  return answerExpiresAtMs !== null && answerExpiresAtMs <= nowMs;
}

/**
 * The interval a list-wide ticker should wait, or null when nothing on screen
 * still has an answer that will expire.
 *
 * Two kinds of answer expire: an offer deadline the server called pending, and
 * a checkout hold the server called live. Both are the same kind of knowledge —
 * true at the instant the server stated it, and stale at a moment the server
 * already named — so both drive the same bounded timer.
 *
 * Reference evidence (eBay "My Offers", read from the decompiled extract): each
 * card runs one ticker keyed on the row's own end timestamp, and the resolution
 * follows the time left — one second only inside the last hour, one minute
 * inside a day, and no ticker at all once the deadline has passed
 * (`MyEbayItemCardEndDateUpdaterKt.java:84`, `CountdownTimerConfig.java:35-46`).
 * Here the copy is minute-, hour- and day-granular (`formatOfferTimeLeft`), so
 * the resolutions below are the finest that can change a word on screen; a
 * sub-minute tick would re-render identical text.
 */
const TICK_NEAR_MS = 15_000;
const TICK_WITHIN_DAY_MS = 60_000;
const TICK_FAR_MS = 15 * 60_000;

export function nextOfferTickMs(offers: ListingOffer[], serverNowMs: number): number | null {
  let nearest = Number.POSITIVE_INFINITY;
  for (const offer of offers) {
    const countdown = resolveOfferCountdown(offer, serverNowMs);
    if (countdown.isCounting) nearest = Math.min(nearest, countdown.msRemaining);
    const { answerExpiresAtMs } = resolveOfferHold(offer, serverNowMs);
    if (answerExpiresAtMs !== null) nearest = Math.min(nearest, answerExpiresAtMs - serverNowMs);
  }
  // A list of finished offers and settled holds gets no timer at all: a
  // heartbeat that can only re-render 'Expired' is a subscription leak with a
  // clock attached.
  if (!Number.isFinite(nearest)) return null;
  if (nearest <= 60 * 60_000) return TICK_NEAR_MS;
  if (nearest <= 24 * 60 * 60_000) return TICK_WITHIN_DAY_MS;
  return TICK_FAR_MS;
}

/**
 * Actions derived from the server's actual authorization rules
 * (POST /offers/:id/accept|decline|cancel|counter):
 *   - The participant who did NOT author the pending offer may accept —
 *     the seller accepts a buyer's offer; the buyer accepts a seller's
 *     counter (`offered_by_user_id !== actor` is the server's own check).
 *   - Only the seller can decline; only the buyer can cancel — cancel is
 *     the buyer's exit whether or not the pending offer is theirs. Decline
 *     on the seller's OWN pending counter retracts it (the server's only
 *     check is `seller_id === actor`).
 *   - Either participant can counter, but only when the pending offer was
 *     made by the OTHER party.
 *
 * A row whose countdown outran the server's stamp gets no actions either — not
 * because this client decided the offer expired, but because the server would
 * answer that tap 410. The screen re-reads such a row; until the answer lands
 * this is the honest thing to show, and `resolveOfferCountdown` is what says
 * so.
 */
export function resolveOfferActions(
  offer: ListingOffer,
  currentUserId: string | undefined,
  nowMs: number,
): OfferRowAction[] {
  if (!currentUserId) return [];
  if (effectiveOfferStatus(offer, nowMs) !== 'pending') return [];
  const isSeller = offer.sellerId === currentUserId;
  const isBuyer = offer.buyerId === currentUserId;
  const ownMove = offerAuthorId(offer) === currentUserId;
  if (isSeller && !ownMove) return ['accept', 'counter', 'decline'];
  if (isBuyer && !ownMove) return ['accept', 'counter', 'cancel'];
  if (isBuyer && ownMove) return ['cancel'];
  if (isSeller && ownMove) return ['decline'];
  return [];
}

/**
 * The en.json `offers:` key behind each action button, actor-aware.
 * A 'cancel' the buyer fires on a pending offer they did NOT author is a
 * decline in the server's contract (POST /offers/:id/cancel is buyer-only
 * and works on any pending row where they are buyer_id) — the label must
 * say "Decline", not "Cancel offer". Retracting your own pending move is
 * "Withdraw" for a seller counter and "Cancel offer" for a buyer's own.
 */
export function offerActionCopyKey(
  action: OfferRowAction,
  ownMove: boolean,
): 'offers:action.accept' | 'offers:action.counter' | 'offers:action.decline' | 'offers:action.withdraw' | 'offers:action.cancel' {
  switch (action) {
    case 'accept':
      return 'offers:action.accept';
    case 'counter':
      return 'offers:action.counter';
    case 'decline':
      // Retracting your own counter is a withdrawal, not a rejection.
      return ownMove ? 'offers:action.withdraw' : 'offers:action.decline';
    case 'cancel':
      return ownMove ? 'offers:action.cancel' : 'offers:action.decline';
  }
}

export type OfferStatusCopyKey =
  | 'offers:status.pending'
  | 'offers:status.accepted'
  | 'offers:status.declined'
  | 'offers:status.expired'
  | 'offers:status.cancelled'
  | 'offers:status.countered';

/** The single source mapping each contract status to its copy key. */
export function offerStatusCopyKey(status: ListingOfferStatus): OfferStatusCopyKey {
  switch (status) {
    case 'accepted':
      return 'offers:status.accepted';
    case 'declined':
      return 'offers:status.declined';
    case 'expired':
      return 'offers:status.expired';
    case 'cancelled':
      return 'offers:status.cancelled';
    case 'countered':
      return 'offers:status.countered';
    case 'pending':
    default:
      return 'offers:status.pending';
  }
}

export function formatOfferTimeLeft(expiresAt: string, nowMs: number, t: AppTFunction): string {
  const ms = Date.parse(expiresAt) - nowMs;
  if (!Number.isFinite(ms) || ms <= 0) return t('offers:status.expired');
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return t('offers:row.minutesLeft', { count: Math.max(1, minutes) });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return t('offers:row.hoursMinutesLeft', { hours, minutes: minutes % 60 });
  const days = Math.floor(hours / 24);
  return t('offers:row.daysHoursLeft', { days, hours: hours % 24 });
}

export interface OfferRowProps {
  offer: ListingOffer;
  /** Which side of this row's negotiation the viewer is on, keyed on
   *  authorship: 'received' — the counterparty authored this round;
   *  'sent' — the viewer did. The row's "from/to" announcement follows it;
   *  the checkout-hold wording does NOT (it follows the viewer's role in
   *  the row — see holdMessage below). */
  direction: 'received' | 'sent';
  currentUserId: string | undefined;
  /** Resolved listing title; undefined while the record is loading. */
  listingTitle?: string | null;
  listingImageUri?: string | null;
  /** Resolved counterparty display name, or an honest role fallback. */
  counterpartyLabel: string;
  /**
   * The full progression of this row's negotiation, oldest first, this row
   * included (see offerChains.negotiationRounds). The row draws the earlier
   * rounds as a scannable chain rail — amount + actor per round, arrows
   * between them — because the movement of a negotiation is the decision
   * input, not a footnote. Null/empty when the row opens the negotiation.
   */
  chain?: ChainRound[] | null;
  /** Server-anchored clock (see `serverNow` on the offers list response) so
   *  every row in the list counts down from the same instant the backend
   *  evaluated them at. */
  nowMs: number;
  /** True while a mutation for this offer is in flight. */
  isActing: boolean;
  /**
   * True while this row's lifecycle mutation hit an unknown outcome
   * (§37.7): the request may have committed, so the row renders one quiet
   * warning-toned checking line until the server's own record resolves it.
   * Not a failure and not an acceptance — the row keeps its server status
   * and its actions stay retap-safe (a retap replays idempotently).
   */
  isReconciling?: boolean;
  onPress: (offer: ListingOffer) => void;
  onAction: (offer: ListingOffer, action: OfferRowAction) => void;
}

/**
 * The most recent earlier rounds the rail shows before collapsing the rest
 * behind an "N earlier" prefix. The backend caps counter depth at 3
 * (smartSellPolicy), so this covers real chains in full; the cap is a
 * defensive floor for width, not a data limit.
 */
const MAX_RAIL_PRIOR_ROUNDS = 2;

/**
 * Flat offer row for the Offers surface. Hairline-separated list row —
 * no card, no pill chrome. The offer amount is the row's dominant object
 * (trailing, largest money role in the row, tabular-nums): this is a list
 * of offers, and the amount is what the reader decides on. Status is a
 * single glyph + word in a semantic colour; expiry counts down against a
 * shared clock. The meta line names the actor who made this move (the
 * server returns a row per counter round, so "who" is data, not direction).
 *
 * Chain grammar: a row on a negotiation draws the earlier rounds as one
 * scannable rail — "£40 you → £45 Alice" — receding at meta weight while
 * the current amount holds the dominant slot. Reference grounding (Depop
 * 2.415 DEX): the buyer counter list renders one item binding per round
 * state over a shared binder, so round progression is row content; eBay
 * 6.280.0.4 does the same with OfferStatusItem per card. The trailing
 * amount is the chain's landing point — the rail states the movement,
 * the anchor states the value, and neither number is drawn twice.
 */
export function OfferRow({
  offer,
  direction,
  currentUserId,
  listingTitle,
  listingImageUri,
  counterpartyLabel,
  chain,
  nowMs,
  isActing,
  isReconciling,
  onPress,
  onAction,
}: OfferRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  // Hold copy comes from the `commerce` bundle on purpose: it is the same words
  // the order detail and checkout surfaces already use for the same deadline, so
  // one fact does not grow a fourth wording across three screens.
  const { t: tCommerce } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const countdown = resolveOfferCountdown(offer, nowMs);
  const status = countdown.displayStatus;
  const tone = statusTone(status, colors);
  const statusWord = t(offerStatusCopyKey(status));
  const actions = resolveOfferActions(offer, currentUserId, nowMs);
  const ownMove = offerAuthorId(offer) === currentUserId;
  const amount = formatFromFiat(offer.offerPriceGbp, 'GBP', { displayMode: 'fiat' });
  const authorLabel = ownMove ? t('offers:role.you') : counterpartyLabel;
  const timeLeft = countdown.isCounting
    ? formatOfferTimeLeft(offer.expiresAt, nowMs, t)
    : null;
  const awaitingMyResponse = !ownMove;
  // The note the round's author attached to this offer, when they wrote one.
  // It is part of the offer record (`metadata.offerMessage`), rendered here
  // as the author's words — never a badge, never a chip, just the note they
  // wrote, at the strength of a secondary line.
  const message = readOfferMessage(offer);
  // The optional reason a declined offer carries (`metadata.declineReason`).
  // The seller set it when they declined; the buyer who did not set it is the
  // one it serves — the "why" behind a bare "Declined". Literal copy keys per
  // branch keep the typed `t` honest; a reason outside the enum reads nothing.
  const declineReason = readDeclineReason(offer);
  const declineReasonLabel = (() => {
    switch (declineReason) {
      case 'too_low':
        return t('offers:declineReason.tooLow');
      case 'not_now':
        return t('offers:declineReason.notNow');
      case 'sold_elsewhere':
        return t('offers:declineReason.soldElsewhere');
      case 'other':
        return t('offers:declineReason.other');
      default:
        return null;
    }
  })();

  // The chain rail carries the movement: every round before this one,
  // oldest first. The current round is the trailing amount — drawing it a
  // second time in the rail would state the same number twice.
  const priorRounds = (chain ?? []).filter((round) => !round.isCurrent);
  const railOverflow = Math.max(0, priorRounds.length - MAX_RAIL_PRIOR_ROUNDS);
  const railRounds = priorRounds.slice(-MAX_RAIL_PRIOR_ROUNDS);
  const roundActorLabel = (authorId: string) =>
    authorId === currentUserId ? t('offers:role.you') : counterpartyLabel;
  const roundAmountLabel = (gbp: number) =>
    formatFromFiat(gbp, 'GBP', { displayMode: 'fiat' });

  const metaParts: string[] = [authorLabel];
  if (offer.counterRound > 0) metaParts.push(t('offers:row.round', { round: offer.counterRound }));
  if (status === 'pending' && !awaitingMyResponse) metaParts.push(t('offers:row.awaitingReply'));
  if (status === 'accepted' && offer.orderId) metaParts.push(t('offers:row.orderPlaced'));
  if (isPrivateOfferRow(offer)) metaParts.push(t('offers:row.privateOffer'));

  // "Accepted" is only a deal while the checkout hold stands, and the server
  // says on this row whether it does. The words are the ones the order and
  // checkout surfaces already use for the same fact (`commerce:order.hold*`) —
  // one fact, one wording, so a buyer is not told three different things about
  // the same deadline. A row with no reservation renders nothing here.
  // Keyed on the viewer's ROLE in the row, not the segment direction: a
  // seller reading their own private offer under Sent is still the seller
  // side of the hold ("held for the buyer"), and only the buyer is told to
  // pay before it lapses.
  const hold = resolveOfferHold(offer, nowMs);
  const viewerIsSeller = offer.sellerId === currentUserId;
  const holdMessage = status !== 'accepted' || hold.state === null
    ? null
    : hold.state === 'lapsed'
      ? tCommerce(viewerIsSeller ? 'order.holdSellerLapsed' : 'order.holdBuyerLapsed')
      : hold.expiresAt
        ? tCommerce(viewerIsSeller ? 'order.holdSellerUntil' : 'order.holdBuyerUntil', {
            time: formatTime(hold.expiresAt),
          })
        : null;
  const holdLapsed = hold.state === 'lapsed';

  // The rail is content, so it is announced: the earlier rounds it shows,
  // and the count it collapsed when the chain runs longer than the rail.
  const railA11y = railRounds.length > 0
    ? `${t('offers:row.historyLabel')} ${[
        ...(railOverflow > 0
          ? [t('offers:row.earlierCount', { defaultValue: '{{count}} earlier', count: railOverflow })]
          : []),
        ...railRounds.map((round) => `${roundAmountLabel(round.amountGbp)} ${roundActorLabel(round.authorId)}`),
      ].join(', ')}`
    : '';

  const a11y = `${listingTitle ?? t('offers:row.listingFallback')} — ${direction === 'received' ? t('offers:row.from') : t('offers:row.to')} ${counterpartyLabel}, offer ${amount}, ${statusWord}, ${metaParts.join(', ')}${railA11y ? `, ${railA11y}` : ''}${timeLeft ? `, ${timeLeft}` : ''}${holdMessage ? `, ${holdMessage}` : ''}${message ? `, ${t('offers:row.message', { defaultValue: 'Message' })}: ${message}` : ''}`;

  return (
    <View style={styles.row}>
      <AnimatedPressable
        style={styles.rowMain}
        onPress={() => onPress(offer)}
        disabled={isActing}
        activeOpacity={0.7}
        scaleValue={0.985}
        hapticFeedback={isActing ? undefined : "light"}
        accessibilityRole="button"
        accessibilityLabel={a11y}
        accessibilityHint={t('offers:row.openHint')}
        accessibilityState={{ disabled: isActing }}
      >
        {listingImageUri ? (
          <CachedImage uri={listingImageUri} style={styles.thumb} contentFit="cover" />
        ) : (
          <View style={[styles.thumb, styles.thumbFallback]} accessible={false}>
            <AppIcon name="pricetag-outline" size="lg" color="textMuted" decorative />
          </View>
        )}
        <View style={styles.body}>
          <Text style={styles.title} numberOfLines={1}>
            {listingTitle ?? t('offers:row.listingFallback')}
          </Text>
          <View style={styles.metaRow}>
            <AppIcon name={tone.icon} size="micro" color={tone.color} accessible={false} />
            <Text style={[styles.metaStatus, { color: tone.color }]}>{statusWord}</Text>
            <Text style={styles.meta} numberOfLines={1}>
              {` · ${metaParts.join(' · ')}`}
            </Text>
          </View>
          {declineReasonLabel ? (
            // The decline's "why", at secondary strength under the status — the
            // buyer's signal for a bare "Declined". One line; the negotiation
            // thread carries the full context.
            <Text
              style={styles.declineReason}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            >
              {declineReasonLabel}
            </Text>
          ) : null}
          {message ? (
            // The author's own note, quoted at secondary strength. Two lines
            // is what a row can carry; the full note is one tap away in the
            // negotiation thread the row opens.
            <Text
              style={styles.message}
              numberOfLines={2}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            >
              {message}
            </Text>
          ) : null}
          {isReconciling ? (
            // Unknown-outcome marker (§37.7): the lifecycle tap's response
            // was dropped — the row is quiet-checking, not silently pending.
            // One warning-toned line on the holdLine grammar (an icon that
            // is not announced on its own, text legible at large system
            // text); no new chrome family, no motion. The row keeps its
            // server status and its actions stay retap-safe.
            <View
              style={styles.holdLine}
              accessible
              accessibilityLiveRegion="polite"
              accessibilityLabel={t('offers:make.recovery.checking')}
            >
              <AppIcon
                name="sync-outline"
                size="micro"
                color={colors.warningText}
                accessible={false}
              />
              <Text
                style={[styles.holdText, { color: colors.warningText }]}
                numberOfLines={2}
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
              >
                {t('offers:make.recovery.checking')}
              </Text>
            </View>
          ) : null}
          {railRounds.length > 0 ? (
            // The counter chain, scannable: amount + actor per earlier
            // round with a hairline arrow between moves, receding at meta
            // weight while the trailing amount holds the dominant slot.
            <View
              style={styles.chainRail}
              accessible
              accessibilityLabel={railA11y}
            >
              {railOverflow > 0 ? (
                <Text style={styles.chainOverflow}>
                  {t('offers:row.earlierCount', { defaultValue: '{{count}} earlier', count: railOverflow })}
                </Text>
              ) : null}
              {railRounds.map((round, index) => (
                <React.Fragment key={round.id}>
                  {index > 0 ? (
                    <AppIcon
                      name="arrow-forward"
                      size="micro"
                      color="textMuted"
                      accessible={false}
                      decorative
                    />
                  ) : null}
                  <Text style={styles.chainRound} numberOfLines={1}>
                    {`${roundAmountLabel(round.amountGbp)} ${roundActorLabel(round.authorId)}`}
                  </Text>
                </React.Fragment>
              ))}
            </View>
          ) : null}
          {holdMessage ? (
            <View
              style={styles.holdLine}
              accessible
              accessibilityLiveRegion="polite"
              accessibilityLabel={holdMessage}
            >
              <AppIcon
                name="clock"
                size="micro"
                color={holdLapsed ? 'warningText' : 'textMuted'}
                accessible={false}
              />
              <Text
                style={[styles.holdText, { color: holdLapsed ? colors.warningText : colors.textMuted }]}
                numberOfLines={2}
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
              >
                {holdMessage}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.trailing}>
          <Text style={styles.amount} numberOfLines={1}>{amount}</Text>
          {timeLeft ? (
            <Text style={[styles.expiry, { color: expiryToneColor(offer.expiresAt, nowMs, colors) }]}>
              {timeLeft}
            </Text>
          ) : null}
        </View>
      </AnimatedPressable>

      {actions.length > 0 ? (
        <View style={styles.actionsRow}>
          {actions.map((action) => {
            const label = t(offerActionCopyKey(action, ownMove));
            return (
              <Pressable
                key={action}
                style={({ pressed }) => [styles.actionBtn, pressed && styles.actionBtnPressed]}
                onPress={() => onAction(offer, action)}
                disabled={isActing}
                hitSlop={HitSlop.around(IconSize.compact)}
                accessibilityRole="button"
                accessibilityLabel={`${label} — ${listingTitle ?? t('offers:row.listingFallback')}, ${amount}`}
                accessibilityState={{ disabled: isActing, busy: isActing }}
              >
                <Text
                  style={[
                    styles.actionText,
                    action === 'accept' && { color: colors.brand, fontFamily: TypographyV2.bodyStrong.fontFamily },
                    action === 'counter' && { color: colors.textPrimary },
                    (action === 'decline' || action === 'cancel') && { color: colors.textSecondary },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

// ── helpers ────────────────────────────────────────────────────────────

function statusTone(
  status: ListingOfferStatus,
  colors: ThemeColors,
): { color: string; icon: IoniconsGlyphName } {
  switch (status) {
    case 'accepted':
      return { color: colors.successText, icon: 'checkmark-circle-outline' };
    case 'declined':
      return { color: colors.textMuted, icon: 'close-circle-outline' };
    case 'expired':
      return { color: colors.warningText, icon: 'time-outline' };
    case 'cancelled':
      return { color: colors.textMuted, icon: 'remove-circle-outline' };
    case 'countered':
      return { color: colors.brand, icon: 'trade' };
    case 'pending':
    default:
      return { color: colors.textSecondary, icon: 'hourglass-outline' };
  }
}

function expiryToneColor(expiresAt: string, nowMs: number, colors: ThemeColors): string {
  const ms = Date.parse(expiresAt) - nowMs;
  if (!Number.isFinite(ms) || ms <= 0) return colors.textMuted;
  if (ms <= 60 * 60 * 1000) return colors.dangerText;
  if (ms <= 12 * 60 * 60 * 1000) return colors.warningText;
  return colors.textMuted;
}

// ── styles ─────────────────────────────────────────────────────────────

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    row: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    // Media at ThumbSize.row, row at RowGeometry.withMedia: 48 + Space.xs x2 = 56. The thumbnail is 4pt
    // larger and the row 12pt shorter than the 44pt media plus Space.md padding that used to drive it.
    rowMain: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd,
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs,
      minHeight: RowGeometry.withMedia,
    },
    thumb: {
      width: ThumbSize.row,
      height: ThumbSize.row,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
    },
    thumbFallback: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: {
      flex: 1,
      gap: Space.xxs,
      minWidth: 0,
    },
    title: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    metaStatus: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
    meta: {
      flexShrink: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary,
    },
    // The chain rail: one line, arrows between moves, earlier rounds a
    // step below the dominant amount. A round the rail collapsed behind
    // the prefix reads as muted metadata — it is history, not the decision.
    chainRail: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.xxs,
    },
    chainRound: {
      flexShrink: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    chainOverflow: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
    },
    // The offer note: the author's words at meta strength — a note someone
    // wrote is content, not a footnote.
    message: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary,
      marginTop: Space.xxs,
    },
    // The decline reason: the "why" under a bare "Declined", a shade quieter
    // than the author's note — context for the status, not its headline.
    declineReason: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      marginTop: Space.xxs,
    },
    // Same shape as OrderHoldNotice: an icon that is not announced on its own,
    // and text that stays legible at large system text.
    holdLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.xxs,
    },
    holdText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      fontVariant: ['tabular-nums'],
    },
    trailing: {
      alignItems: 'flex-end',
      gap: Space.xxs,
    },
    // The row's dominant object. A list of offers is read by its amounts —
    // priceList is the published card/row money role, one clear step above
    // the title's bodyStrong, so the thumbnail test reads a column of
    // prices, not a column of identical text rows.
    amount: {
      fontSize: TypographyV2.priceList.size,
      lineHeight: TypographyV2.priceList.lineHeight,
      fontFamily: TypographyV2.priceList.fontFamily,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    expiry: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      fontVariant: ['tabular-nums'],
    },
    actionsRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: Space.lg,
      paddingHorizontal: Space.md,
      paddingBottom: Space.xs,
    },
    actionBtn: {
      minHeight: Control.row,
      justifyContent: 'center',
      paddingHorizontal: Space.xs,
    },
    actionBtnPressed: {
      opacity: 0.6,
    },
    actionText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
  });
