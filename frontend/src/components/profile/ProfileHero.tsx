import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, { useAnimatedStyle, interpolate, Extrapolation } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { ButtonGeometry, Control, HitSlop, ProfileLayout, Radius, Scrim, Space, State, Stroke, Typography, ZIndex } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { FlagshipProfileMedia } from '../flagship';
import { isVideoUri } from '../../utils/media';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { PublicProfileStats, PublicProfileViewer, PublicProfileTrader } from '../../services/profileApi';
import type { SellerTrustSummary, VerificationTier } from '../../platform/product';
import { VERIFICATION_TIERS } from '../../platform/product';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useSafeOpenURL } from '../../hooks/useSafeOpenURL';
import { formatCompactCount, formatFullCount } from '../../utils/numberFormat';
import { IconSize } from '../../theme/iconTokens';

const COVER_HEIGHT = ProfileLayout.coverHeight;
// Depop `avatar_large` / `profile_image_large_size` = 100dp (resources.arsc)
// — the seam avatar size the reference shop header ships.
const AVATAR_SIZE = ProfileLayout.avatarSkeleton;
const AVATAR_OVERLAP = ProfileLayout.avatarOverlap;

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
 * Authored identity surface — the same identity-first seam the owner hero ships.
 *
 * Composition:
 *   cover (edge-to-edge, gradient fades only)
 *   seam row: avatar (left, overlapping cover) + identity column (right):
 *             name + verification badge, @handle — the name is the FIRST
 *             content band; numbers recede below it
 *   stats: one full-width row — For sale · Followers · Sold (gated counts
 *          render the muted dash, never a fabricated zero)
 *   identity: bio, trust line, context, website
 *   actions: 48pt labelled controls, Radius.xl (16) — the comp_button grammar
 *
 * REA grounding (2026-12-15): Depop class-inventory search failed (JADX bridge
 * "inventory duplicated") and Instagram's classes are obfuscated (0 hits for
 * "ProfileHeader" across 193k classes); web research returned no results this
 * session. Composition is therefore grounded on the repo's decoded reference
 * evidence — Depop `avatar_large`/`profile_image_large_size` = 100dp
 * (resources.arsc), the Depop/IG identity-first seam where the seller's name
 * sits beside the avatar and stats follow — not on fresh binary reads.
 * Previously the stats row preceded the name, so the first content band was
 * three numbers; the seller is the dominant object, the shop metrics are not.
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
  onTabSelect: _onTabSelect,
  onShopSegmentSelect }: ProfileHeroProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('profile');
  // The website row promises an external destination. Opening it goes through the
  // app's one link boundary so a device that cannot take the URL says so and
  // hands back the address, instead of swallowing the rejection.
  const openLink = useSafeOpenURL();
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
  // Privacy gate — a private profile withholds its social counts from
  // non-followers (the aggregate zeroes them and flags canViewSocialContent
  // false). A withheld count is unknown, not zero: render the muted dash —
  // the owner hero's grammar — and never a factual "0 followers". A null
  // stats object is the same unknown.
  const followersCountHidden = viewer?.canViewSocialContent === false || stats == null;
  // Seller rating removed from the hero on request — the trust line keeps
  // response-time and member-since segments only.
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
        {/* Top gradient fade for control contrast — Scrim.top is the
            purpose-built edge scrim for glyph chrome over media. */}
        <LinearGradient
          colors={Scrim.top.colors}
          locations={Scrim.top.locations}
          style={styles.coverTopFade}
          pointerEvents="none"
        />
        {/* Subtle bottom fade around the avatar seam — no hard dark strip.
            Lighter than every Scrim level; the named stops start at 0.30,
            which is a glyph-contrast ground, not this decorative softening. */}
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.10)']}
          style={styles.coverBottomFade}
          pointerEvents="none"
        />
      </Reanimated.View>

      {/* ── Hero root — position relative for absolute avatar ── */}
      <View style={styles.heroRoot}>
        {/* ── Avatar — absolutely positioned at the cover/canvas seam ── */}
        <View style={styles.avatarAbsolute}>
          {displayAvatar ? (
            <CachedImage
              uri={displayAvatar}
              style={styles.avatar}
              containerStyle={{ width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: Radius.full }}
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
          {/* ── Seam row — avatar (left) + identity column (right) ──
              The seller's name and handle sit beside the avatar so the first
              content band reads as identity — the same seam MyProfileIdentityHero
              ships, so both heroes publish one composition instead of two. */}
          <View style={styles.seamRow}>
            <View style={styles.seamSpacer} />
            <View style={styles.identityColumn}>
              <View style={styles.displayNameRow}>
                <Text style={styles.displayName} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                  {targetProfile?.displayName || displayUsername}
                </Text>
                {verificationTier ? (
                  <AppIcon
                    name={VERIFICATION_TIERS[verificationTier].icon}
                    size="compact"
                    color={VERIFICATION_TIERS[verificationTier].color === 'brand' ? 'brand' : 'successText'}
                    style={styles.verifiedBadge}
                    accessibilityLabel={VERIFICATION_TIERS[verificationTier].label}
                  />
                ) : null}
              </View>
              <Text style={styles.username} numberOfLines={1}>
                @{targetProfile?.username ?? 'thryft'}
              </Text>
            </View>
          </View>

          {/* ── Stats row — one full-width row below identity ──
              For sale · Followers · Sold. Stats are the "reputation layer" —
              users process them at 0.5–1.5s, after the identity band. Grouping
              them in one row reduces cognitive load vs scattering across
              sections. Compact notation (1.2K, 3.4M) enables instant scanning
              while accessibility labels carry the full count.

              Styling: no bordered cards and no divider rules (Depop shop
              grammar — spacing alone separates the stats). Tabular numerals
              so digits align across stats. Tapping inventory counts opens the
              matching shop segment. */}
          <View style={styles.seamStats}>
              <Pressable
                style={({ pressed }) => [styles.seamStat, pressed && { opacity: 0.55 }]}
                onPress={() => onShopSegmentSelect('forsale')}
                accessibilityRole="button"
                accessibilityLabel={t('hero.forSaleA11y', { count: formatFullCount(activeCount) })}
              >
                <Text style={styles.seamStatValue} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{formatCompactCount(activeCount)}</Text>
                <Text style={styles.seamStatLabel} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('hero.statForSale')}</Text>
              </Pressable>
              {followersCountHidden ? (
                // Withheld count — information, not a control. The roster
                // endpoints are gated under the same rule, so opening the
                // connections sheet could only ever show a fabricated empty
                // list; the stat renders the dash, carries no count in its
                // accessibility label, and stays inert.
                <View
                  style={styles.seamStat}
                  accessibilityLabel={t('hero.statFollowers')}
                >
                  <Text style={styles.seamStatValue} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>—</Text>
                  <Text style={styles.seamStatLabel} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('hero.statFollowers')}</Text>
                </View>
              ) : (
                <Pressable
                  style={({ pressed }) => [styles.seamStat, pressed && { opacity: 0.55 }]}
                  onPress={() => onOpenConnections('followers')}
                  accessibilityRole="button"
                  accessibilityLabel={t('hero.followersA11y', { count: formatFullCount(followerCount) })}
                >
                  <Text style={styles.seamStatValue} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{formatCompactCount(followerCount)}</Text>
                  <Text style={styles.seamStatLabel} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('hero.statFollowers')}</Text>
                </Pressable>
              )}
              <Pressable
                style={({ pressed }) => [styles.seamStat, pressed && { opacity: 0.55 }]}
                onPress={() => onShopSegmentSelect('sold')}
                accessibilityRole="button"
                accessibilityLabel={t('hero.soldA11y', { count: formatFullCount(soldCount) })}
              >
                <Text style={styles.seamStatValue} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{formatCompactCount(soldCount)}</Text>
                <Text style={styles.seamStatLabel} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('hero.statSold')}</Text>
              </Pressable>
          </View>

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

          {/* Trust line — one muted run: Replies in 2h · Joined June 2026.
              The star-rating mark was removed from the hero on request.
              Every segment renders only from a real server field — a
              seller with no track record shows no line at all. */}
          {sellerTrust?.responseTimeLabel || memberSince ? (
            <View style={styles.trustBlock}>
              <View style={styles.trustMetaRow}>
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
              onPress={() => void openLink(targetProfile.website, targetProfile.website ?? undefined)}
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
                <Text style={[styles.actionBtnText, { color: viewer.isFollowing ? colors.textPrimary : colors.textInverse }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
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
              <AppIcon concept="message" size={IconSize.sm} color="textPrimary" decorative />
              <Text style={[styles.actionBtnText, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('hero.message')}</Text>
            </AnimatedPressable>
            <AnimatedPressable
              style={styles.moreHit}
              onPress={onMore}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t('hero.moreOptionsA11y')}
            >
              <AppIcon concept="more" size="compact" color="textPrimary" decorative />
            </AnimatedPressable>
          </View>
        ) : null}
      </View>
    </View>
  );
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
    height: Space.xlXxl * 2 },
  coverBottomFade: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: Space.xlXxl },

  // Hero root
  heroRoot: {
    position: 'relative',
    backgroundColor: colors.background },

  // Avatar — absolutely positioned at the exact cover/canvas seam
  avatarAbsolute: {
    position: 'absolute',
    top: -AVATAR_OVERLAP,
    left: Space.md,
    zIndex: ZIndex.elevated },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: Radius.full,
    borderWidth: Stroke.mediaRing,
    borderColor: colors.background },
  avatarMonogram: {
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  monogramText: {
    fontSize: TypographyV2.hero.size,
    fontFamily: TypographyV2.hero.fontFamily,
    color: colors.textSecondary,
    letterSpacing: TypographyV2.hero.letterSpacing },

  // Identity canvas — no top padding; seamRow reserves avatar overlap space
  identityCanvas: {
    paddingHorizontal: Space.md,
    paddingTop: 0,
    paddingBottom: Space.sm },

  // Seam row — begins immediately at canvas boundary, reserves avatar overlap
  // height. The row holds the avatar (left, absolutely positioned) and the
  // identity column (right): name + verification, @handle. Identity is the
  // first content band — the same seam MyProfileIdentityHero ships.
  seamRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    minHeight: AVATAR_OVERLAP + Space.xs,
    marginBottom: Space.xs },
  seamSpacer: {
    // Reserves horizontal space for the avatar so identity doesn't overlap it.
    width: AVATAR_SIZE + Space.sm },
  identityColumn: {
    flex: 1,
    paddingTop: Space.xxs },
  // Stats row — one full-width row below identity; spacing gaps (not bordered
  // cards) separate the cells.
  seamStats: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    marginBottom: Space.xs },
  seamStat: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    // The stat cell declares its own 44pt box (the inline-control floor every
    // reference ships) instead of padding a text block with vertical hitSlop —
    // closed under the touch-area derivation gate, 2026-11-03.
    minHeight: Control.hit,
    paddingVertical: Space.xs },
  // Stat value — 16/700 tabular, the shared profile-stat grammar both
  // heroes now publish (MyProfileIdentityHero ships the same pair).
  seamStatValue: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: Typography.family.bold,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  // Stat label — 13pt muted, regular weight; one consistent style shared
  // with the owner hero's stat words.
  seamStatLabel: {
    fontSize: TypographyV2.captionElevated.size,
    fontFamily: Typography.family.regular,
    color: colors.textMuted,
    marginTop: Space.xxs,
    letterSpacing: TypographyV2.captionElevated.letterSpacing },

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
    letterSpacing: TypographyV2.screenTitle.letterSpacing,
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

  // Trust line — one muted meta run joined by quiet dots. The rating segment
  // was removed from the hero on request; the styles that carried it are gone
  // with it rather than lying dormant.
  trustBlock: {
    paddingVertical: Space.xxs,
    marginBottom: Space.xs },
  trustMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap' },
  trustMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  trustDot: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginHorizontal: Space.xs },

  // Actions — Pinterest comp_button grammar: two equal 48pt labelled
  // controls (one filled, one hairline) + a transparent overflow target.
  // Hairline top border separates the row from the identity canvas.
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.background },
  // Shared labelled-control body — `ButtonGeometry.lg` publishes the
  // comp_button floor: 48pt min height, Radius.xl (16) corner, 6pt
  // icon-to-label gap. The two buttons read as one parallel pair.
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: ButtonGeometry.lg.iconGap,
    minHeight: ButtonGeometry.lg.minHeight,
    borderRadius: ButtonGeometry.lg.radius },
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
    // comp_button_large_text_size = 16sp — sectionTitle is the 16pt role.
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily },
  // Overflow — transparent 44pt hit target, glyph only.
  moreHit: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  btnDisabled: { opacity: State.disabledOpacity } });
}
