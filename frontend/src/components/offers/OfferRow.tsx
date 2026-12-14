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
import { isLikerOffer, offerAuthorId, readOfferMessage } from './offerChains';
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
  /** 'received' — the viewer sells the listing; 'sent' — the viewer buys. */
  direction: 'received' | 'sent';
  currentUserId: string | undefined;
  /** Resolved listing title; undefined while the record is loading. */
  listingTitle?: string | null;
  listingImageUri?: string | null;
  /** Resolved counterparty display name, or an honest role fallback. */
  counterpartyLabel: string;
  /**
   * Pre-computed "£18 you · £24 Alice" line for the rounds before this
   * row in its counter chain (see offerChains.chainHistorySummary).
   * Null when the row opens the negotiation.
   */
  chainSummary?: string | null;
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
 * Flat offer row for the Offers surface. Hairline-separated list row —
 * no card, no pill chrome. Status is a single glyph + word in a semantic
 * colour; money is tabular-nums; expiry counts down against a shared clock.
 * The meta line names the actor who made this move (the server returns a
 * row per counter round, so "who" is data, not direction), and a second
 * muted line carries the prior rounds when this row sits on a chain.
 */
export function OfferRow({
  offer,
  direction,
  currentUserId,
  listingTitle,
  listingImageUri,
  counterpartyLabel,
  chainSummary,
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

  const metaParts: string[] = [authorLabel];
  if (offer.counterRound > 0) metaParts.push(t('offers:row.round', { round: offer.counterRound }));
  if (status === 'pending' && !awaitingMyResponse) metaParts.push(t('offers:row.awaitingReply'));
  if (status === 'accepted' && offer.orderId) metaParts.push(t('offers:row.orderPlaced'));
  if (isLikerOffer(offer)) metaParts.push(t('offers:row.privateOffer'));

  // "Accepted" is only a deal while the checkout hold stands, and the server
  // says on this row whether it does. The words are the ones the order and
  // checkout surfaces already use for the same fact (`commerce:order.hold*`) —
  // one fact, one wording, so a buyer is not told three different things about
  // the same deadline. A row with no reservation renders nothing here.
  const hold = resolveOfferHold(offer, nowMs);
  const holdMessage = status !== 'accepted' || hold.state === null
    ? null
    : hold.state === 'lapsed'
      ? tCommerce(direction === 'received' ? 'order.holdSellerLapsed' : 'order.holdBuyerLapsed')
      : hold.expiresAt
        ? tCommerce(direction === 'received' ? 'order.holdSellerUntil' : 'order.holdBuyerUntil', {
            time: formatTime(hold.expiresAt),
          })
        : null;
  const holdLapsed = hold.state === 'lapsed';

  const a11y = `${listingTitle ?? t('offers:row.listingFallback')} — ${direction === 'received' ? t('offers:row.from') : t('offers:row.to')} ${counterpartyLabel}, offer ${amount}, ${statusWord}, ${metaParts.join(', ')}${timeLeft ? `, ${timeLeft}` : ''}${holdMessage ? `, ${holdMessage}` : ''}${message ? `, ${t('offers:row.message', { defaultValue: 'Message' })}: ${message}` : ''}`;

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
          {chainSummary ? (
            <Text style={styles.history} numberOfLines={1}>
              {`${t('offers:row.historyLabel')} ${chainSummary}`}
            </Text>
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
    history: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    // The offer note: the author's words at meta strength, one step above the
    // muted history line — a note someone wrote is content, not a footnote.
    message: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary,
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
    amount: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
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
