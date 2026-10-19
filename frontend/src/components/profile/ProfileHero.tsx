import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, { useAnimatedStyle, interpolate, Extrapolation } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import {  Space, Typography, Radius, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { FlagshipProfileMedia } from '../flagship';
import { isVideoUri } from '../../utils/media';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { PublicProfileStats, PublicProfileViewer, PublicProfileTrader } from '../../services/profileApi';
import type { SellerTrustSummary, VerificationTier } from '../../platform/product';
import { VERIFICATION_TIERS } from '../../platform/product';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { formatCompactCount, formatFullCount } from '../../utils/numberFormat';

const COVER_HEIGHT = 160;
// Depop `avatar_large` / `profile_image_large_size` = 100dp (resources.arsc)
// — the seam avatar size the reference shop header ships.
const AVATAR_SIZE = 100;
const AVATAR_OVERLAP = AVATAR_SIZE / 2;
const ACTION_RADIUS = 11;
const ACTION_HEIGHT = 44;

interface ProfileHeroProps {
  targetProfile: { displayName?: string | null; username?: string; bio?: string | null; location?: string | null; website?: string | null; createdAt?: string } | null | undefined;
  displayUsername: string;
  displayAvatar?: string;
  displayCover: string;
  viewer: PublicProfileViewer | null;
  stats: PublicProfileStats | null;
  activeCount: number;
  soldCount: number;
  memberSince?: string;
  /** Seller trust summary from /sellers/:id — provides verified badge, response time, dispatch time. */
  sellerTrust?: SellerTrustSummary | null;
  /** DSA Article 30 trader classification from the profile aggregate. */
  traderClassification?: PublicProfileTrader | null;
  followPending: boolean;
  isBlocked: boolean;
  scrollY: SharedValue<number>;
  reducedMotion: boolean;
  onFollowToggle: () => void;
  onMessage: () => void;
  onMore: () => void;
  onOpenConnections: (segment: 'followers' | 'following') => void;
  onTabSelect: (tab: 'Listings' | 'Reviews') => void;
  onShopSegmentSelect: (segment: 'forsale' | 'sold') => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

// ── Bio truncation with see-more expansion ──
// Bios longer than ~125 chars are truncated with a "see more" inline toggle.
const BIO_TRUNCATE_CHARS = 125;

function BioText({ bio, style, linkStyle, seeMoreStyle, moreLabel, lessLabel, moreA11y, lessA11y }: {
  bio: string; style: any; linkStyle: any; seeMoreStyle: any;
  moreLabel: string; lessLabel: string; moreA11y: string; lessA11y: string;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const shouldTruncate = bio.length > BIO_TRUNCATE_CHARS;
  const displayBio = shouldTruncate && !expanded
    ? bio.slice(0, BIO_TRUNCATE_CHARS).trimEnd() + '…'
    : bio;

  return (
    <Text style={style} numberOfLines={expanded ? undefined : 3}>
      {displayBio}
      {shouldTruncate ? (
        <Text
          style={seeMoreStyle}
          onPress={() => setExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={expanded ? lessA11y : moreA11y}
        >
          {expanded ? lessLabel : moreLabel}
        </Text>
      ) : null}
    </Text>
  );
}

/**
 * Authored identity surface — Instagram-density seam row + LinkedIn-clarity identity.
 *
 * Composition:
 *   cover (edge-to-edge, gradient fades only)
 *   seam row: avatar (left, overlapping cover) + 3 primary stats (right, vertically centred)
 *   identity: full-width, left-aligned — name, @handle, bio, context, website
 *   trust line: ★ 4.8 (23) · Replies within 2h · Joined June 2026
 *   actions: flat 11pt radius, restrained
 */
export function ProfileHero({
  targetProfile,
  displayUsername,
  displayAvatar,
  displayCover,
  viewer,
  stats,
  activeCount,
  soldCount,
  memberSince,
  sellerTrust,
  traderClassification,
  followPending,
  isBlocked,
  scrollY,
  reducedMotion,
  onFollowToggle,
  onMessage,
  onMore,
  onOpenConnections,
  onTabSelect,
  onShopSegmentSelect }: ProfileHeroProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const reducedMotionHook = useReducedMotion();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const coverParallaxStyle = useAnimatedStyle(() => {
    if (reducedMotion || reducedMotionHook) return {};
    const overscroll = Math.min(scrollY.value, 0);
    const scale = interpolate(overscroll, [-120, 0], [1.2, 1], Extrapolation.CLAMP);
    return { transform: [{ scale }] };
  });

  const initials = getInitials(targetProfile?.displayName || displayUsername || 'Thryft');
  const followerCount = stats?.followerCount ?? 0;
  const followingCount = stats?.followingCount ?? 0;
  // Seller rating — same precedence as ProfileTrustSignals: the seller-trust
  // endpoint is authoritative, the profile aggregate's ratingAverage is the
  // fallback. Rendered only when the server reports a real rating; the review
  // count rides alongside it so the tab destination is honest.
  const rating = sellerTrust?.rating ?? stats?.ratingAverage ?? null;
  const ratingReviewCount = sellerTrust?.reviewCount ?? stats?.reviewCount ?? 0;
  // Verification tier — only from seller trust (authoritative backend source).
  // Email verification is never used as a proxy for seller/identity verification.
  const verificationTier: VerificationTier | null =
    sellerTrust?.verificationTier ?? (sellerTrust?.verified === true ? 'seller' : null);

  return (
    <View>
      {/* ── Cover stage — edge-to-edge media with gradient fades ── */}
      <Reanimated.View style={[styles.coverContainer, coverParallaxStyle]}>
        <FlagshipProfileMedia
          coverUri={displayCover}
          coverVideoUri={isVideoUri(displayCover) ? displayCover : undefined}
          isSelf={false}
          coverOnly
          style={{ width: '100%' }}
          coverHeight={COVER_HEIGHT}
        />
        {/* Top gradient fade for control contrast */}
        <LinearGradient
          colors={['rgba(0,0,0,0.28)', 'rgba(0,0,0,0.12)', 'transparent']}
          style={styles.coverTopFade}
          pointerEvents="none"
        />
        {/* Subtle bottom fade around the avatar seam — no hard dark strip */}
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.10)']}
          style={styles.coverBottomFade}
          pointerEvents="none"
        />
      </Reanimated.View>

      {/* ── Hero root — position relative for absolute avatar ── */}
      <View style={styles.heroRoot}>
        {/* ── Seam row: avatar (left, overlapping) + 3 stats (right, vertically centred) ── */}
        <View style={styles.avatarAbsolute}>
          {displayAvatar ? (
            <CachedImage
              uri={displayAvatar}
              style={styles.avatar}
              containerStyle={{ width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2 }}
              contentFit="cover"
            />
          ) : (
            <View style={[styles.avatar, styles.avatarMonogram]}>
              <Text style={styles.monogramText}>{initials}</Text>
            </View>
          )}
        </View>

        {/* Identity canvas — paddingTop reserves avatar space */}
        <View style={styles.identityCanvas}>
          {/* ── Seam row — avatar (left) + unified stats (right) ──
              All profile stats live in a single row beside the avatar,
              matching the Instagram/Depop mobile pattern. Three stats:
              For sale · Followers · Following.

              Stats are the "reputation layer" —
              users process them at 0.5–1.5s. Grouping them in one row
              reduces cognitive load vs scattering across multiple sections.
              Compact notation (1.2K, 3.4M) enables instant scanning while
              accessibility labels carry the full count for screen readers.

              Styling: no bordered cards and no divider rules (Depop shop
              grammar — spacing alone separates the stats). Tabular numerals
              so digits align across stats.

              Depop REA parity: the reference shop header exposes both
              social edges — `followers` and `following` — beside the shop
              counts (`profile_header_section_*` strings). `followingCount`
              is part of the same aggregate stats payload, so the fourth
              stat costs no extra fetch. */}
          <View style={styles.seamRow}>
            <View style={styles.seamSpacer} />
            <View style={styles.seamStats}>
              <Pressable
                style={({ pressed }) => [styles.seamStat, pressed && { opacity: 0.55 }]}
                onPress={() => { onTabSelect('Listings'); onShopSegmentSelect('forsale'); }}
                accessibilityRole="button"
                accessibilityLabel={t('hero.forSaleA11y', { count: formatFullCount(activeCount) })}
                hitSlop={{ top: 10, bottom: 10 }}
              >
                <Text style={styles.seamStatValue} numberOfLines={1}>{formatCompactCount(activeCount)}</Text>
                <Text style={styles.seamStatLabel} numberOfLines={1}>{t('hero.statForSale')}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.seamStat, pressed && { opacity: 0.55 }]}
                onPress={() => onOpenConnections('followers')}
                accessibilityRole="button"
                accessibilityLabel={t('hero.followersA11y', { count: formatFullCount(followerCount) })}
                hitSlop={{ top: 10, bottom: 10 }}
              >
                <Text style={styles.seamStatValue} numberOfLines={1}>{formatCompactCount(followerCount)}</Text>
                <Text style={styles.seamStatLabel} numberOfLines={1}>{t('hero.statFollowers')}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.seamStat, pressed && { opacity: 0.55 }]}
                onPress={() => onOpenConnections('following')}
                accessibilityRole="button"
                accessibilityLabel={t('hero.followingA11y', { count: formatFullCount(followingCount) })}
                hitSlop={{ top: 10, bottom: 10 }}
              >
                <Text style={styles.seamStatValue} numberOfLines={1}>{formatCompactCount(followingCount)}</Text>
                <Text style={styles.seamStatLabel} numberOfLines={1}>{t('hero.statFollowing')}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.seamStat, pressed && { opacity: 0.55 }]}
                onPress={() => { onTabSelect('Listings'); onShopSegmentSelect('sold'); }}
                accessibilityRole="button"
                accessibilityLabel={t('hero.soldA11y', { count: formatFullCount(soldCount) })}
                hitSlop={{ top: 10, bottom: 10 }}
              >
                <Text style={styles.seamStatValue} numberOfLines={1}>{formatCompactCount(soldCount)}</Text>
                <Text style={styles.seamStatLabel} numberOfLines={1}>{t('hero.statSold')}</Text>
              </Pressable>
            </View>
          </View>

          {/* Identity — full-width, left-aligned, no avatar indentation */}
          <View style={styles.displayNameRow}>
            <Text style={styles.displayName} numberOfLines={2}>
              {targetProfile?.displayName || displayUsername}
            </Text>
            {verificationTier ? (
              <Ionicons
                name={VERIFICATION_TIERS[verificationTier].icon as keyof typeof Ionicons.glyphMap}
                size={18}
                color={VERIFICATION_TIERS[verificationTier].color === 'brand' ? colors.brand : colors.successText}
                style={styles.verifiedBadge}
                accessibilityLabel={VERIFICATION_TIERS[verificationTier].label}
              />
            ) : null}
          </View>
          <Text style={styles.username} numberOfLines={1}>
            @{targetProfile?.username ?? 'thryft'}
          </Text>

          {/* Biography — concise, readable, with see-more expansion for long bios */}
          {targetProfile?.bio ? (
            <BioText
              bio={targetProfile.bio}
              style={styles.bio}
              linkStyle={styles.bioLink}
              seeMoreStyle={styles.bioSeeMore}
              moreLabel={t('hero.more')}
              lessLabel={t('hero.less')}
              moreA11y={t('hero.showMoreBioA11y')}
              lessA11y={t('hero.showLessBioA11y')}
            />
          ) : null}

          {/* Trust line — one muted run, Depop shop-header grammar:
              ★ rating (routes to the Reviews tab) · Replies in 2h ·
              Joined June 2026. The sold count already leads the seam
              stats, so restating it here would duplicate the same fact.
              Every segment renders only from a real server field — a
              seller with no track record shows no line at all. */}
          {rating != null || sellerTrust?.responseTimeLabel || memberSince ? (
            <View style={styles.trustBlock}>
              <View style={styles.trustMetaRow}>
                {rating != null ? (
                  <>
                    {ratingReviewCount > 0 ? (
                      <Pressable
                        style={({ pressed }) => [styles.trustRating, pressed && { opacity: 0.55 }]}
                        onPress={() => onTabSelect('Reviews')}
                        accessibilityRole="button"
                        accessibilityLabel={t('hero.ratedWithCountA11y', {
                          rating: rating.toFixed(1),
                          count: ratingReviewCount,
                        })}
                        hitSlop={{ top: 8, bottom: 8, left: 2, right: 4 }}
                      >
                        <AppIcon name="star" focused size={IconSize.xs} color="ratingStar" opticalCenter accessible={false} />
                        <Text style={styles.trustRatingValue}>{rating.toFixed(1)}</Text>
                        <Text style={styles.trustMeta}>({formatCompactCount(ratingReviewCount)})</Text>
                      </Pressable>
                    ) : (
                      <View
                        style={styles.trustRating}
                        accessible
                        accessibilityLabel={t('hero.ratedA11y', { rating: rating.toFixed(1) })}
                      >
                        <AppIcon name="star" focused size={IconSize.xs} color="ratingStar" opticalCenter accessible={false} />
                        <Text style={styles.trustRatingValue}>{rating.toFixed(1)}</Text>
                      </View>
                    )}
                    {sellerTrust?.responseTimeLabel || memberSince ? (
                      <Text style={styles.trustDot} accessible={false}>·</Text>
                    ) : null}
                  </>
                ) : null}
                {sellerTrust?.responseTimeLabel ? (
                  <Text style={styles.trustMeta}>
                    {t('hero.replies', { label: sellerTrust.responseTimeLabel })}
                  </Text>
                ) : null}
                {sellerTrust?.responseTimeLabel && memberSince ? (
                  <Text style={styles.trustDot} accessible={false}>·</Text>
                ) : null}
                {memberSince ? (
                  <Text style={styles.trustMeta}>{t('hero.joined', { date: memberSince })}</Text>
                ) : null}
              </View>
            </View>
          ) : null}

          {/* Context line — no icons */}
          {targetProfile?.location ? (
            <Text style={styles.contextLine} numberOfLines={1}>{targetProfile.location}</Text>
          ) : null}

          {/* Website — separate intentional link */}
          {targetProfile?.website ? (
            <Pressable
              style={({ pressed }) => [styles.websiteLink, pressed && { opacity: 0.6 }]}
              onPress={() => openWebsite(targetProfile.website!)}
              accessibilityRole="link"
              accessibilityLabel={t('hero.openWebsiteA11y', { url: targetProfile.website })}
            >
              <Text style={styles.websiteText} numberOfLines={1}>{targetProfile.website}</Text>
            </Pressable>
          ) : null}

          {/* The trust line is the sole trust surface above the tab rail.
              Sold count leads the seam stats; the rating routes into the
              Reviews tab. Deeper metrics stay in the tab. */}
        </View>

        {/* Actions — Depop shop grammar. Follow is the shop-identity
            action and carries the single filled control; Message is the
            parallel outlined commerce action; overflow is a transparent
            44pt hit target. Same filled→hairline state grammar as the
            collapsed-header follow button. Hairline separates the row
            from the identity canvas. */}
        {viewer ? (
          <View style={styles.actionRow}>
            <AnimatedPressable
              style={[
                styles.actionBtn,
                viewer.isFollowing ? styles.followBtnFollowing : styles.followBtnIdle,
                (followPending || isBlocked) && styles.btnDisabled,
              ]}
              onPress={onFollowToggle}
              activeOpacity={0.88}
              disabled={followPending || isBlocked}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={viewer.isFollowing ? t('hero.unfollowSellerA11y') : t('hero.followSellerA11y')}
              accessibilityState={{ selected: viewer.isFollowing, disabled: followPending || isBlocked }}
            >
              {followPending ? (
                <ActivityIndicator size="small" color={viewer.isFollowing ? colors.textPrimary : colors.textInverse} />
              ) : (
                <Text style={[styles.actionBtnText, { color: viewer.isFollowing ? colors.textPrimary : colors.textInverse }]}>
                  {viewer.isFollowing ? t('hero.following') : t('hero.follow')}
                </Text>
              )}
            </AnimatedPressable>
            <AnimatedPressable
              style={[styles.actionBtn, styles.messageBtn, !viewer.canMessage && styles.btnDisabled]}
              onPress={onMessage}
              activeOpacity={0.88}
              disabled={!viewer.canMessage}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={viewer.canMessage ? t('hero.messageSellerA11y') : t('hero.messagingUnavailableA11y')}
              accessibilityState={{ disabled: !viewer.canMessage }}
            >
              <Ionicons name="chatbubble-outline" size={15} color={colors.textPrimary} />
              <Text style={[styles.actionBtnText, { color: colors.textPrimary }]}>{t('hero.message')}</Text>
            </AnimatedPressable>
            <AnimatedPressable
              style={styles.moreHit}
              onPress={onMore}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t('hero.moreOptionsA11y')}
            >
              <Ionicons name="ellipsis-horizontal" size={18} color={colors.textPrimary} />
            </AnimatedPressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function openWebsite(url: string) {
  let normalized = url.trim();
  if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`;
  Linking.openURL(normalized).catch(() => {});
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  // Cover
  coverContainer: {
    width: '100%',
    height: COVER_HEIGHT,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt },
  coverTopFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 80 },
  coverBottomFade: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 40 },

  // Hero root
  heroRoot: {
    position: 'relative',
    backgroundColor: colors.background },

  // Avatar — absolutely positioned at the exact cover/canvas seam
  avatarAbsolute: {
    position: 'absolute',
    top: -AVATAR_OVERLAP,
    left: Space.md,
    zIndex: 10 },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    borderWidth: Stroke.mediaRing,
    borderColor: colors.background },
  avatarMonogram: {
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  monogramText: {
    fontSize: TypographyV2.priceHero.size,
    fontFamily: TypographyV2.priceHero.fontFamily,
    color: colors.textSecondary,
    letterSpacing: -0.5 },

  // Identity canvas — no top padding; seamRow reserves avatar overlap space
  identityCanvas: {
    paddingHorizontal: Space.md,
    paddingTop: 0,
    paddingBottom: Space.sm },

  // Seam row — begins immediately at canvas boundary, reserves avatar overlap height.
  // The seam is the cover/canvas boundary; the row holds the avatar (left,
  // absolutely positioned) and the stats cluster (right, flex 1).
  seamRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: AVATAR_OVERLAP + Space.sm,
    marginBottom: Space.xs },
  seamSpacer: {
    // Reserves horizontal space for the avatar so stats don't overlap it.
    width: AVATAR_SIZE + Space.sm },
  seamStats: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    // Per 2026 research: spacing gaps (not bordered cards) between stats.
    // justifyContent space-around gives equal breathing room without
    // enclosing each stat in a container — the modern minimal trend.
    justifyContent: 'space-around' },
  seamStat: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.xs },
  // Stat value — bold, tabular numerals for digit alignment across stats.
  // Type.subtitle (17/24/600) matches Instagram's stat value weight.
  seamStatValue: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary,
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  // Stat label — muted, regular weight, tight spacing.
  // Type.caption (12/16/400) is the industry standard for stat labels.
  seamStatLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginTop: Space.xxs,
    letterSpacing: TypographyV2.meta.letterSpacing },

  // Identity — full-width, left-aligned
  displayNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  displayName: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    color: colors.textPrimary,
    letterSpacing: -0.4,
    marginBottom: Space.xxs,
    flexShrink: 1 },
  verifiedBadge: {
    flexShrink: 0,
    marginTop: Space.xxs },
  username: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary,
    marginBottom: Space.xs },

  // Biography
  bio: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.body.lineHeight,
    marginBottom: Space.xs },
  bioLink: {
    color: colors.brand,
    fontFamily: Typography.family.medium },
  bioSeeMore: {
    color: colors.textSecondary,
    fontFamily: Typography.family.semibold },

  // Context line — no icons
  contextLine: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginBottom: Space.xs },

  // Website
  websiteLink: {
    paddingVertical: Space.xxs,
    marginBottom: Space.xs },
  websiteText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    textDecorationLine: 'underline' },

  // Trust line — one muted meta run joined by quiet dots. The rating is the
  // only segment with weight: a 14pt star (metadata band) + tabular numeral
  // in secondary tone, matching the rating grammar used in ProfileReviews.
  trustBlock: {
    paddingVertical: Space.xxs,
    marginBottom: Space.xs },
  trustMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap' },
  trustRating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs / 2 },
  trustRatingValue: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  trustMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  trustDot: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginHorizontal: Space.xs },

  // Actions — Depop shop grammar: two equal 44pt controls (one filled,
  // one hairline) + a transparent overflow target. Hairline top border
  // separates the row from the identity canvas (SellerInfoCard grammar).
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.background },
  // Shared 44pt control body — the two action buttons read as one
  // parallel pair, not a primary + tagalong.
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs + 3,
    height: ACTION_HEIGHT,
    borderRadius: ACTION_RADIUS },
  // Follow — the single filled control on the surface while unfollowed;
  // demotes to a hairline-outline "Following" state, matching the
  // collapsed-header grammar.
  followBtnIdle: {
    backgroundColor: colors.brand },
  followBtnFollowing: {
    backgroundColor: colors.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  // Message — the parallel commerce action, hairline outline only.
  messageBtn: {
    backgroundColor: colors.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  actionBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // Overflow — transparent 44pt hit target, glyph only.
  moreHit: {
    width: ACTION_HEIGHT,
    height: ACTION_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center' },
  btnDisabled: { opacity: 0.5 } });
}
