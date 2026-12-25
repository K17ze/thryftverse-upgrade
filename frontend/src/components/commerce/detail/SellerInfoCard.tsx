/**
 * SellerInfoCard — the Depop-grade seller strip for the product page.
 *
 * One row: avatar, shop identity (name + verification + away marker),
 * and the two facts a buyer reads on a strip — star rating with review
 * count, and completed sales — folded into the subline. Trailing are a
 * transparent message glyph and one compact outlined Follow pill. The
 * identity region is the sole profile navigation target (no "View Shop"
 * label-everything text); the action affordances are siblings of the
 * pressable, never nested inside it.
 *
 * Response-rate / dispatch facts are NOT repeated here — the first-
 * viewport trust dossier already owns them, and restating them inside
 * the strip is duplication, not signal. Below the row only the earned
 * `SellerStandardsBadges` render (badges are a different signal class
 * than stats).
 *
 * Per AGENTS.md §4 (surface budget): flat on the page canvas — a
 * hairline top border (drawn by the section) separates it from the
 * identity chapter; avatar uses Radius.full; the Follow pill shares the
 * compact-utility radius with the condition chip so the viewport keeps
 * a two-radius grammar. No card-on-card.
 *
 * Truthful UI (AGENTS.md §11): stats only render when the seller trust
 * summary actually carries the value. Missing values are omitted, never
 * fabricated.
 */
import React from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Space, Radius, Control, PressScale, Stroke, HitSlop } from '../../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../../theme/typography.v2';
import { Motion } from '../../../theme/motionTokens';
import { useHaptic } from '../../../hooks/useHaptic';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { CachedImage } from '../../CachedImage';
import { VerificationBadge, resolveVerificationTier } from '../../ui/VerificationBadge';
import { SellerStandardsBadges } from './SellerStandardsBadges';
import { AppIcon } from '../../common/AppIcon';
import { AnimatedPressable } from '../../AnimatedPressable';
import { IconSize } from '../../../theme/iconTokens';
import { formatShortDate, formatRelativeTime } from '../../../utils/dateFormat';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { describeSellerStanding } from '../../../utils/sellerStanding';
import type { SellerTrustSummary } from '../../../platform/product';

export interface SellerInfoCardProps {
  seller: SellerTrustSummary;
  /** True when the current viewer is the listing owner (hides Follow/Message). */
  isOwner?: boolean;
  /** Follow button state. */
  isFollowing?: boolean;
  isFollowPending?: boolean;
  onFollow?: () => void;
  onMessage?: () => void;
  /** Navigate to the seller's shop / profile. */
  onViewShop?: () => void;
}

export function SellerInfoCard({
  seller,
  isOwner = false,
  isFollowing = false,
  isFollowPending = false,
  onFollow,
  onMessage,
  onViewShop }: SellerInfoCardProps) {
  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('listing');
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();

  const handleAction = (cb: () => void) => {
    if (!reducedMotion) haptic.light();
    cb();
  };

  // ── Depop-grade subline — the two facts a buyer reads on a seller
  //    strip: star rating (with review count) and completed sales.
  //    Response rate / dispatch are deliberately NOT repeated here —
  //    the downstream trust dossier owns those facts, and
  //    restating them inside the strip is duplication, not signal.
  //    When neither reputation fact exists the subline falls back to
  //    location; with neither, the row carries the name alone. ──
  const standing = describeSellerStanding(tt, {
    rating: seller.rating,
    reviewCount: seller.reviewCount,
  });
  const reputationParts: string[] = [];
  if (standing) {
    // The phrase is the one every other trading surface renders, from the catalogue the
    // checkout item card has always used. This strip used to write its own "4.8 (12)".
    reputationParts.push(standing.phrase);
  }
  // eBay/Vinted's "N% positive" claim — server-derived from the same scored
  // review set as the average above (never a client re-type), fail-closed:
  // an unrated seller emits null and this segment simply does not render.
  if (typeof seller.positiveFeedbackPct === 'number') {
    reputationParts.push(
      tt('detail.positiveFeedbackPct', { pct: seller.positiveFeedbackPct }),
    );
  }
  if (seller.completedSales != null && seller.completedSales > 0) {
    reputationParts.push(
      tt('detail.soldCount', {
        // String count — keeps i18next on the plain interpolation path
        // (a numeric count would trigger plural-form key resolution).
        count: seller.completedSales >= 1000
          ? `${(seller.completedSales / 1000).toFixed(1)}k`
          : String(seller.completedSales),
      }),
    );
  }
  // ── Live presence (Vinted seller card "Last seen an hour ago") —
  //    TTL-honest server projection: online states "Active now"; a
  //    statable heartbeat states the moment; neither states nothing
  //    (fail-closed — no heartbeat, no claim). Its own muted meta line
  //    under the name, NOT folded into the reputation subline: presence
  //    is state, not reputation.
  const presenceLabel = seller.isOnline === true
    ? tt('detail.sellerActiveNow')
    : seller.lastSeenAt
      ? tt('detail.sellerLastSeen', { when: formatRelativeTime(seller.lastSeenAt) })
      : null;
  const subline = reputationParts.length > 0
    ? reputationParts.join(' · ')
    : seller.location ?? null;

  const verificationTier = resolveVerificationTier(seller.verified, seller.verificationTier);

  // Seller away — `holidayMode` arrives pre-resolved on this payload:
  // GET /sellers/:id emits it only while the seller is effectively away
  // (backend lib/sellerAway.ts computes expiry at read time), so the raw
  // flag is already the same buyer-facing truth CommerceTrustDossier's
  // away row reads. `holidayModeUntil` is emitted only while away and a
  // real return date was published — render it verbatim, never derive.
  const sellerAway = seller.holidayMode === true;

  return (
    <View style={styles.container}>
      {/* ── One-row seller strip (Depop pattern) ──
          Avatar + shop identity + follow, on a single row. The identity
          region is the profile navigation; the trailing actions are
          siblings, not nested inside the nav target — nested pressables
          would both confuse the a11y tree and swallow touch geometry. */}
      <View style={styles.stripRow}>
        <AnimatedPressable
          onPress={onViewShop}
          disabled={!onViewShop}
          scaleValue={PressScale.tap}
          activeOpacity={0.85}
          style={styles.identityPress}
          accessibilityLabel={tt('detail.viewShopA11y', { name: seller.username })}
          accessibilityRole="button"
          accessibilityHint={tt('detail.viewShopHint')}
        >
          <View style={[styles.avatar, { backgroundColor: colors.surfaceAlt }]}>
            {seller.avatar ? (
              <CachedImage
                uri={seller.avatar}
                style={styles.avatarImage}
                transition={Motion.duration.normal}
                emptyIcon="person-outline"
              />
            ) : (
              <Text style={[styles.avatarInitial, { color: colors.textSecondary }]}>
                {seller.username.charAt(0).toUpperCase()}
              </Text>
            )}
          </View>
          <View style={styles.identityText}>
            <View style={styles.nameRow}>
              <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>
                {seller.username}
              </Text>
              {verificationTier ? <VerificationBadge tier={verificationTier} compact /> : null}
              {sellerAway ? (
                <View style={styles.awayBadge}>
                  {/* Outline by default — the away mark is a resting state,
                      not a selected one — and decorative, since the badge text
                      already states the fact. */}
                  <AppIcon name="pause-circle-outline" size={IconSize.xs} color="textMuted" decorative />
                  <Text style={[styles.awayBadgeText, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {seller.holidayModeUntil
                      ? tt('detail.sellerAwayBack', { date: formatShortDate(seller.holidayModeUntil) })
                      : tt('detail.sellerAway')}
                  </Text>
                </View>
              ) : null}
            </View>
            {presenceLabel ? (
              <Text
                style={[styles.presenceText, { color: colors.textMuted }]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
              >
                {presenceLabel}
              </Text>
            ) : null}
            {subline ? (
              <View style={styles.sublineRow}>
                {standing?.ratingText != null ? (
                  <AppIcon
                    name="star"
                    size={IconSize.micro}
                    color={colors.textSecondary}
                    decorative
                  />
                ) : null}
                <Text style={[styles.sublineText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {subline}
                </Text>
              </View>
            ) : null}
          </View>
        </AnimatedPressable>

        {/* Trailing actions — the message affordance is a transparent
            44pt glyph (no pill chrome); Follow is the one contained
            control, a compact outlined pill. Both live on the same row
            as the identity — no second action line. */}
        {!isOwner && onMessage ? (
          <AnimatedPressable
            onPress={() => handleAction(onMessage)}
            hitSlop={HitSlop.around(IconSize.md)}
            scaleValue={PressScale.tap}
            activeOpacity={0.85}
            style={styles.iconAction}
            accessibilityLabel={tt('detail.messageSellerA11y', { name: seller.username })}
            accessibilityRole="button"
            accessibilityHint={tt('detail.messageSellerHint')}
          >
            <AppIcon
              concept="inbox"
              size={IconSize.md}
              color={colors.textSecondary}
              decorative
            />
          </AnimatedPressable>
        ) : null}
        {!isOwner && onFollow ? (
          <AnimatedPressable
            onPress={() => handleAction(onFollow)}
            disabled={isFollowPending}
            scaleValue={PressScale.tap}
            activeOpacity={0.85}
            style={[
              styles.followPill,
              {
                borderColor: isFollowing ? colors.borderSubtle : colors.border,
              },
              isFollowPending && { opacity: 0.6 },
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: isFollowing, busy: isFollowPending }}
            accessibilityLabel={isFollowing
              ? tt('detail.unfollowSellerA11y', { name: seller.username })
              : tt('detail.followSellerA11y', { name: seller.username })}
            accessibilityHint={isFollowing
              ? tt('detail.followStateHintOn')
              : tt('detail.followStateHintOff')}
          >
            <Text
              style={[
                styles.followPillText,
                { color: isFollowing ? colors.textSecondary : colors.textPrimary },
              ]}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            >
              {isFollowPending
                ? tt('detail.followPending')
                : isFollowing
                  ? tt('detail.following')
                  : tt('detail.follow')}
            </Text>
          </AnimatedPressable>
        ) : null}
      </View>

      {/* Trust signals — reuse canonical badge primitives. Earned badges
          only; the rating/sales reputation already lives in the subline. */}
      <SellerStandardsBadges sellerTrust={seller} size="sm" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.smMd,
    gap: Space.sm },
  // The strip — one row: identity press region + trailing actions.
  stripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    minHeight: Control.hit },
  // Identity region is the shop navigation target. It flexes so the
  // trailing actions never get squeezed, and the press feedback covers
  // the avatar + name as one unit.
  identityPress: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minWidth: 0,
    minHeight: Control.row },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: PressScale.gentle }] },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0 },
  avatarImage: {
    width: '100%',
    height: '100%' },
  avatarInitial: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  identityText: {
    flex: 1,
    gap: Space.xxs,
    flexShrink: 1,
    minWidth: 0 },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  name: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    flexShrink: 1 },
  // Inline away marker — flat icon + muted meta text, no pill chrome.
  // Sits in the name row next to the verification badge.
  awayBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    flexShrink: 0 },
  awayBadgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  // Subline — "★ 4.9 (120) · 240 sold" or the location fallback. The
  // star glyph is drawn, not a unicode char, so it renders consistently
  // across platforms and matches the icon grammar.
  sublineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  sublineText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    flexShrink: 1 },
  // Live presence ("Active now" / "Last seen 3 hours ago") — muted meta
  // weight under the name; state, not reputation, so it never joins the
  // rating subline.
  presenceText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xxs },
  // Message — a transparent 44pt glyph target (no pill chrome). The
  // icon is the affordance; a contained button here would compete with
  // the follow pill.
  iconAction: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0 },
  // Follow — the strip's single contained control: compact outlined
  // pill at the compact-utility radius (shared with the condition
  // chip so the viewport keeps a two-radius grammar).
  followPill: {
    borderWidth: Stroke.standard,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.xs + 1,
    minHeight: Control.chromeCompact,
    justifyContent: 'center',
    flexShrink: 0 },
  followPillText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily } });
