import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ViewStyle,
  StyleProp,
  AccessibilityActionEvent,
  AccessibilityActionInfo } from 'react-native';
import { resolveUtilityGlyph } from '../common/AppGlyph';
import { StatusIconChip } from '../common/StatusIconChip';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { IoniconsGlyphName, IconSizeKey } from '../../theme/iconTokens';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { Control, FontFamily, Radius, Space, Stroke } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import type { NotificationEventV2 } from '../../services/notificationsApi';

// ---------------------------------------------------------------------------
// Shared spacing primitives for notification rows
// ---------------------------------------------------------------------------
// Each role-specific row presenter composes this base for consistent spacing,
// unread indicator, timestamp, press handling, and action placement. The base
// provides the structural skeleton and owns where the quiet verb renders (one
// verb trails the row, a decision pair stacks compactly); the presenter fills
// in the role-specific leading visual — object media first, glyph fallback.
//
// REA grounding (2026-12-15, rea CLI 6.3.0 + JADX provider): Instagram's
// activity feed is a dedicated view-model-driven list —
// com.instagram.newsfeed.viewmodel.ActivityFeedViewModel with
// ActivityFeedRepository (class names survive the obfuscator; members are
// single-letter) — and Pinterest's notification list runs its unread state
// through ONE indicator primitive (GestaltIndicator, recorded in
// docs/reference/rea-research-pinterest-ebay-2026-12-08.md). The anatomy
// contract below is grounded in what both references demonstrably share —
// one leading-visual box per row, one quiet unread channel — plus Design.md
// C2 (dense rows: a 32–40pt identity column) and this repo's measured token
// tables. Degradation, stated honestly: decoded resource-name and Lottie
// evidence was NOT available in these APK distributions (both ship hashed
// res/ entries; TikTok's class-name search returns an unfiltered inventory),
// so no reference layout geometry is claimed as observed.
// ---------------------------------------------------------------------------

/**
 * The row family's single leading rung. Every leading visual — actor avatar,
 * status disc, object thumbnail — draws this box, so the identity column
 * never jitters between sizes as the feed scrolls (it carried a 40pt disc
 * and avatar beside 48pt media tiles: two geometries in one column, the
 * inconsistent-primitive tell). 40 is the rung the shared StatusIconChip
 * already draws (components/common/StatusIconChip.tsx — a 40pt disc owned
 * outside this family) and Design.md C2's dense-row band ("32–40pt
 * media/identity"); the 48pt `ThumbSize.row` rung belongs to media-led
 * conversation rows, not this identity-led dense list. Role lives in the
 * radius: person and status are discs (`Radius.full`), object media is a
 * compact rounded square (`Radius.md`).
 */
export const NotificationLeadingSize = 40;

/**
 * The row family's text grammar, owned in one place. All five role
 * presenters render their title/body through this factory — five private
 * copies of the same three styles (identical size, family and colour in
 * every one of them) let one row drift into a second treatment with no
 * test noticing. Role-specific extras (bid amounts, lifecycle strips) stay
 * local to their presenter and spread this record into their own sheet.
 */
export function createRowTextStyles(colors: ThemeColors) {
  return StyleSheet.create({
    /** Read rows state their headline quiet — the object copy carries the row. */
    title: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
      flexShrink: 1 },
    /** Unread is the one emphasis channel in the row: heavier face, primary ink.
     *  The corner dot (drawn by the base) is the second, quieter channel — two
     *  channels, never a badge storm (Design.md:271). */
    titleUnread: {
      color: colors.textPrimary,
      fontFamily: FontFamily.semibold },
    body: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary },
  });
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
  /** The feed supplies its current read state, including optimistic updates and grouped events. */
  isUnread?: boolean;
  /** Press handler for the row body. */
  onPress: () => void;
  /**
   * Quiet action affordance for action-required rows ("Dispatch now",
   * "Respond"). Rendered as a trailing text button on the row itself —
   * no pill chrome, no detached line under the body.
   */
  actionLabel?: string;
  onActionPress?: () => void;
  /**
   * Structured inline action verbs (route-contract `actions[]`). When
   * present they replace the single quiet actionLabel affordance. One verb
   * renders in the row's trailing slot, vertically centred; the two-verb
   * pair ("Accept" / "Decline") keeps the compact stacked treatment under
   * the row — two verbs do not fit one trailing column without crowding
   * the body. Presenters pass these only for verbs backed by a real
   * endpoint or declared route param; the base never invents actions.
   */
  inlineActions?: NotificationInlineAction[];
  /** Screen-reader actions for the row (mark read / delete) — forwarded to
   *  the row pressable so swipe gestures have non-gesture equivalents. */
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
  /** Leading visual — object media, actor avatar, or the status glyph
   *  fallback for entity-less events (rendered by presenter). */
  leading: React.ReactNode;
  /** A profile action is a separate control from the notification destination. */
  leadingAction?: { label: string; onPress: () => void };
  /** Main content — title + body + meta (rendered by presenter). */
  children: React.ReactNode;
  /** Accessibility label for the entire row. */
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
}

export function NotificationRowBase({
  event,
  time,
  aggregatedCount,
  isUnread = !event.readAt,
  onPress,
  actionLabel,
  onActionPress,
  inlineActions,
  accessibilityActions,
  onAccessibilityAction,
  leading,
  leadingAction,
  children,
  accessibilityLabel,
  style }: NotificationRowBaseProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const leadingVisual = (
    <View style={styles.leading} accessible={false} importantForAccessibility="no-hide-descendants">
      {leading}
      {isUnread ? <View style={styles.unreadDot} testID="notification-unread-indicator" /> : null}
    </View>
  );
  const actions = inlineActions?.length
    ? inlineActions.slice(0, 2)
    : actionLabel && onActionPress ? [{ id: 'open', label: actionLabel, onPress: onActionPress }] : [];
  // One verb belongs to the row: it renders in the trailing slot, vertically
  // centred beside the body, so the action reads as part of the notification
  // instead of a detached indented line below it (the "bot feed" anatomy the
  // 2026-12-07 device review flagged). Two verbs are a decision pair, not a
  // row affordance — they keep the compact stacked treatment under the row.
  const trailingAction = actions.length === 1 ? actions[0] : undefined;
  const stackedActions = actions.length === 2 ? actions : [];
  const label = aggregatedCount && aggregatedCount > 1
    ? [accessibilityLabel, t('a11y.aggregated', { count: aggregatedCount })].join('. ')
    : accessibilityLabel;

  return (
    <View style={[styles.rowShell, style]}>
      <View style={styles.rowMain}>
        {leadingAction ? (
          <AnimatedPressable
            style={styles.profileTarget}
            onPress={leadingAction.onPress}
            accessibilityRole="button"
            accessibilityLabel={leadingAction.label}
            hapticFeedback="light"
          >
            {leadingVisual}
          </AnimatedPressable>
        ) : null}
        <AnimatedPressable
          style={styles.openTarget}
          onPress={onPress}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityActions={accessibilityActions}
          onAccessibilityAction={onAccessibilityAction}
          hapticFeedback="light"
        >
          {leadingAction ? null : leadingVisual}
          <View style={styles.body}>
            {children}
            <View style={styles.metadata}>
              <Text style={styles.metadataText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{time}</Text>
              {/* The aggregation count is NOT repeated here as visible copy:
                  the row body already carries it ("Alex and 2 others liked
                  your item"), so a second "N similar notifications" line was
                  a restated label — the duplicate-heading tell. It stays in
                  the row's accessibilityLabel via `aggregatedCount` above. */}
            </View>
          </View>
        </AnimatedPressable>
        {trailingAction ? (
          <AnimatedPressable
            style={styles.trailingAction}
            onPress={trailingAction.onPress}
            accessibilityRole="button"
            accessibilityLabel={trailingAction.label}
            hapticFeedback="light"
          >
            <Text
              style={[styles.actionLabel, trailingAction.destructive && styles.actionLabelDestructive]}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            >
              {trailingAction.label}
            </Text>
          </AnimatedPressable>
        ) : null}
      </View>
      {stackedActions.length > 0 ? (
        <View style={styles.actions}>
          {stackedActions.map((action: NotificationInlineAction) => (
            <AnimatedPressable
              key={action.id}
              style={styles.actionButton}
              onPress={action.onPress}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              hapticFeedback="light"
            >
              <Text
                style={[styles.actionLabel, action.destructive && styles.actionLabelDestructive]}
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
              >
                {action.label}
              </Text>
            </AnimatedPressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Shared sub-components used by multiple row presenters
// ---------------------------------------------------------------------------

/** Rounded-square item thumbnail — the media-first leading visual of the
 *  row family (2026-12-07 notification-surface pass): when the event carries
 *  a real object image, the product photo leads the row and the status glyph
 *  is the fallback only for entity-less events. Renders only for a real
 *  image — never a glyph placeholder tile (DEP-025). The default size is the
 *  family's single leading rung (`NotificationLeadingSize`): the commerce and
 *  auction rows used to pass `Control.row` (48) here, drawing a larger tile
 *  than the avatar and status disc beside them in the same column — the
 *  2026-12-15 anatomy pass unified the column on the 40pt rung. */
export function NotificationThumbnail({
  uri,
  size = NotificationLeadingSize,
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
      glyph={resolveUtilityGlyph(icon)}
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
    rowShell: {
      paddingHorizontal: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    rowMain: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.sm },
    openTarget: {
      flex: 1,
      minWidth: 0,
      minHeight: 64,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.sm,
      paddingVertical: Space.xs,
    },
    profileTarget: { width: Control.row, minHeight: Control.row, marginTop: Space.smMd },
    leading: {
      width: Control.row,
      height: Control.row,
      alignItems: 'center',
      justifyContent: 'flex-start',
    },
    unreadDot: {
      position: 'absolute',
      top: 0,
      end: Space.xxs,
      width: Space.xsSm,
      height: Space.xsSm,
      borderRadius: Radius.full,
      backgroundColor: colors.brand,
      borderWidth: Stroke.standard,
      borderColor: colors.background,
    },
    body: { flex: 1, minWidth: 0, gap: Space.xxs },
    metadata: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Space.sm, alignItems: 'baseline' },
    metadataText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
    },
    // The single-verb quiet action: a trailing slot on the row itself,
    // vertically centred so the verb reads as part of the notification.
    // The 48pt box is the declared target (Control.row); the visible shape
    // is the text only — no pill, no fill (AGENTS §4: visible containment
    // must carry meaning).
    trailingAction: {
      minHeight: Control.row,
      minWidth: Control.row,
      alignSelf: 'center',
      justifyContent: 'center',
      alignItems: 'flex-end',
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: Space.md,
      paddingStart: Control.row + Space.sm,
    },
    actionButton: {
      minHeight: Control.row,
      minWidth: Control.row,
      justifyContent: 'center',
    },
    actionLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      color: colors.brand,
    },
    actionLabelDestructive: { color: colors.dangerText },
  });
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
