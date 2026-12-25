import React from 'react';
import { View, Text, StyleSheet, TextInput, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { ChromeGeometry, Space, Radius, Control, AvatarSize, IconGrammar } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { colorForId } from '../../utils/avatarColor';
import { AVATAR_INITIALS_TEXT } from '../../constants/colors';
import type { ChatHeaderSignal } from '../../domain/chatHeaderSignal';

interface ChatTopBarProps {
  title: string;
  /**
   * The one thing this header states about the conversation, typed by what it claims.
   * A `standing` signal is rendered with the same star glyph and metadata type the listing
   * card in this conversation uses, and is read out by its `spoken` phrase rather than its
   * digits. Nothing is drawn when no signal is passed - the header does not fill itself in.
   */
  signal?: ChatHeaderSignal | null;
  avatarUrl?: string | null;
  initials?: string;
  /**
   * Stable id for deterministic placeholder color (conversation id for
   * groups, counterparty user id for DMs) — matches the inbox/group
   * identity grammar so the same person reads the same color everywhere.
   */
  avatarSeedId?: string;
  /** Show a verified badge next to the title (trusted seller/partner) */
  isVerified?: boolean;
  /**
   * Real-time online presence. Only pass `true` when the backend provides
   * a real-time presence signal for this participant. When `undefined` or
   * `false`, no presence dot is rendered (AGENTS.md §11 — never fabricate
   * presence).
   */
  isOnline?: boolean;
  onBack: () => void;
  onSearch?: () => void;
  onInfo?: () => void;
  variant?: 'dm' | 'group';
  onTitlePress?: () => void;
  isSearchActive?: boolean;
  searchValue?: string;
  onSearchValueChange?: (value: string) => void;
  searchResultLabel?: string;
  onPreviousResult?: () => void;
  onNextResult?: () => void;
  onCloseSearch?: () => void;
  /**
   * Retry for a search that could not complete (a failed older-history page
   * or head sync blocks the coverage pass). Rendered only while provided —
   * a retry affordance for a real failure, never standing chrome.
   */
  onSearchRetry?: () => void;
}

export function ChatTopBar({
  title,
  signal,
  avatarUrl,
  initials,
  avatarSeedId,
  isVerified = false,
  isOnline = false,
  onBack,
  onSearch,
  onInfo,
  variant = 'dm',
  onTitlePress,
  isSearchActive = false,
  searchValue = '',
  onSearchValueChange,
  searchResultLabel,
  onPreviousResult,
  onNextResult,
  onCloseSearch,
  onSearchRetry }: ChatTopBarProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      {isSearchActive ? (
        <View style={styles.searchRoot}>
          <AnimatedPressable
            onPress={onCloseSearch ?? onBack}
            style={styles.backBtn}
            activeOpacity={0.6}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('search.closeSearch')}
            accessibilityRole="button"
          >
            <AppIcon concept="back" size={IconGrammar.standard} color={colors.textPrimary} decorative />
          </AnimatedPressable>
          <View style={styles.searchFieldWrap}>
            <AppIcon concept="search" size={IconSize.sm} color={colors.textMuted} style={styles.searchFieldIcon} decorative />
            <TextInput
              style={styles.searchInput}
              value={searchValue}
              onChangeText={onSearchValueChange}
              placeholder={t('search.placeholder')}
              placeholderTextColor={colors.textMuted}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel={t('search.inConversation')}
            />
          </View>
          {searchResultLabel ? (
            <View style={styles.searchNav}>
              <Text style={styles.searchCount}>{searchResultLabel}</Text>
              {onPreviousResult ? (
                <AnimatedPressable
                  onPress={onPreviousResult}
                  style={styles.searchNavBtn}
                  activeOpacity={0.6}
                  scaleValue={0.97}
                  hapticFeedback="light"
                  accessibilityLabel={t('search.previousResult')}
                  accessibilityRole="button"
                >
                  <AppIcon concept="chevron-up" size={IconSize.sm} color={colors.textPrimary} decorative />
                </AnimatedPressable>
              ) : null}
              {onNextResult ? (
                <AnimatedPressable
                  onPress={onNextResult}
                  style={styles.searchNavBtn}
                  activeOpacity={0.6}
                  scaleValue={0.97}
                  hapticFeedback="light"
                  accessibilityLabel={t('search.nextResult')}
                  accessibilityRole="button"
                >
                  <AppIcon concept="chevron-down" size={IconSize.sm} color={colors.textPrimary} decorative />
                </AnimatedPressable>
              ) : null}
              {onSearchRetry ? (
                <AnimatedPressable
                  onPress={onSearchRetry}
                  style={styles.searchNavBtn}
                  activeOpacity={0.6}
                  scaleValue={0.97}
                  hapticFeedback="light"
                  accessibilityLabel={t('search.retry')}
                  accessibilityRole="button"
                >
                  <AppIcon concept="refresh" size={IconSize.sm} color={colors.textPrimary} decorative />
                </AnimatedPressable>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.root}>
          <AnimatedPressable
            onPress={onBack}
            style={styles.backBtn}
            activeOpacity={0.6}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('common.goBack')}
            accessibilityRole="button"
          >
            <AppIcon concept="back" size={IconSize.lg} color={colors.textPrimary} decorative />
          </AnimatedPressable>

          <AnimatedPressable
            style={styles.center}
            onPress={onTitlePress}
            activeOpacity={0.7}
            scaleValue={0.98}
            hapticFeedback="light"
            disabled={!onTitlePress}
            accessibilityRole={onTitlePress ? 'button' : undefined}
            accessibilityLabel={onTitlePress ? (variant === 'group' ? 'Open group info' : 'Open profile') : undefined}
          >
            <View style={[styles.avatar, !avatarUrl && { backgroundColor: avatarSeedId ? colorForId(avatarSeedId) : colors.surfaceAlt }]}>
              {avatarUrl ? (
                <CachedImage uri={avatarUrl} style={styles.avatarImage} contentFit="cover" />
              ) : avatarSeedId ? (
                // Named in constants/colors.ts: AVATAR_PALETTE fills are
                // curated for ≥3:1 against this foreground, and textInverse
                // flips to black in dark mode on the same fills.
                <Text style={[styles.avatarText, { color: AVATAR_INITIALS_TEXT }]}>
                  {initials ?? (variant === 'group' ? 'G' : '?')}
                </Text>
              ) : (
                <Text style={styles.avatarText}>{initials ?? '?'}</Text>
              )}
              {isOnline ? (
                <View style={[styles.presenceDotOuter, { backgroundColor: colors.success }]}>
                  <View style={[styles.presenceDot, { backgroundColor: colors.background }]} />
                </View>
              ) : null}
            </View>
            <View style={styles.titleWrap}>
              <View style={styles.titleRow}>
                {/* The conversation identity — the header's dominant text.
                    Heading ceiling, one line kept: a long title ellipsising
                    is the platform's header pattern, and the signal line
                    below already carries the context tier. */}
                <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{title}</Text>
                {isVerified && variant === 'dm' ? (
                  /* House `verified` trust mark — the exact collision the house
                     drawing was created to replace (icon audit: the raw
                     `checkmark-circle` Ionicons glyph sat next to the house
                     verified noun everywhere else). concept resolves through
                     the house layer first. */
                  <AppIcon
                    concept="verified"
                    size={IconSize.sm}
                    color={colors.brand}
                    style={styles.verifiedBadge}
                    accessibilityLabel={t('common.verifiedUser')}
                  />
                ) : null}
              </View>
              {signal ? (
                signal.kind === 'standing' ? (
                  // Same glyph, type and colour as the standing row on the listing card in
                  // this conversation: the same fact about the same person reads the same way
                  // on both surfaces. The digits are read out as the phrase that names them.
                  <View style={styles.signalRow}>
                    <AppIcon
                      decorative
                      name="star"
                      variant="filled"
                      size={IconSize.micro}
                      color={colors.warningText}
                    />
                    <Text
                      style={styles.signalText}
                      numberOfLines={1}
                      maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                      accessibilityLabel={signal.spoken ?? signal.text}
                    >
                      {signal.text}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.subtitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {signal.text}
                  </Text>
                )
              ) : null}
            </View>
          </AnimatedPressable>

          <View style={styles.actions}>
            {onSearch ? (
              <AnimatedPressable
                onPress={onSearch}
                style={styles.iconBtn}
                activeOpacity={0.6}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityLabel={isSearchActive ? t('search.closeSearch') : t('search.placeholder')}
                accessibilityRole="button"
                accessibilityState={{ selected: isSearchActive }}
              >
                <AppIcon name="search" size={IconSize.md} color={isSearchActive ? colors.brand : colors.textPrimary} focused={isSearchActive} decorative />
              </AnimatedPressable>
            ) : null}
            {onInfo ? (
              <AnimatedPressable
                onPress={onInfo}
                style={styles.iconBtn}
                activeOpacity={0.6}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityLabel={variant === 'group' ? 'Group info' : 'Chat info'}
                accessibilityRole="button"
              >
                <AppIcon name="more" size={IconSize.md} color={colors.textPrimary} decorative />
              </AnimatedPressable>
            ) : null}
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  safe: {
    backgroundColor: colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  searchRoot: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    gap: Space.xs },
  searchFieldWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.smPlus,
    paddingVertical: 0,
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.lg,
    minHeight: ChromeGeometry.searchField }, // 48, the published search capsule. This row is the in-chat search row, not the 56pt message bar, so the field can carry the real capsule height; the row's own Space.xs padding puts its open height at 64. It drew 38 before — 10pt below the published band, and the reason in-chat search reads as a stripped-down field next to every other search surface in the app

  searchFieldIcon: {
    marginRight: Space.xs },
  searchInput: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    paddingVertical: Space.xsSm },
  searchNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 0 },
  searchNavBtn: {
    width: Control.chrome,
    height: Control.chrome,
    justifyContent: 'center',
    alignItems: 'center' },
  searchCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textMuted,
    minWidth: 34,
    textAlign: 'center' },
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.sm,
    // Compact chrome: declared 4pt step instead of an off-grid 7pt. The
    // declared Control.topBar floor keeps the touch rows at 56pt, so the
    // saved space goes back to the message list, not to the controls.
    paddingVertical: Space.xs,
    gap: Space.xs,
    minHeight: Control.topBar },
  backBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: -Space.xxs },
  center: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 1,
    minWidth: 0 },
  avatar: {
    width: AvatarSize.md,
    height: AvatarSize.md,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    flexShrink: 0 },
  avatarImage: {
    width: AvatarSize.md,
    height: AvatarSize.md,
    borderRadius: Radius.full },
  presenceDotOuter: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: Space.smMd,
    height: Space.smMd,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center' },
  presenceDot: {
    width: Space.sm,
    height: Space.sm,
    borderRadius: Radius.full },
  avatarText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary },
  titleWrap: {
    flex: 1,
    justifyContent: 'center',
    minWidth: 0 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    minWidth: 0 },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    flexShrink: 1 },
  verifiedBadge: {
    flexShrink: 0 },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    marginTop: Space.xxs,
    letterSpacing: TypographyV2.meta.letterSpacing },
  signalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    marginTop: Space.xxs,
    minWidth: 0 },
  // The header's line, whichever claim it carries: same type, same colour, same measure as
  // the plain subtitle above it. Only the glyph differs.
  signalText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing,
    flexShrink: 1 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 0 },
  iconBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center' } });
