import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ViewStyle,
  StyleProp,
  AccessibilityActionEvent,
  AccessibilityActionInfo } from 'react-native';
import { StatusIconChip } from '../common/StatusIconChip';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { IoniconsGlyphName, IconSizeKey } from '../../theme/iconTokens';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { Control, FontFamily, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { NotificationEventV2 } from '../../services/notificationsApi';

// ---------------------------------------------------------------------------
// Shared spacing primitives for notification rows
// ---------------------------------------------------------------------------
// Each role-specific row presenter composes this base for consistent spacing,
// unread indicator, timestamp, and press handling. The base provides the
// structural skeleton; the presenter fills in the role-specific icon, image,
// and action button.
// ---------------------------------------------------------------------------

/**
 * Resolve a timestamp color based on recency.
 *
 * The color desaturates as time passes, drawing the eye to fresh activity:
 *   < 1 hour   → colors.brand         (fresh / active — the "spark")
 *   1–24 hours → colors.textSecondary (slightly elevated)
 *   1–7 days   → colors.textMuted     (neutral — current behaviour)
 *   7+ days    → colors.textMuted     (stays neutral)
 *
 * Edge cases:
 *   - Missing/invalid timestamp → textMuted (safe default)
 *   - Future timestamp          → brand (treat as fresh)
 */
function resolveTimestampColor(createdAt: string | null | undefined, colors: ThemeColors): string {
  if (!createdAt) return colors.textMuted;
  const then = new Date(createdAt).getTime();
  if (Number.isNaN(then)) return colors.textMuted;
  const hours = (Date.now() - then) / 36e5;
  if (hours < 1) return colors.brand;            // fresh (also covers future)
  if (hours < 24) return colors.textSecondary;   // recent
  return colors.textMuted;                       // 1–7 days and 7+ days
}

/**
 * A bound inline action verb for a notification row (RN-report G2). The
 * descriptor is resolved from the route contract (`route.actions[]`) or
 * derived client-side for backend-supported verbs; `onPress` is already
 * wired to the executor by the row presenter — the base only renders.
 */
export interface NotificationInlineAction {
  id: string;
  label: string;
  onPress: () => void;
  /** Destructive styling for decline-type verbs. */
  destructive?: boolean;
}

export interface NotificationRowBaseProps {
  /** The V2 notification event. */
  event: NotificationEventV2;
  /** Relative time string (pre-formatted by the screen). */
  time: string;
  /** Whether this row represents an aggregated group (count > 1). */
  aggregatedCount?: number;
  /** Whether this row is in the "Needs attention" section. */
  inAttentionSection?: boolean;
  /** Press handler for the row body. */
  onPress: () => void;
  /**
   * Quiet action affordance for action-required rows ("Dispatch now",
   * "Respond"). Rendered as a text button under the body — no pill chrome.
   * Presenters that render their own trailing action (auction, resolution)
   * leave these undefined.
   */
  actionLabel?: string;
  onActionPress?: () => void;
  /**
   * Structured inline action verbs (route-contract `actions[]`). When
   * present they replace the single quiet actionLabel affordance — up to
   * two verbs render side by side ("Accept" / "Decline"). Presenters pass
   * these only for verbs backed by a real endpoint or declared route
   * param; the base never invents actions.
   */
  inlineActions?: NotificationInlineAction[];
  /** Screen-reader actions for the row (mark read / delete) — forwarded to
   *  the row pressable so swipe gestures have non-gesture equivalents. */
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
  /** Leading visual — avatar, status icon, or thumbnail (rendered by presenter). */
  leading: React.ReactNode;
  /** Main content — title + body (rendered by presenter). */
  children: React.ReactNode;
  /** Optional trailing element (e.g. action button). */
  trailing?: React.ReactNode;
  /** Accessibility label for the entire row. */
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
}

export function NotificationRowBase({
  event,
  time,
  aggregatedCount,
  inAttentionSection = false,
  onPress,
  actionLabel,
  onActionPress,
  inlineActions,
  accessibilityActions,
  onAccessibilityAction,
  leading,
  children,
  trailing,
  accessibilityLabel,
  style }: NotificationRowBaseProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isUnread = !event.readAt;
  const timeColor = resolveTimestampColor(event.createdAt, colors);

  return (
    <AnimatedPressable
      style={[
        styles.row,
        isUnread && styles.rowUnread,
        inAttentionSection && styles.rowAttention,
        style,
      ]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      hapticFeedback="light"
    >
      {/* Leading visual slot — avatar/icon with unread dot at bottom-right */}
      <View style={styles.leadingWrap}>
        {leading}
        {isUnread ? <View style={styles.unreadDot} /> : null}
      </View>

      {/* Body — title + description + aggregated badge */}
      <View style={styles.body}>
        <View style={styles.contentHeaderRow}>
          <View style={styles.textContentWrap}>
            {children}
          </View>
          {/* Timestamp — right-aligned, top-right of the body column */}
          <Text
            style={[styles.time, { color: timeColor }]}
            accessibilityLabel={t('a11y.time', { time })}
          >
            {time}
          </Text>
        </View>
        {inlineActions && inlineActions.length > 0 ? (
          <View style={styles.inlineActionsRow}>
            {inlineActions.slice(0, 2).map((action) => (
              <AnimatedPressable
                key={action.id}
                style={[styles.actionButton, styles.inlineActionButton]}
                onPress={action.onPress}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                hapticFeedback="light"
              >
                <Text
                  style={[
                    styles.actionLabel,
                    action.destructive ? styles.actionLabelDestructive : null,
                  ]}
                  numberOfLines={1}
                >
                  {action.label}
                </Text>
              </AnimatedPressable>
            ))}
          </View>
        ) : actionLabel && onActionPress ? (
          <AnimatedPressable
            style={styles.actionButton}
            onPress={onActionPress}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            hapticFeedback="light"
          >
            <Text style={styles.actionLabel} numberOfLines={1}>
              {actionLabel}
            </Text>
          </AnimatedPressable>
        ) : null}
        {aggregatedCount && aggregatedCount > 1 ? (
          <View style={styles.metaRow}>
            <View
              style={styles.aggregatedBadge}
              accessibilityLabel={t('a11y.aggregated', { count: aggregatedCount })}
            >
              <Text style={styles.aggregatedText}>+{aggregatedCount - 1}</Text>
            </View>
          </View>
        ) : null}
      </View>

      {/* Trailing slot — action button or item thumbnail */}
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
    </AnimatedPressable>
  );
}

// ---------------------------------------------------------------------------
// Shared sub-components used by multiple row presenters
// ---------------------------------------------------------------------------

/** Rounded-square item thumbnail. Renders only for a real image: the
 *  reference feeds show images, never icon placeholders — a glyph tile in
 *  this slot duplicated the leading icon and read as list noise (2026-11-04
 *  notification-surface pass, DEP-025). */
export function NotificationThumbnail({
  uri,
  size = 40,
  colors }: {
  uri?: string;
  size?: number;
  colors: ThemeColors;
}) {
  const styles = useMemo(() => createThumbnailStyles(colors, size), [colors, size]);
  if (!uri) return null;
  return (
    <View style={styles.wrap}>
      <CachedImage
        uri={uri}
        style={styles.image}
        contentFit="cover"
      />
    </View>
  );
}

/**
 * Status icon — an accent glyph on a tinted circular chip.
 *
 * The chip is the event-category badge: a 40px disc tinted at ~14% of the
 * SAME accent the glyph carries, so every event family keeps its own hue and
 * the tint tracks the theme automatically (callers resolve `accentColor` per
 * theme; nothing here is a hardcoded rgba). This is the Depop/eBay
 * selling-notification grammar — and Pinterest Gestalt's icon-on-shape —
 * giving each row a coloured category badge instead of a floating outline.
 * The 40px disc matches the social avatar's silhouette so every leading
 * visual in the list has the same geometry.
 *
 * The disc itself is the shared `StatusIconChip` primitive — wallet/orders/
 * trade/commerce status surfaces render the same disc; this wrapper keeps the
 * notification call sites' API unchanged. The glyph is decorative: the row's
 * own accessibilityLabel carries the meaning. Pass `chip={false}` for the
 * legacy bare-glyph treatment.
 */
export function NotificationStatusIcon({
  icon,
  accentColor,
  size = 'lg',
  chip = true }: {
  icon: IoniconsGlyphName;
  accentColor: string;
  size?: IconSizeKey;
  /** Render the glyph on the tinted category disc. Defaults to true — the
   *  chip is the current row grammar; `false` restores the bare glyph for a
   *  call site that still needs it. */
  chip?: boolean;
}) {
  return (
    <StatusIconChip
      icon={icon}
      accentColor={accentColor}
      size={size}
      chip={chip}
    />
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.smPlus,
      paddingVertical: Space.smMd,
      paddingHorizontal: Space.md,
      minHeight: 64,
      backgroundColor: 'transparent',
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    // Unread is signalled ONLY by the unread dot on the leading element +
    // semibold title weight (applied by the presenter). No row tint —
    // a 6% grey wash across all unread rows creates "single grey background
    // slop" when every row is unread. Linear/Instagram/iOS Mail all use
    // dot + weight only, never a full-row tint.
    rowUnread: {},
    // Attention rows (action-required: outbid, dispute, ship order) use a
    // danger left border to distinguish them from plain unread rows.
    rowAttention: {
      borderLeftWidth: 2,
      borderLeftColor: colors.danger,
      paddingLeft: Space.md - 2 },
    leadingWrap: {
      position: 'relative',
      alignItems: 'center',
      justifyContent: 'center',
      paddingTop: Space.xxs },
    unreadDot: {
      position: 'absolute',
      top: 0,
      right: 0,
      width: Space.xsSm,
      height: Space.xsSm,
      borderRadius: Radius.full,
      backgroundColor: colors.brand,
      // Functional contrast ring — separates the dot from the underlying
      // avatar/image. Without this, a dark dot on a dark avatar area is
      // invisible. This is not decoration; it is contrast separation.
      borderWidth: Stroke.standard,
      borderColor: colors.background },
    body: {
      flex: 1,
      gap: Space.xxs },
    contentHeaderRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: Space.sm },
    textContentWrap: {
      flex: 1,
      flexDirection: 'column',
      gap: Space.xxs },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginTop: Space.xxs },
    time: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      flexShrink: 0,
      marginTop: Space.xxs },
    aggregatedBadge: {
      minWidth: Space.mdLg,
      height: Space.mdLg,
      borderRadius: Radius.full,
      paddingHorizontal: Space.xsSm,
      backgroundColor: colors.brand,
      alignItems: 'center',
      justifyContent: 'center' },
    aggregatedText: {
      // Small badge text — no dedicated token below meta; meta - 2 gives ~9px.
      fontSize: TypographyV2.meta.size - 2,
      fontFamily: FontFamily.bold,
      color: colors.background },
    // Quiet action affordance — a text button, not a pill (AGENTS.md §4).
    // Sits under the body copy so the row keeps its list silhouette. The box it
    // declares is the inline-control box `Control.hit` names after the
    // references' own dimen for this exact control — Pinterest's
    // `closeup_action_button_size` = 44dp, declared 25 times across 7 layouts —
    // so the action is pressable on its own geometry instead of borrowing the
    // row's. Padding gives the label a real target on all four sides rather
    // than reaching outside a 24pt box with a hitSlop.
    actionButton: {
      alignSelf: 'flex-start',
      marginTop: Space.xxs,
      minHeight: Control.hit,
      paddingVertical: Space.xs,
      paddingHorizontal: Space.sm,
      alignItems: 'center',
      justifyContent: 'center' },
    actionLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      color: colors.brand,
 },
    // Inline action verbs — same quiet text affordance as actionLabel, two
    // max side by side. No pill chrome (AGENTS.md anti-pattern); destructive
    // verbs take the danger ink so Decline never reads as a peer of Accept.
    inlineActionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      marginTop: Space.xxs },
    inlineActionButton: {
      marginTop: 0,
      paddingHorizontal: Space.md },
    actionLabelDestructive: {
      color: colors.dangerText },
    trailing: {
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: Control.hit,
      minHeight: Control.hit } });
}

function createThumbnailStyles(colors: ThemeColors, size: number) {
  return StyleSheet.create({
    wrap: {
      width: size,
      height: size,
      borderRadius: Radius.md,
      overflow: 'hidden',
      backgroundColor: 'transparent' },
    image: {
      width: '100%',
      height: '100%' } });
}
