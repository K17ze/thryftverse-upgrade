import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  cancelAnimation } from 'react-native-reanimated';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { Motion } from '../../theme/motionTokens';
import { Space, Radius, Typography, Stroke, IconSize, ThumbSize, RowGeometry } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { SwipeableRow, type SwipeAction } from '../SwipeableRow';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { CommerceStatusTone } from '../../utils/conversationClassification';

/**
 * Delivery lifecycle of the LAST message in the conversation, when it was
 * authored by the current user. Derived upstream from the stored message's
 * `status`/`readStatus` — never fabricated:
 *  - 'sending'   → clock (muted) — optimistic/in-flight or reconciling
 *  - 'sent'      → single check (muted) — server-confirmed
 *  - 'delivered' → double check (muted) — only when a real receipt exists
 *  - 'read'      → double check (brand) — a readBy receipt from the recipient
 *  - 'failed'    → alert (danger) — known failure, retry from the thread
 * `undefined` means the last message isn't ours or its state is unknown —
 * the row then shows no glyph rather than claiming a state it can't prove.
 */
export type InboxDeliveryStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';

/**
 * The reply/offer mark the inbox row carries for the last turn, mirroring
 * eBay's `ReplyIcon.iconType` over
 * `REPLY_TYPE = {AI_REPLIED, NOT_REPLIED, USER_REPLIED, OFFER, NONE}`
 * (`com.ebay.mobile` 6.277.0.3, `ConversationCardConstants`, decoded from the
 * shipped DEX `<clinit>`). `OFFER` is its own member there and is drawn as its
 * own glyph here - it is never folded into a generic "replied" icon. `'none'`
 * and an absent prop draw nothing.
 */
export type InboxReplyKind =
  | 'ai_replied'
  | 'not_replied'
  | 'user_replied'
  | 'offer'
  | 'none';

/**
 * 56dp - the leading column the inbox row reserves for the thread avatar.
 * eBay's `ConversationCardConstants` (`com.ebay.mobile` 6.277.0.3, `<clinit>`)
 * sizes the avatar *container* at 56dp with 48dp art centred inside it.
 * No token in `designTokens.ts` owns this role - the two 56s there are a bar
 * height (`ChromeGeometry.tabBar`) and the utility-rail avatar
 * (`AvatarSize.lg`) - so the container is named here with its source rather
 * than borrowed from an unrelated rung. `InboxRow` reads it back to align the
 * row separator with the text column.
 */
export const INBOX_AVATAR_SLOT_WIDTH = 56;

/**
 * 8dp - eBay's unread indicator dot (`ConversationCardConstants`). A mark for
 * "unread" itself; two or more unread messages keep the count pill, which is
 * a different mark and not what this token sizes.
 */
export const INBOX_UNREAD_DOT_SIZE = Space.sm;

/**
 * 16dp - eBay's reply/offer glyph (`ReplyIcon` is declared at 16dp in
 * `ConversationCardConstants`). `IconSize.sm` is the ladder's 16pt rung; a
 * second 16 written here would be a number the icon scale cannot audit.
 */
export const INBOX_REPLY_GLYPH_SIZE = IconSize.sm;

interface ReplyGlyphSpec {
  name: keyof typeof Ionicons.glyphMap;
  color: string;
  /** Spoken form appended to the row's accessibility label. */
  a11y: string;
  filled?: boolean;
}

export interface InboxConversationRowProps {
  displayTitle: string;
  lastMessage: string;
  lastMessageTime: string;
  unread: boolean;
  unreadCount?: number;
  /** Delivery state of the user's own last message (see type docs). */
  deliveryStatus?: InboxDeliveryStatus;
  /**
   * Reply/offer mark for the last turn (eBay `ReplyIcon.iconType`). Absent or
   * `'none'` draws no glyph. Derived upstream from a real reply fact - the row
   * never guesses it.
   */
  replyKind?: InboxReplyKind;
  /**
   * A label the backend authored for this conversation (eBay
   * `Signal{type: REPEAT_BUYER}` `label`), rendered as a compact chip. Absent
   * draws nothing, and this row never invents a signal to fill the space.
   */
  signalLabel?: string;
  isPinned: boolean;
  isMuted: boolean;
  isGroup: boolean;
  memberCount?: number;
  draftText?: string;
  itemId?: string;
  itemThumbUri?: string | null;
  /** Server-projected listing thumbnail (context.listing.imageUrl). Shown
   *  as a 40×40 commerce context thumbnail on the right of the row. */
  contextThumbUri?: string | null;
  /** Compact commerce status label (e.g. "Offer pending", "Paid"). */
  commerceStatusLabel?: string | null;
  /** Visual tone for the commerce status badge. */
  commerceStatusTone?: CommerceStatusTone;
  avatarElement: React.ReactNode;
  isTyping?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  accessibilityHint?: string;
  swipeActions?: { left: SwipeAction; right: SwipeAction };
  /**
   * TestID for Maestro/automation semantic selectors. When provided,
   * passes through to the underlying Pressable so Maestro flows can
   * tapOn by id instead of brittle coordinate taps (P0.6).
   */
  testID?: string;
}

// ── TypingDots — iMessage-style animated three-dot typing indicator ──
// Three dots that pulse in sequence, creating a compact visual cue that
// someone is typing. Replaces the text "typing..." which reads as
// prototype-grade. Respects reduced motion (static dots, no animation).
function TypingDots({ color, size = 5 }: { color: string; size?: number }) {
  const { isEnabled } = useMotionConfig();
  const dot1 = useSharedValue(0.3);
  const dot2 = useSharedValue(0.3);
  const dot3 = useSharedValue(0.3);

  React.useEffect(() => {
    if (!isEnabled) return;
    const config = { duration: Motion.duration.crawl };
    dot1.value = withRepeat(
      withSequence(withTiming(1, { duration: Motion.duration.normal }), withTiming(0.3, config)),
      -1, false,
    );
    const t2 = setTimeout(() => {
      dot2.value = withRepeat(
        withSequence(withTiming(1, { duration: Motion.duration.normal }), withTiming(0.3, config)),
        -1, false,
      );
    }, 200);
    const t3 = setTimeout(() => {
      dot3.value = withRepeat(
        withSequence(withTiming(1, { duration: Motion.duration.normal }), withTiming(0.3, config)),
        -1, false,
      );
    }, 400);
    return () => { clearTimeout(t2); clearTimeout(t3); };
  }, [isEnabled, dot1, dot2, dot3]);

  const s1 = useAnimatedStyle(() => ({ opacity: dot1.value }));
  const s2 = useAnimatedStyle(() => ({ opacity: dot2.value }));
  const s3 = useAnimatedStyle(() => ({ opacity: dot3.value }));

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.xs }}>
      <Reanimated.View style={[{ width: size, height: size, borderRadius: size, backgroundColor: color }, s1]} />
      <Reanimated.View style={[{ width: size, height: size, borderRadius: size, backgroundColor: color }, s2]} />
      <Reanimated.View style={[{ width: size, height: size, borderRadius: size, backgroundColor: color }, s3]} />
    </View>
  );
}

function InboxConversationRowBase({
  displayTitle,
  lastMessage,
  lastMessageTime,
  unread,
  unreadCount,
  deliveryStatus,
  replyKind,
  signalLabel,
  isPinned,
  isMuted,
  isGroup,
  memberCount,
  draftText,
  itemId,
  itemThumbUri,
  contextThumbUri,
  commerceStatusLabel,
  commerceStatusTone = 'neutral',
  avatarElement,
  isTyping,
  onPress,
  onLongPress,
  accessibilityHint,
  swipeActions,
  testID }: InboxConversationRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const { isEnabled } = useMotionConfig();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const typingOpacity = useSharedValue(1);

  React.useEffect(() => {
    if (!isTyping || !isEnabled) {
      typingOpacity.value = 1;
      return;
    }

    typingOpacity.value = withRepeat(
      withSequence(
        withTiming(0.4, { duration: Motion.duration.slower }),
        withTiming(1, { duration: Motion.duration.slower }),
      ),
      -1,
      false,
    );

    return () => {
      cancelAnimation(typingOpacity);
    };
  }, [isTyping, isEnabled, typingOpacity]);

  const typingAnimStyle = useAnimatedStyle(() => ({
    opacity: typingOpacity.value }));

  // Commerce context thumbnail — prefer the server projection, fall back to
  // the legacy listing lookup. Shown whenever commerce context exists.
  const commerceThumbUri = contextThumbUri ?? (itemId ? itemThumbUri ?? null : null);
  const showCommerceThumb = !!commerceThumbUri;

  // The tint is a *fill* role; the label is painted from the readable *Text*
  // role. `success`/`warning`/`danger` as badge ink measure 2.04 / 2.82 / 2.07
  // on their own tints (dark danger and success; light warning) — a status word
  // is text, so it takes `*Text` (color.md CO-1/CO-3). Brand is a text-safe
  // role already and keeps its tint pairing.
  const toneColors: Record<CommerceStatusTone, { bg: string; fg: string }> = {
    brand: { bg: colors.brandSubtle, fg: colors.brand },
    success: { bg: colors.successSubtle, fg: colors.successText },
    warning: { bg: colors.warningSubtle, fg: colors.warningText },
    danger: { bg: colors.dangerSubtle, fg: colors.dangerText },
    neutral: { bg: colors.surfaceAlt, fg: colors.textSecondary },
  };
  const tone = toneColors[commerceStatusTone] ?? toneColors.neutral;

  // Delivery glyph — one small status mark before the preview, matching the
  // thread's receipt grammar (check / double-check / clock / alert).
  const deliveryIcon: { name: keyof typeof Ionicons.glyphMap; color: string; a11y: string } | null =
    deliveryStatus === 'failed'
      ? { name: 'alert-circle', color: colors.dangerText, a11y: 'not delivered' }
      : deliveryStatus === 'sending'
        ? { name: 'time-outline', color: colors.textMuted, a11y: 'sending' }
        : deliveryStatus === 'read'
          ? { name: 'checkmark-done', color: colors.brand, a11y: 'read' }
          : deliveryStatus === 'delivered'
            ? { name: 'checkmark-done', color: colors.textMuted, a11y: 'delivered' }
            : deliveryStatus === 'sent'
              ? { name: 'checkmark', color: colors.textMuted, a11y: 'sent' }
              : null;

  // Reply/offer glyph — the reference's third independent status (beside the
  // unread dot and the signal chip), not a restyling of the delivery mark.
  // OFFER keeps its own glyph *and* its own colour role (warning, the
  // commerce "attention" ink) so it can never be read as a generic reply.
  const replyGlyph: ReplyGlyphSpec | null =
    replyKind === 'offer'
      ? { name: 'pricetag', color: colors.warningText, a11y: 'offer', filled: true }
      : replyKind === 'ai_replied'
        ? { name: 'sparkles', color: colors.brand, a11y: 'AI replied' }
        : replyKind === 'user_replied'
          ? { name: 'arrow-undo', color: colors.textSecondary, a11y: 'you replied' }
          : replyKind === 'not_replied'
            ? { name: 'chatbubble-outline', color: colors.textMuted, a11y: 'no reply yet' }
            : null;

  // Unread is one state with two weights: the dot for "unread" itself, the
  // count pill once the server says more than one message is waiting. Both
  // yield to a draft, exactly as the previous single pill did.
  const showUnreadCount = unread && !draftText && unreadCount != null && unreadCount > 1;
  const showUnreadDot = unread && !draftText && !showUnreadCount;

  const accessibilityParts: string[] = [
    displayTitle,
    // The same sentence the thread header uses for this state (utils/chatActivityLine.ts),
    // read from the same catalogue key: a screen reader hears this row's typing state in the
    // language the rest of the inbox is being read in.
    isTyping ? t('conversation.typingIndicator') : lastMessage,
    lastMessageTime,
  ];
  if (unread) accessibilityParts.push('unread');
  if (deliveryIcon) accessibilityParts.push(`last message ${deliveryIcon.a11y}`);
  if (isMuted) accessibilityParts.push('muted');
  if (isPinned) accessibilityParts.push('pinned');
  // The group members screen's own key (screens/GroupMembersScreen.tsx:91). It is a plural
  // family authored per grammar - _one/_other here, _one/_two/_few/_many/_other in Arabic,
  // _one/_few/_many/_other in Russian - where the messaging twin this row used to read was a
  // single "{{count}} members" string that said "1 members" in English and was wrong in
  // Arabic for 1, 2 and 100. The count is handed over as a number either way.
  if (isGroup && memberCount) accessibilityParts.push(t('groups:members.totalCount', { count: memberCount }));
  if (commerceStatusLabel) accessibilityParts.push(commerceStatusLabel);
  // New states speak last so the label of a row that carries none of them is
  // byte-for-byte what it was before these props existed.
  if (replyGlyph) accessibilityParts.push(replyGlyph.a11y);
  if (signalLabel) accessibilityParts.push(signalLabel);

  const rowLabel = accessibilityParts.filter(Boolean).join(', ');
  const pressable = (
    <AnimatedPressable
      onPress={onPress}
      onLongPress={onLongPress}
      activeOpacity={0.85}
      scaleValue={0.98}
      hapticFeedback="light"
      accessible={!swipeActions}
      importantForAccessibility={swipeActions ? 'no-hide-descendants' : 'auto'}
      accessibilityLabel={rowLabel}
      accessibilityRole="button"
      accessibilityHint={accessibilityHint ?? 'Opens the conversation thread. Long press for quick actions'}
      testID={testID}
    >
      <View style={[styles.row, unread && styles.rowUnread]}>
        <View
          style={styles.avatarWrap}
          testID={testID ? `${testID}-avatar-slot` : undefined}
        >
          {avatarElement}
        </View>
        <View style={styles.body}>
          <View style={styles.topLine}>
            <View style={styles.nameRow}>
              {/* The identity line is the row's title — heading ceiling, one
                  line kept: a long name ellipsising is the platform's list-row
                  pattern, the same call the inbox timestamp and chip make. */}
              <Text
                style={[styles.name, unread && styles.nameUnread]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
              >
                {displayTitle}
              </Text>
              {isPinned && (
                <AppIcon name="pin" variant="filled" size="micro" color="textMuted" style={styles.metaIcon} decorative />
              )}
              {isMuted && (
                <AppIcon name="volume-mute" size="micro" color="textMuted" style={styles.metaIcon} decorative />
              )}
              {signalLabel ? (
                <View
                  style={styles.signalChip}
                  testID={testID ? `${testID}-signal-chip` : undefined}
                >
                  <Text style={styles.signalChipText} numberOfLines={1}>
                    {signalLabel}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              style={[styles.time, unread && styles.timeUnread]}
              numberOfLines={1}
            >
              {lastMessageTime}
            </Text>
          </View>
          <View style={styles.bottomLine}>
            {isGroup && memberCount != null && (
              // The same key the group header and the members screen render from
              // (utils/chatActivityLine.ts, screens/GroupMembersScreen.tsx) - a plural family,
              // so a two-person room is "2 members" here and عضوان in Arabic.
              <Text style={styles.memberCount} numberOfLines={1}>
                {t('groups:members.totalCount', { count: memberCount })}
              </Text>
            )}
            {draftText ? (
              <Text style={styles.draftLabel} numberOfLines={1}>
                {t('conversation.draft')}
              </Text>
            ) : null}
            {deliveryIcon ? (
              <AppIcon
                name={deliveryIcon.name}
                size={IconSize.xs}
                color={deliveryIcon.color}
                style={styles.deliveryIcon}
                decorative
              />
            ) : null}
            {replyGlyph ? (
              <AppIcon
                name={replyGlyph.name}
                size={INBOX_REPLY_GLYPH_SIZE}
                color={replyGlyph.color}
                variant={replyGlyph.filled ? 'filled' : 'outline'}
                decorative
                testID={testID ? `${testID}-reply-glyph` : undefined}
              />
            ) : null}
            {isTyping ? (
              <View style={styles.typingDotsWrap}>
                <TypingDots color={colors.brand} />
              </View>
            ) : (
              <Text
                style={[
                  styles.preview,
                  unread && styles.previewUnread,
                ]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
              >
                {draftText ?? lastMessage}
              </Text>
            )}
            {commerceStatusLabel ? (
              <View style={[styles.commerceBadge, { backgroundColor: tone.bg }]}>
                <Text style={[styles.commerceBadgeText, { color: tone.fg }]} numberOfLines={1}>
                  {commerceStatusLabel}
                </Text>
              </View>
            ) : null}
            {showUnreadCount ? (
              // Two or more unread messages: the count pill. `99+` is the
              // existing ceiling and is deliberately unchanged.
              <View
                style={[styles.unreadBadge, isMuted && styles.unreadBadgeMuted]}
                testID={testID ? `${testID}-unread-count` : undefined}
              >
                <Text style={[styles.unreadBadgeText, isMuted && styles.unreadBadgeTextMuted]}>
                  {unreadCount! > 99 ? '99+' : unreadCount}
                </Text>
              </View>
            ) : showUnreadDot ? (
              // Muted conversations keep their unread marker but at a subdued
              // weight — "unread" is still true, just quiet. The mark is
              // decorative: the row's own label already says "unread".
              <View
                style={[styles.unreadDot, isMuted && styles.unreadDotMuted]}
                accessible={false}
                importantForAccessibility="no-hide-descendants"
                testID={testID ? `${testID}-unread-dot` : undefined}
              />
            ) : null}
          </View>
        </View>
        {showCommerceThumb && commerceThumbUri ? (
          <CachedImage
            uri={commerceThumbUri}
            style={styles.itemThumb}
            contentFit="cover"
          />
        ) : null}
      </View>
    </AnimatedPressable>
  );
  if (!swipeActions) return pressable;

  return (
    <SwipeableRow
      accessibilityLabel={rowLabel}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      onLongPress={onLongPress}
      leftAction={swipeActions.left}
      rightAction={swipeActions.right}
    >
      {pressable}
    </SwipeableRow>
  );
}

export const InboxConversationRow = React.memo(InboxConversationRowBase);

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Space.xs,
    paddingHorizontal: Space.md,
    gap: Space.sm,
    // RowGeometry.withMedia (56): this row's height belongs to its 48dp `AvatarSize.thread` media block,
    // which is how the references do it — the platform's own two-line item is a 58dp box around a 48dp image,
    // and that file is present in coinbase, depop, ebay, pinterest and robinhood. 56 is what this app's
    // spacing scale can express around a 48 block (Space.xs ×2); the declared number is the rendered number.
    // The old 68 was 12pt of slack above the media, which is why the inbox listed four rows where it can
    // show six.
    minHeight: RowGeometry.withMedia },
  rowUnread: {},
  // The declared 56dp leading column (see INBOX_AVATAR_SLOT_WIDTH). The
  // avatar art is 48dp (`AvatarSize.thread`) and is centred in it, so the
  // row's own box and touch target are untouched — only the column the next
  // text line starts after moves.
  avatarWrap: {
    width: INBOX_AVATAR_SLOT_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative' },
  body: {
    flex: 1,
    justifyContent: 'center',
    gap: Space.xxs },
  topLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center' },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    flex: 1,
    minWidth: 0 },
  // Name: Type.bodyStrong — clear, readable, emphasis on identity
  name: {
    flexShrink: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    lineHeight: TypographyV2.bodyStrong.lineHeight },
  nameUnread: {
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  metaIcon: {
    marginLeft: Space.xxs },
  // Signal chip — a label the backend authored for this conversation (eBay
  // `Signal`), never a state derived from the row's other props. It shrinks
  // and truncates rather than pushing the identity line past its column.
  signalChip: {
    flexShrink: 1,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs },
  signalChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textSecondary },
  // Timestamp: Type.caption — quiet metadata, tabular-nums for stable layout
  time: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    paddingLeft: Space.xs,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  timeUnread: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary },
  bottomLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  memberCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  draftLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.brand },
  // Snippet: Type.body — readable, not cramped. Single line for density.
  preview: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing },
  typingDotsWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: TypographyV2.meta.lineHeight },
  previewUnread: {
    color: colors.textPrimary,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // Compact commerce status badge — quiet tinted pill, no chrome.
  commerceBadge: {
    borderRadius: Radius.sm,
    paddingHorizontal: Space.xs + 1,
    paddingVertical: Space.xxs,
    maxWidth: 120 },
  commerceBadgeText: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: Typography.family.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // Unread marker — eBay's 8dp dot for "unread" itself (see
  // INBOX_UNREAD_DOT_SIZE); the 18pt pill below is the separate count mark
  // for two or more unread messages. Muted conversations keep whichever mark
  // applies, at a subdued weight.
  unreadDot: {
    width: INBOX_UNREAD_DOT_SIZE,
    height: INBOX_UNREAD_DOT_SIZE,
    borderRadius: Radius.full,
    backgroundColor: colors.brand },
  unreadDotMuted: {
    backgroundColor: colors.textMuted },
  // Unread count pill — only for counts above one, with `99+` as the ceiling.
  unreadBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: Radius.full,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xs },
  unreadBadgeMuted: {
    backgroundColor: colors.surfaceAlt },
  unreadBadgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.semibold,
    color: colors.textInverse,
    lineHeight: TypographyV2.meta.lineHeight,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  unreadBadgeTextMuted: {
    color: colors.textMuted },
  // Delivery status glyph — sits before the preview on the bottom line.
  deliveryIcon: {
    // The nearest published step (xxs) rather than a 1pt strand; the glyph
    // gap reads the same and the row now sits on the grid (spacing gate).
    marginRight: Space.xxs },
  // Commerce thumbnail — the published dock anchor, named rather than
  // re-typed (wave-34 item 10); same 40px, now it retunes with the ladder.
  itemThumb: {
    width: ThumbSize.dock,
    height: ThumbSize.dock,
    borderRadius: Radius.md,
    backgroundColor: colors.surfaceAlt } });
