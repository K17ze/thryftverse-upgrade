import React, { useMemo } from 'react';
import { View, Text, StyleSheet, AccessibilityActionEvent, AccessibilityActionInfo } from 'react-native';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { resolveStatusAccent, type StatusAccent } from '../../theme/statusAccents';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  NotificationRowBase,
  NotificationThumbnail,
  NotificationStatusIcon,
  createRowTextStyles,
  type NotificationInlineAction } from './NotificationRowBase';
import { removeRepeatedHeadline } from './notificationCopy';
import { FontFamily, Radius, Space } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { readPayloadNumber, type NotificationEventV2 } from '../../services/notificationsApi';

// ---------------------------------------------------------------------------
// CommerceNotificationRow — order lifecycle events
// ---------------------------------------------------------------------------
// Covers every union member whose registry semanticRole is 'commerce':
// order_* lifecycle + parcel/verification events, offer_*, dispatch_extension_*,
// smart_sell_decision, support_case_opened, price_drop, saved_search_match.
// Each event type owns a distinct icon metaphor; the default (receipt) is
// reserved for genuinely unregistered commerce-role events only.
// Layout (media-first, 2026-12-07 pass): the ordered item's photo leads the
// row when the payload carries one; the order-status glyph is the fallback
// for entity-less events. Title → status + object → lifecycle progress →
// time read as one object; the quiet verb sits in the row's trailing slot.
//
// The lifecycle progress strip is the Depop/Grailed 2026 shipping-update
// pattern: a compact 4-step indicator (Placed → Paid → Shipped → Delivered)
// that lets a buyer glance at where their order is without opening it. For
// sellers, the same strip makes "needs shipping" states obvious.
// ---------------------------------------------------------------------------

export interface CommerceNotificationRowProps {
  event: NotificationEventV2;
  time: string;
  aggregatedCount?: number;
  isUnread?: boolean;
  onPress: () => void;
  /** Quiet action affordance — rendered under the body when the event
   *  requires action and a route resolved (e.g. "Dispatch now"). */
  actionLabel?: string;
  onActionPress?: () => void;
  /** Structured inline verbs (route-contract actions[]) — replaces the
   *  single actionLabel affordance when present. */
  inlineActions?: NotificationInlineAction[];
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
}

interface CommerceVisual {
  icon: IoniconsGlyphName;
  accentKey: StatusAccent;
  statusLabel: string;
}

/** The app's namespaced t — keys resolve against the notifications
 *  namespace (plus common), not the legacy flat translation namespace. */
type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

/**
 * Per-type icon/accent/label resolution for commerce-role events. Exported so
 * the coverage test can audit every commerce union member without rendering.
 * The default branch is reached only by event types absent from the union
 * (server drift) — every registered type resolves a mark of its own category.
 *
 * What changed here, and on what evidence. Six reference APKs were measured with
 * `aapt2 dump resources` (2026-11-08): Depop ships 2,876 drawables and six
 * notification marks, of which the two product-specific ones are
 * `ic_shipping_notification` and `ic_saved_search_notification`; eBay ships
 * `uir_ic_notification_24`; Snapchat ships none. One drawing per *category*, the
 * state carried by colour and copy. This family had a different picture per event,
 * including a car, an aeroplane and a bicycle for three stages of one parcel's
 * journey, a bandage for a damaged parcel, a cube for a lost one, a life-ring for an
 * opened case, and a repeated loop for a relisted item. The journey stages now share
 * the house dispatch mark and are told apart by the accent they already had; the
 * parcel states use the house parcel; a case uses the house case. Ideas that are
 * genuinely universal — a countdown, a calendar, a cancelled cross — stay borrowed.
 */
export function resolveCommerceVisual(eventType: NotificationEventV2['eventType'], t: AppTFunction): CommerceVisual {
  const label = (key: string) => String(t(`rows.commerce.${key}`));
  switch (eventType) {
    case 'order_created':
      return { icon: 'bag-outline', accentKey: 'brand', statusLabel: label('newOrder') };
    case 'order_paid':
      return { icon: 'card-outline', accentKey: 'successText', statusLabel: label('paid') };
    case 'order_dispatched':
      // One parcel, three stages. The stage is the sentence and the accent; the mark
      // is the shipping noun itself, which is the only shipping mark Depop ships.
      return { icon: 'dispatch', accentKey: 'commerceTrust', statusLabel: label('dispatched') };
    case 'order_in_transit':
      return { icon: 'dispatch', accentKey: 'commerceTrust', statusLabel: label('inTransit') };
    case 'order_out_for_delivery':
      return { icon: 'dispatch', accentKey: 'warningText', statusLabel: label('outForDelivery') };
    case 'order_delivered':
      // Double-check = completed handoff; distinct from offer_accepted's single check.
      return { icon: 'checkmark-done-circle-outline', accentKey: 'successText', statusLabel: label('delivered') };
    case 'order_cancelled':
      return { icon: 'close-circle-outline', accentKey: 'dangerText', statusLabel: label('cancelled') };
    case 'order_refunded':
      // Defensive: the registry files order_refunded under 'financial' — this
      // case only fires if a wire semanticRole overrides the mirror.
      return { icon: 'cash-outline', accentKey: 'warningText', statusLabel: label('refunded') };
    case 'order_dispatch_sla_breach':
      return { icon: 'alert-circle-outline', accentKey: 'dangerText', statusLabel: label('dispatchOverdue') };
    case 'order_delivery_failed':
      return { icon: 'warning-outline', accentKey: 'dangerText', statusLabel: label('deliveryFailed') };
    case 'order_parcel_lost':
      // The parcel, in the failure accent — the house parcel noun rather than an
      // abstract cube, which is what the app actually has.
      return { icon: 'box', accentKey: 'dangerText', statusLabel: label('parcelLost') };
    case 'order_parcel_damaged':
      // The parcel reached the buyer damaged: the journey mark in the failure accent,
      // not a bandage. Nothing in this product is a bandage.
      return { icon: 'dispatch', accentKey: 'dangerText', statusLabel: label('parcelDamaged') };
    case 'price_drop':
      // The house recording mark, which is direction-neutral on purpose: this row
      // prints a signed percentage, and a downward arrow restated it as a guess —
      // the exact mismatch HouseGlyphs.tsx:12-13 records.
      return { icon: 'trending', accentKey: 'successText', statusLabel: label('priceDrop') };
    case 'saved_search_match':
      return { icon: 'search-outline', accentKey: 'brand', statusLabel: label('savedSearchMatch') };
    case 'interest_relisted':
      // The item itself, back — the house object noun in the brand accent.
      // The interest history is why this row is here; the glyph says what
      // changed, which is the listing returning.
      return { icon: 'box', accentKey: 'brand', statusLabel: label('interestRelisted') };
    case 'wanted_item_response':
      // "In Search Of" — a seller answered the recipient's demand request.
      // The megaphone is the demand noun itself (the board broadcasts what
      // buyers hunt for); the state rides the accent and copy, the reference
      // construction for one category — not a second mark invented for it.
      return { icon: 'megaphone', accentKey: 'brand', statusLabel: label('wantedResponse') };
    case 'wanted_item_match':
      // The same demand mark, in the calm opportunity accent: a new request
      // matches the recipient's stock. It routes to the wanted-item board,
      // so the copy names the demand, not a listing.
      return { icon: 'megaphone', accentKey: 'commerceTrust', statusLabel: label('wantedMatch') };
    case 'offer_created':
      return { icon: 'offer', accentKey: 'brand', statusLabel: label('newOffer') };
    case 'offer_countered':
      return { icon: 'trade', accentKey: 'warningText', statusLabel: label('counterOffer') };
    case 'offer_accepted':
      // The offer you made, in the settled accent. The same tag as `offer_created`,
      // which is how the reference rows handle an offer lifecycle: one noun, states by
      // colour. A separate checkmark made an accepted offer look like a validated field.
      return { icon: 'offer', accentKey: 'successText', statusLabel: label('offerAccepted') };
    case 'offer_declined':
      return { icon: 'offer', accentKey: 'dangerText', statusLabel: label('offerDeclined') };
    case 'offer_expired':
      return { icon: 'hourglass-outline', accentKey: 'warningText', statusLabel: label('offerExpired') };
    case 'offer_cancelled':
      return { icon: 'ban-outline', accentKey: 'warningText', statusLabel: label('offerCancelled') };
    case 'smart_sell_decision':
      // Automation acted for the seller — the bulb (auto/suggest), the
      // sanctioned replacement for the banned sparkles/AI metaphor
      // (AGENTS icon grammar §38.2), not a manual-offer tag.
      return { icon: 'bulb-outline', accentKey: 'brand', statusLabel: label('smartSell') };
    case 'coupon_blast':
      // The seller sent a coupon to a listing's likers — the house sending
      // mark (the backend's SendCouponActivity grammar). Not the offer tag:
      // a coupon is a perk that arrives, not a demand on the table.
      return { icon: 'send', accentKey: 'brand', statusLabel: label('couponBlast') };
    case 'support_case_opened':
      // A buyer opened an INR case on the order — the house case mark. A life-ring
      // depicted drowning, which is not a thing that happens to an order.
      return { icon: 'case', accentKey: 'warningText', statusLabel: label('caseOpened') };
    case 'dispatch_extension_proposed':
      return { icon: 'timer-outline', accentKey: 'warningText', statusLabel: label('extensionRequested') };
    case 'dispatch_extension_responded':
      return { icon: 'calendar-clear-outline', accentKey: 'brand', statusLabel: label('extensionUpdate') };
    case 'listing_auto_relisted':
      // The unsold item cycled back onto the rack — the house inventory mark, which is
      // the noun, rather than a loop icon standing for the word "again".
      return { icon: 'inventory', accentKey: 'brand', statusLabel: label('autoRelisted') };
    case 'order_verification_verdict':
      return { icon: 'protection', accentKey: 'brand', statusLabel: label('verificationResult') };
    case 'order_verification_decision_required':
      // The same mark in the waiting accent: a decision outstanding on a protected
      // order. This is the enabled/disabled pair the reference apps draw
      // (`ic_notifications_enabled` / `ic_notifications_disabled`), not a half-shield.
      return { icon: 'protection', accentKey: 'warningText', statusLabel: label('reviewVerification') };
    case 'order_verification_sla_breached':
      return { icon: 'time-outline', accentKey: 'warningText', statusLabel: label('verificationDelayed') };
    default:
      return { icon: 'receipt-outline', accentKey: 'brand', statusLabel: label('orderUpdate') };
  }
}

/**
 * Order lifecycle steps — the canonical buyer journey.
 * Each active event maps to the step the order has reached.
 */
type LifecycleStep = 'placed' | 'paid' | 'shipped' | 'delivered';
const LIFECYCLE_STEPS: LifecycleStep[] = ['placed', 'paid', 'shipped', 'delivered'];
const lifecycleLabel = (step: LifecycleStep, t: AppTFunction): string =>
  String(t(`rows.commerce.lifecycle.${step}`));

/** Resolve the current lifecycle step for an event. Terminal/cancelled states return null. */
function resolveLifecycleStep(eventType: NotificationEventV2['eventType']): LifecycleStep | null {
  switch (eventType) {
    case 'order_created':
      return 'placed';
    case 'order_paid':
      return 'paid';
    case 'order_dispatched':
    case 'order_in_transit':
    case 'order_out_for_delivery':
      return 'shipped';
    case 'order_delivered':
      return 'delivered';
    default:
      return null; // cancelled / refunded / generic — no progress strip
  }
}

/** Compact 4-segment progress strip. Completed segments are filled dots;
 *  incomplete segments are hollow dots; the active segment shows the accent
 *  colour plus its label. Only the current step is labelled, reducing height. */
function OrderLifecycleStrip({
  currentStep,
  accentColor,
  colors }: {
  currentStep: LifecycleStep;
  accentColor: string;
  colors: ThemeColors;
}) {
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStripStyles(colors), [colors]);
  const currentIndex = LIFECYCLE_STEPS.indexOf(currentStep);

  return (
    <View style={styles.strip} accessibilityLabel={t('a11y.orderProgress', { label: lifecycleLabel(currentStep, t) })}>
      {LIFECYCLE_STEPS.map((step, i) => {
        const isComplete = i < currentIndex;
        const isActive = i === currentIndex;
        return (
          <View key={step} style={styles.segment}>
            <View
              style={[
                styles.bar,
                isComplete && styles.barComplete,
                isActive && { backgroundColor: accentColor },
              ]}
            />
            {isActive ? (
              <Text
                style={[styles.label, { color: accentColor, fontFamily: FontFamily.semibold }]}
                numberOfLines={1}
              >
                {lifecycleLabel(step, t)}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

export function CommerceNotificationRow({
  event,
  time,
  aggregatedCount,
  isUnread = !event.readAt,
  onPress,
  actionLabel,
  onActionPress,
  inlineActions,
  accessibilityActions,
  onAccessibilityAction }: CommerceNotificationRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const { currencySymbol } = useFormattedPrice();
  // The row family owns the title/body grammar — one record for all five
  // presenters, so no row can drift into a second type treatment.
  const styles = useMemo(() => createRowTextStyles(colors), [colors]);

  const visual = useMemo(() => resolveCommerceVisual(event.eventType, t), [event.eventType, t]);
  const accentColor = resolveStatusAccent(colors, visual.accentKey);

  // Object copy is role-aware: the family default object is the order, but a
  // listing-role object — a relisted item, a price-dropped listing — is not
  // the user's order, and "your order" is false copy for it. With no
  // structured label the row names the neutral item noun; the backend body
  // carries the real detail (item title, price) below.
  const objectLabel = event.objectRef?.label
    ?? (event.objectRef?.type === 'listing'
      ? t('rows.commerce.thisItem')
      : t('rows.commerce.yourOrder'));
  const objectImage = event.objectRef?.imageUrl ?? event.imageUrl ?? undefined;

  const lifecycleStep = useMemo(() => resolveLifecycleStep(event.eventType), [event.eventType]);
  const showProgress = lifecycleStep !== null;

  // Price-drop events carry the price movement as structured payload —
  // render "£old → £new" instead of a generic status line.
  const previousPrice = event.eventType === 'price_drop'
    ? readPayloadNumber(event.payload, 'previousPriceGbp')
    : undefined;
  const newPrice = event.eventType === 'price_drop'
    ? readPayloadNumber(event.payload, 'newPriceGbp')
    : undefined;
  const priceMovement = previousPrice != null && newPrice != null
    ? `${currencySymbol}${previousPrice.toFixed(2)} → ${currencySymbol}${newPrice.toFixed(2)}`
    : null;

  const titleText = event.title || visual.statusLabel;

  // The backend body carries the object's detail — item title and price for
  // a relist, the offer amount, the shipment line. The presenter used to
  // drop it and restate the status label, which duplicated the headline on
  // events whose title IS the status label: a wishlist relist read "Back in
  // stock" over "Back in stock · your order". Dedupe a restated headline
  // against the title the way the auction and social rows do, and prefer the
  // body when it carries detail the constructed line cannot restate.
  const rawBody = event.body?.trim();
  const bodyWithoutHeadline = rawBody
    ? removeRepeatedHeadline(rawBody, titleText) ?? removeRepeatedHeadline(rawBody, visual.statusLabel)
    : null;

  const description = priceMovement
    ? `${priceMovement} · ${objectLabel}`
    : bodyWithoutHeadline
      ?? (rawBody && rawBody !== titleText && rawBody !== visual.statusLabel
        ? rawBody
        : `${visual.statusLabel} · ${objectLabel}`);
  const accessibilityLabel = `${isUnread ? t('a11y.unread') : ''}${event.actorRef?.displayName ? `${event.actorRef.displayName}. ` : ''}${titleText}. ${description}. ${time}${showProgress ? `. ${t('a11y.progress', { label: lifecycleLabel(lifecycleStep!, t) })}` : ''}`;

  // Media-first: the ordered item's photo leads the row whenever the payload
  // carries one — a feed of repeated identical status glyphs reads as a debug
  // feed, not a product. The lifecycle glyph leads only when there is no
  // media, keeping the accentKey state contract (DEP-025: no glyph tile).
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

  return (
    <NotificationRowBase
      event={event}
      isUnread={isUnread}
      time={time}
      aggregatedCount={aggregatedCount}
      onPress={onPress}
      actionLabel={actionLabel}
      onActionPress={onActionPress}
      inlineActions={inlineActions}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      leading={leading}
      accessibilityLabel={accessibilityLabel}
    >
      <Text style={[styles.title, isUnread && styles.titleUnread]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
        {titleText}
      </Text>
      <Text style={styles.body} numberOfLines={showProgress ? 1 : 2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {description}
      </Text>
      {showProgress ? (
        <OrderLifecycleStrip
          currentStep={lifecycleStep!}
          accentColor={accentColor}
          colors={colors}
        />
      ) : null}
    </NotificationRowBase>
  );
}

function createStripStyles(colors: ThemeColors) {
  return StyleSheet.create({
    strip: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: Space.xs + 1,
      gap: Space.xs },
    segment: {
      flex: 1,
      gap: Space.xxs },
    bar: {
      height: 2,
      borderRadius: Radius.full,
      backgroundColor: colors.border },
    barComplete: {
      backgroundColor: colors.textMuted },
    label: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      marginTop: Space.xxs } });
}
