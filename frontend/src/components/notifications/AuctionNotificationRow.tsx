import React, { useMemo } from 'react';
import { Text, StyleSheet, AccessibilityActionEvent, AccessibilityActionInfo } from 'react-native';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { resolveStatusAccent, type StatusAccent } from '../../theme/statusAccents';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import {
  NotificationRowBase,
  NotificationThumbnail,
  NotificationStatusIcon,
  createRowTextStyles,
  type NotificationInlineAction } from './NotificationRowBase';
import { removeRepeatedHeadline } from './notificationCopy';
import {
  Space,
  FontFamily } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import {
  readPayloadNumber,
  readPayloadString,
  type NotificationEventV2 } from '../../services/notificationsApi';

// ---------------------------------------------------------------------------
// AuctionNotificationRow — auction lifecycle events
// ---------------------------------------------------------------------------
// Covers every NotificationEventType the registry assigns semanticRole
// 'auction' — one distinct glyph per lifecycle event, never a shared flag:
//   bid ledger   auction_bid · auction_prebid · auction_bid_retracted
//   live stakes  auction_outbid · live_outbid · auction_ending_soon
//   outcomes     auction_won (+ second-chance variant) · auction_sold
//   no sale      auction_reserve_not_met · auction_cancelled
//   settlement   auction_sold_awaiting_payment · auction_payment_expired
// Layout (media-first, 2026-12-07 pass): the lot's photo leads the row when
// the payload carries one; the lifecycle glyph is the fallback only for
// entity-less events. Title → detail → bid amount → time read as one object;
// the quiet verb for action-required events sits in the row's trailing slot,
// never on a detached line below.
// ---------------------------------------------------------------------------

export interface AuctionNotificationRowProps {
  event: NotificationEventV2;
  time: string;
  aggregatedCount?: number;
  isUnread?: boolean;
  onPress: () => void;
  onAction?: () => void;
  /** Structured inline verbs (route-contract actions[]) — e.g. "Place bid"
   *  opening the bid sheet directly. Replaces the single action affordance
   *  when present. */
  inlineActions?: NotificationInlineAction[];
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
}

export interface AuctionVisual {
  icon: IoniconsGlyphName;
  /** Status accent from the one contract (`theme/statusAccents.ts`) — 'brand' carries the
   *  neutral/info events that have no outcome valence, and 'textSecondary' is reserved for the
   *  unregistered-legacy fallback below: colour carries STATE, never category (2026-11-04
   *  notification-surface pass — EBAY-018/DEP-025/VNT-055: all three references render feed
   *  glyphs monochrome and reserve colour for urgency). */
  accentKey: StatusAccent;
  urgencyLabel: string;
  actionLabel: string;
}

/** The app's namespaced t — keys resolve against the notifications
 *  namespace (plus common), not the legacy flat translation namespace. */
type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

/**
 * Resolve the glyph, accent and labels for an auction-role event.
 *
 * The construction, and why it is not one picture per event type:
 *
 *   The references do not draw a distinct mark per notification. Depop ships 2,876
 *   drawables and exactly six app-level notification marks — `ic_notification_default`,
 *   `ic_notifications`, `ic_notifications_enabled`, `ic_notifications_disabled`,
 *   `ic_shipping_notification`, `ic_saved_search_notification` (measured from
 *   `aapt2 dump resources` on the installed app, 2026-11-08). The category is drawn,
 *   the state is a variant or a colour, and the text carries the outcome. eBay,
 *   Pinterest, Instagram, Coinbase and Snapchat are the same or thinner.
 *
 *   This family used to answer every lifecycle event with a different borrowed
 *   picture — a trophy for a win, a medal for a second chance, a sad face for a loss,
 *   a flash for a live outbid, a radio for a lot going live, an hourglass for a payment
 *   window, an upward arrow for being outbid. Each of those depicts a feeling or an
 *   object standing in for the event, and none depicts the auction. Six of them are the
 *   novelty metaphors the icon grammar bans.
 *
 *   So the auction rows now draw the auction. `auction` is the house gavel; a settled
 *   outcome and an open one are told apart by the accent the registry already assigns,
 *   which is what the reference rows do. Where a lifecycle step is genuinely a
 *   universal idea — a countdown, a bookmark, an undo, a cancellation — the borrowed
 *   literal stays, because redrawing those would only make the system generic again.
 *   The literal allow-list below is asserted by `auctionNotificationGlyphMap.test.ts`,
 *   so a new borrowed metaphor fails the build instead of arriving as a new cartoon.
 */
export function resolveAuctionVisual(
  event: Pick<NotificationEventV2, 'eventType' | 'payload'>,
  t: AppTFunction,
): AuctionVisual {
  const urgency = (key: string) => String(t(`rows.auction.${key}`));
  const action = (key: string) => String(t(`actions.${key}`));
  switch (event.eventType) {
    case 'auction_outbid':
      // Another bidder is above you. The gavel, and the danger accent the registry
      // already assigns — the previous mark was an upward arrow, which depicts nobody
      // being above you and duplicated the row's own copy as a guess.
      return { icon: 'auction', accentKey: 'dangerText', urgencyLabel: urgency('outbid'), actionLabel: action('bidAgain') };
    case 'auction_won':
      // A second-chance offer reaches the next-highest bidder under eventType
      // 'auction_won' carrying payload.event 'auction_second_chance'
      // (backend workers/handlers/auctionSweepHandler.ts). That is an offer made to
      // you, so it wears the house offer tag; the outright win is the hammer having
      // fallen. A trophy and a medal are podium furniture — this app sells the lot, it
      // does not award it.
      return readPayloadString(event.payload, 'event') === 'auction_second_chance'
        ? { icon: 'offer', accentKey: 'successText', urgencyLabel: urgency('secondChance'), actionLabel: action('completePurchase') }
        : { icon: 'auction', accentKey: 'successText', urgencyLabel: urgency('won'), actionLabel: action('completePurchase') };
    case 'auction_ending_soon':
      return { icon: 'time-outline', accentKey: 'warningText', urgencyLabel: urgency('endingSoon'), actionLabel: action('placeBid') };
    case 'live_outbid':
      // A live-lot outbid routes to the live session, not AuctionDetail —
      // the action label names the real destination. Same mark as the static outbid:
      // the event is the same, the destination is not, and the row says which.
      return { icon: 'auction', accentKey: 'dangerText', urgencyLabel: urgency('outbid'), actionLabel: action('bidAgain') };
    case 'auction_bid':
      // A new bid on the seller's lot — registry 'info' demand signal, so the
      // accent stays brand-neutral instead of an alarm colour.
      return { icon: 'auction', accentKey: 'brand', urgencyLabel: urgency('newBid'), actionLabel: action('viewAuction') };
    case 'auction_prebid':
      // Same 'info' demand signal as auction_bid (an absentee commitment on a
      // scheduled lot) — brand-neutral accent, bookmark for "registered early".
      return { icon: 'bookmark-outline', accentKey: 'brand', urgencyLabel: urgency('prebid'), actionLabel: action('viewAuction') };
    case 'auction_bid_retracted':
      return { icon: 'return-down-back-outline', accentKey: 'warningText', urgencyLabel: urgency('bidRetracted'), actionLabel: action('viewAuction') };
    case 'auction_cancelled':
      // Dead auction — a broken outcome for bidders and watchers, so the
      // accent is the failure colour (matches commerce's order_cancelled).
      return { icon: 'close-circle-outline', accentKey: 'dangerText', urgencyLabel: urgency('cancelled'), actionLabel: action('viewAuction') };
    case 'auction_reserve_not_met':
      // Ended below the reserve. The reserve is the condition the sale is protected
      // behind, which is the same noun the bid-ladder preview marks with `protection`;
      // the previous mark was a downward arrow, which reads as a price having fallen
      // rather than a threshold not being reached.
      return { icon: 'protection', accentKey: 'warningText', urgencyLabel: urgency('reserveNotMet'), actionLabel: action('viewAuction') };
    case 'auction_sold_awaiting_payment':
      // The buyer's payment window is still running — the house mark for capital due
      // in, not an hourglass standing in for time passing. (The seller-side notice
      // 'auction_second_chance_seller' also arrives under this event type.)
      return { icon: 'deposit', accentKey: 'warningText', urgencyLabel: urgency('awaitingPayment'), actionLabel: action('viewAuction') };
    case 'auction_payment_expired':
      // The payment deadline elapsed — the sale fell through or rolled into
      // a second-chance offer, so the accent is the failure colour.
      return { icon: 'timer-outline', accentKey: 'dangerText', urgencyLabel: urgency('paymentExpired'), actionLabel: action('viewAuction') };
    case 'auction_sold':
      // Terminal sale state — payment confirmed / Buy Now completed. The seller's side
      // of the hammer falling is the parcel leaving, which is the house parcel; the
      // buyer's side is `auction` above. Same event family, two different readers.
      return { icon: 'box', accentKey: 'successText', urgencyLabel: urgency('sold'), actionLabel: action('viewAuction') };
    case 'auction_started':
      // The lot just went live — a time-boxed bidding opportunity, so the
      // accent carries urgency (warning) rather than failure or success.
      // The mark states what happened: the session is playing. 'radio-outline' was a
      // broadcast metaphor for a livestream lot.
      return { icon: 'play-circle-outline', accentKey: 'warningText', urgencyLabel: urgency('started'), actionLabel: action('placeBid') };
    case 'auction_lost':
      // The auction ended and this bidder did not win — the one genuine
      // loss outcome in the lifecycle, so the accent is the failure colour. The gavel
      // with the failure accent, not a sad face: the app does not have a face.
      return { icon: 'auction', accentKey: 'dangerText', urgencyLabel: urgency('lost'), actionLabel: action('viewAuction') };
    default:
      // An event type outside the current vocabulary — persisted legacy rows
      // predate the expanded auction names. The old behaviour painted these
      // rows as orange flags, which read as false urgency and as a broken
      // repeated glyph down the list (every legacy row looked identical).
      // The honest rendering is the neutral system mark: the row states
      // itself in its title; no colour, no implied warning.
      return { icon: 'information-circle-outline', accentKey: 'textSecondary', urgencyLabel: urgency('update'), actionLabel: action('viewAuction') };
  }
}

export function AuctionNotificationRow({
  event,
  time,
  aggregatedCount,
  isUnread = !event.readAt,
  onPress,
  onAction,
  inlineActions,
  accessibilityActions,
  onAccessibilityAction }: AuctionNotificationRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const { currencySymbol } = useFormattedPrice();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const visual = useMemo(() => resolveAuctionVisual(event, t), [event, t]);
  const accentColor = resolveStatusAccent(colors, visual.accentKey);

  const objectLabel = event.objectRef?.label ?? t('rows.auction.theAuction');
  const objectImage = event.objectRef?.imageUrl ?? event.imageUrl ?? undefined;

  // Structured bid data from the payload — never from prose text.
  const currentBid = readPayloadNumber(event.payload, 'currentBidGbp') ?? readPayloadNumber(event.payload, 'currentBid');
  const minimumNextBid = readPayloadNumber(event.payload, 'minimumNextBidGbp') ?? readPayloadNumber(event.payload, 'minimumNextBid');
  const currency = readPayloadString(event.payload, 'currency') ?? currencySymbol;

  const bidAmount = currentBid != null
    ? `${currency}${currentBid.toFixed(2)}`
    : minimumNextBid != null
      ? `${currency}${minimumNextBid.toFixed(2)}`
      : null;
  const bidPrefix = currentBid != null
    ? t('rows.auction.currentBid')
    : minimumNextBid != null
      ? t('rows.auction.nextBid')
      : null;

  // Deduplicate title vs body: Avoid repeating "Auction won" in both lines.
  const titleText = event.title || visual.urgencyLabel;
  const rawBody = event.body?.trim();
  const bodyWithoutHeadline = rawBody
    ? removeRepeatedHeadline(rawBody, titleText) ?? removeRepeatedHeadline(rawBody, visual.urgencyLabel)
    : null;
  const description = bodyWithoutHeadline ?? (
    rawBody && rawBody !== titleText && rawBody !== visual.urgencyLabel
      ? rawBody
      : objectLabel && objectLabel !== t('rows.auction.theAuction')
        ? objectLabel
        : event.objectRef?.label ?? t('rows.auction.update')
  );

  const accessibilityLabel = `${isUnread ? t('a11y.unread') : ''}${event.requiresAction ? t('a11y.actionRequired') : ''}${event.actorRef?.displayName ? `${event.actorRef.displayName}. ` : ''}${titleText}. ${description}${bidAmount ? `. ${bidPrefix} ${bidAmount}` : ''}. ${time}${event.requiresAction ? `. ${t('a11y.button', { label: visual.actionLabel })}` : ''}`;

  // Media-first: the lot's photo is the row's leading visual whenever the
  // payload carries one (objectRef.imageUrl ?? imageUrl — the wire contract
  // fields), because a feed of repeated identical glyphs reads as a debug
  // feed, not a product. The lifecycle glyph leads only when there is no
  // media, keeping the accentKey state contract and the house-glyph allow-list.
  // The thumbnail draws the family's single leading rung (default 40pt — the
  // explicit `Control.row` 48pt tile it replaced made this column two sizes
  // wide against the 40pt disc and avatar beside it).
  const leading = objectImage ? (
    <NotificationThumbnail
      uri={objectImage}
      colors={colors}
    />
  ) : (
    <NotificationStatusIcon
      icon={visual.icon}
      accentColor={accentColor}
    />
  );

  // The row action is the base's quiet text affordance in the trailing slot,
  // not a pill and not a detached line under the body: AGENTS.md names
  // "pills around every control" an anti-pattern, the reference feeds run
  // text actions (Depop's fragment_notification Compose feed and Vinted's
  // bell rows carry no in-list buttons — EBAY-018/DEP-025/VNT-055), and the
  // 2026-12-07 device review flagged the stacked action line as the row's
  // "bot looking" defect. One affordance for every action-required row is
  // also what stopped pills competing with the row's own title.
  return (
    <NotificationRowBase
      event={event}
      isUnread={isUnread}
      time={time}
      aggregatedCount={aggregatedCount}
      onPress={onPress}
      actionLabel={event.requiresAction ? visual.actionLabel : undefined}
      onActionPress={event.requiresAction ? (onAction ?? onPress) : undefined}
      inlineActions={inlineActions}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      leading={leading}
      accessibilityLabel={accessibilityLabel}
    >
      <Text style={[styles.title, isUnread && styles.titleUnread]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
        {titleText}
      </Text>
      <Text style={styles.body} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {description}
      </Text>
      {bidAmount ? (
        // The bid amount is the figure this row exists to report — it reflows
        // instead of ellipsising at large OS text (the financial tier's own
        // rule); the row grows with the value, default-scale geometry holds.
        <Text style={styles.bidAmount} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
          {bidPrefix} {bidAmount}
        </Text>
      ) : null}
    </NotificationRowBase>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Title/body grammar is owned by the row family (`createRowTextStyles`);
    // only the lot's bid amount is role-specific.
    ...createRowTextStyles(colors),
    bidAmount: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
      lineHeight: TypographyV2.body.lineHeight,
      fontVariant: ['tabular-nums'],
      marginTop: Space.xxs } });
}
