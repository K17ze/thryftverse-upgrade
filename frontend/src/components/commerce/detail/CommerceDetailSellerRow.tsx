import React from 'react';
import { View, StyleSheet, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { AvatarSize, Control, HitSlop, PressScale, Radius, Space } from '../../../theme/designTokens';
import { FontFamily } from '../../../theme/fontFamily';
import { TypographyV2 } from '../../../theme/typography.v2';
import { Motion } from '../../../theme/motionTokens';
import { useHaptic } from '../../../hooks/useHaptic';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { describeSellerStanding } from '../../../utils/sellerStanding';
import { formatCompactCount, formatFullCount } from '../../../utils/numberFormat';
import { readerLocale } from '../../../utils/readerLocale';
import { CachedImage } from '../../CachedImage';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { VERIFICATION_TIERS, type VerificationTier } from '../../../platform/product/listingDetailContract';
import { VerificationBadge } from '../../ui/VerificationBadge';

/**
 * The numeric facts a seller/issuer row is allowed to state.
 *
 * Callers hand over numbers, not sentences. eBay's shipped seller row does exactly this:
 * `com.ebay.mobile.discovery.moduledelegates.live.sellerinfo.SeeAllLiveSellerInfoUiState`
 * (read from the base.apk, field_count 8) carries `rating: java.lang.Double`,
 * `transactionScore: java.lang.Integer`, `isSaved: boolean` beside `avatarImageUrl` and
 * `displayName`, and its shared seller component `com.ebay.mobile.verticals.shared.data.SellerInfo`
 * types the displayable text as `TextualDisplay` - language-resolved text produced by the
 * render layer. The presentation config that does exist
 * (`discovery.shared.ui.components.config.DiscoverySellerInfoConfig`, `labelTextColor`,
 * `subtitleTextColor`) carries no copy at all. A row state made of composed sentences, which
 * is what this component used to accept in `statsLine`/`ratingLine`, is the shape the
 * reference does not use, and it is what put hand-written English - "12 sales",
 * "92.4% response", "4.8★" - into two different callers of one component.
 */
export interface CommerceDetailSellerRowFacts {
  /** AVG(order_reviews.rating) as the record states it. null/undefined renders nothing. */
  rating?: number | null;
  /** COUNT(*) of those reviews - the part that makes a score mean anything (§36.3). */
  reviewCount?: number | null;
  /** Completed sales the record carries. */
  completedSales?: number | null;
  /**
   * Offer-response rate, 0-100. This is `positive… / response_rate` from
   * backend/api/src/lib/sellerPerformance.ts:350-371 - the share of the seller's offers in
   * the last 90 days they acted on rather than left pending or expired unanswered - so the
   * copy this number produces says "offers", never "messages".
   */
  responseRatePct?: number | null;
}

/**
 * Seller / issuer row — a slim inline confidence row.
 *
 * Per spec 02: seller/issuer may appear as a compact inline confidence
 * row when enough data exists. Missing seller data must reduce the
 * module, not create a large generic card.
 *
 * The row collapses to a smaller footprint when avatar/rating data is
 * missing. Follow / Message are quiet text actions, not bordered
 * pills.
 *
 * `variant="rich"` expresses the full seller confidence row (avatar,
 * name, verification badge, compact confidence line, one quiet trailing
 * action) so a commerce surface with no separate trust module can present seller confidence in
 * the first viewport. Verification renders only from the caller's `verificationTier` (the
 * tiered badge the product page uses) or the coarse `verified` fallback — never fabricated.
 *
 * Which facts the line carries, and in what order, is owned here and is the order
 * `components/commerce/detail/SellerInfoCard.tsx:78-108` already documents for the card
 * variant: the standing (score with the count behind it), then the sales count, then
 * location as the fall-back when neither reputation fact exists. Response rate is the one
 * fragment that differs by surface and it is stated only when the caller supplies it:
 * ItemDetail has `CommerceTrustDossier` for that fact, and restating it there is duplication;
 * AuctionDetailScreen renders no trust module at all - `AuctionDetailSellerSection` is the
 * only seller-confidence surface on that screen - so the auction passes it and the row says
 * it. Neither variant hides a fact another fact is present: the rich variant used to render
 * `statsLine` *instead of* the tier and location line, which is one row choosing to lie by
 * omission.
 *
 * Every word the row itself speaks comes from the catalogue: the role label, the unnamed-row
 * fallback, the sold count and the response rate are `listing.*` lookups, and the standing
 * comes from `utils/sellerStanding.ts`, the one reading every trading surface already uses.
 *
 * The accessible name carries the confidence facts on purpose. A pressable with an
 * `accessibilityLabel` replaces its children for a screen reader in React Native, so a
 * confidence line inside a labelled row is invisible to a blind reader unless it is folded
 * into that name - the same reason the chat item card states its seller line in the row's
 * label (`components/chat/ChatListingContextBar.tsx`).
 */
export interface CommerceDetailSellerRowProps {
  avatarUri?: string;
  name: string;
  /** Optional verification glyph. */
  verified?: boolean;
  /** The seller's earned verification tier, resolved by the caller the way the PDP resolves it
   *  (`resolveVerificationTier` on the GET /sellers/:id record). When present it renders the
   *  same `VerificationBadge` primitive the product page uses and takes precedence over the
   *  coarse `verified` glyph — one claim, not two. Absent or null renders no badge (fail-closed). */
  verificationTier?: VerificationTier | null;
  /** The numbers this surface's record carries. The row words them; callers do not. */
  facts?: CommerceDetailSellerRowFacts | null;
  /** The earned verification tier as the surface's own copy ("Trusted Seller"). Not a rating:
   *  a rating is a fact the row reads from `facts`, never a string a caller invents. */
  tierLine?: string;
  /** Optional location or dispatch speed line. */
  locationLine?: string;
  /** Optional quiet primary action (Follow / Message). `label` is what the row shows;
   *  `accessibilityLabel` is what a screen reader is told the control does, and is stated
   *  separately because "Follow" names a control while "Follow @name" names an action
   *  (§13) - the split SellerInfoCard's own controls already make. */
  primaryAction?: {
    label: string;
    onPress: () => void;
    accessibilityLabel?: string;
    accessibilityHint?: string;
  };
  /** Optional quiet secondary action. */
  secondaryAction?: {
    label: string;
    onPress: () => void;
    accessibilityLabel?: string;
    accessibilityHint?: string;
  };
  /** What pressing the row does, in the words the surface's own catalogue uses ("Opens the
   *  seller's profile and shop"). The row names the control for a screen reader; only the
   *  caller knows where the control goes, so the hint is the one prop a surface must supply
   *  rather than the row inventing (§13). */
  accessibilityHint?: string;
  /** When set, the row uses this role label instead of the listing one ("Issuer").
   *  Visual treatment is identical. */
  roleLabel?: string;
  /** When true, the row renders with institutional differentiation:
   * a rounded-square avatar and the verification glyph. Use for
   * Co-Own issuers (institutional custodians) to distinguish them
   * from individual sellers. */
  institutional?: boolean;
  /** Presentation density. `compact` (default) is the slim inline row;
   * `rich` uses the elevated numeric line and a trailing quiet action. */
  variant?: 'compact' | 'rich';
  onPress?: () => void;
}

export function CommerceDetailSellerRow({
  avatarUri,
  name,
  verified = false,
  verificationTier,
  facts,
  tierLine,
  locationLine,
  primaryAction,
  secondaryAction,
  roleLabel,
  institutional = false,
  variant = 'compact',
  accessibilityHint,
  onPress }: CommerceDetailSellerRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const isRich = variant === 'rich';

  const handleAction = (cb: () => void) => {
    if (!reducedMotion) haptic.light();
    cb();
  };

  const role = roleLabel ?? (institutional ? t('coOwn:detail.issuerTrust') : t('detail.seller'));

  // The standing is read the way every other surface reads it: the score with the count
  // behind it, the score named as a score when no count exists, and nothing at all when the
  // record carries neither (utils/sellerStanding.ts, §11).
  const standing = describeSellerStanding(t, facts);

  const salesCount = typeof facts?.completedSales === 'number' && Number.isFinite(facts.completedSales)
    ? Math.floor(facts.completedSales)
    : null;
  const responseRate = typeof facts?.responseRatePct === 'number' && Number.isFinite(facts.responseRatePct)
    // backend/api/src/db/migrations/166_seller_trust_table.sql:13 stores this NUMERIC(5,2),
    // a two-decimal reading of a 90-day ratio. A row that prints "92.4%" claims a precision
    // the measure does not have, and a decimal point on a compact line reads as a number
    // being shown off rather than a rate being stated.
    ? Math.max(0, Math.min(100, Math.round(facts.responseRatePct)))
    : null;

  const parts: { said: string; heard: string }[] = [];
  if (standing) {
    parts.push({ said: standing.phrase, heard: standing.spoken });
  }
  if (tierLine) {
    parts.push({ said: tierLine, heard: tierLine });
  }
  if (salesCount != null && salesCount > 0) {
    const said = t('detail.soldCount', { count: formatCompactCount(salesCount) });
    // A compact "1.2K" is display text; a screen reader is given the exact figure, the same
    // split utils/numberFormat.ts exists to make.
    parts.push({ said, heard: t('detail.soldCount', { count: formatFullCount(salesCount, readerLocale()) }) });
  }
  if (responseRate != null && responseRate > 0) {
    const said = t('detail.offerResponseRate', { percent: String(responseRate) });
    parts.push({ said, heard: said });
  }
  const hasReputation = standing != null || salesCount != null;
  // Location is the fall-back, never a co-equal claim - the same rule SellerInfoCard applies.
  if (locationLine && !hasReputation) {
    parts.push({ said: locationLine, heard: locationLine });
  }

  // Fail-closed tier read: a tier the backend did not emit as a known value (or no tier at
  // all) renders no badge. When a tier is stated it replaces the coarse glyph — the row never
  // makes two verification claims at once.
  const badgeTier = verificationTier && VERIFICATION_TIERS[verificationTier] ? verificationTier : null;

  const isFallbackIdentity =
    !avatarUri
    && !verified
    && !badgeTier
    && !tierLine
    && !locationLine
    && !standing
    && (name.trim().toLowerCase() === 'issuer' || name.trim().toLowerCase() === 'seller');
  const displayedName = isFallbackIdentity
    ? (institutional ? t('detail.unnamedIssuerProfile') : t('detail.unnamedSellerProfile'))
    : name;

  const avatar = (avatarUri ? (
    <View style={[styles.avatar, institutional && styles.avatarInstitutional, { backgroundColor: colors.surfaceAlt }]}>
      <CachedImage
        uri={avatarUri}
        style={styles.avatarImage}
        transition={Motion.duration.normal}
        emptyIcon="person-outline"
      />
    </View>
  ) : !isFallbackIdentity ? (
    <View style={[styles.avatar, institutional && styles.avatarInstitutional, { backgroundColor: colors.surfaceAlt }]}>
      <Text style={[styles.avatarInitial, { color: colors.textSecondary }]}>
        {name.charAt(0).toUpperCase()}
      </Text>
    </View>
  ) : null);

  const identityText = (
    <View style={styles.identityText}>
      <View style={styles.nameRow}>
        <Text
          style={[styles.name, { color: colors.textPrimary }]}
          numberOfLines={1}
        >
          {displayedName}
        </Text>
        {badgeTier ? (
          <VerificationBadge tier={badgeTier} compact />
        ) : verified ? (
          institutional ? (
            <AppIcon name="verified" size={IconSize.sm} color="brand" opticalCenter decorative />
          ) : (
            <AppIcon name="protection" variant="filled" focused size={IconSize.sm} color="successText" opticalCenter decorative />
          )
        ) : null}
      </View>
      {parts.length > 0 ? (
        <View style={styles.metaRow}>
          {standing?.ratingText != null ? (
            // The star is the shape of the number that follows it, not a second claim: it is
            // decorative here because the row's own accessible name states the rating in full.
            <AppIcon name="star" size={IconSize.micro} color={colors.textSecondary} decorative />
          ) : null}
          <Text
            style={[isRich ? styles.metaLineRich : styles.metaLine, { color: colors.textSecondary }]}
            numberOfLines={1}
          >
            {parts.map((part) => part.said).join(' · ')}
          </Text>
        </View>
      ) : null}
    </View>
  );

  const spokenName = [
    `${role} ${displayedName}`,
    // The badge is a visible claim inside a labelled pressable, so a screen reader is told
    // it too — the same folding the confidence line below already gets.
    ...(badgeTier ? [VERIFICATION_TIERS[badgeTier].label] : []),
    ...parts.map((part) => part.heard),
  ].join(', ');

  if (isRich) {
    return (
      <View style={styles.container}>
        <Pressable
          onPress={onPress}
          disabled={!onPress}
          style={({ pressed }) => [
            styles.identity,
            onPress && pressed && styles.pressed,
          ]}
          accessibilityLabel={spokenName}
          accessibilityHint={accessibilityHint}
          accessibilityRole={onPress ? 'button' : undefined}
        >
          {avatar}
          {identityText}
        </Pressable>

        {primaryAction ? (
          <Pressable
            onPress={() => handleAction(primaryAction.onPress)}
            hitSlop={HitSlop.around(IconSize.compact)}
            style={({ pressed }) => [styles.actionHitTarget, pressed && styles.actionPressed]}
            accessibilityLabel={primaryAction.accessibilityLabel ?? primaryAction.label}
            accessibilityHint={primaryAction.accessibilityHint}
            accessibilityRole="button"
          >
            <Text style={[styles.quietAction, { color: colors.textPrimary }]}>
              {primaryAction.label}
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        style={({ pressed }) => [
          styles.identity,
          onPress && pressed && styles.pressed,
        ]}
        accessibilityLabel={spokenName}
        accessibilityHint={accessibilityHint}
        accessibilityRole={onPress ? 'button' : undefined}
      >
        {avatar}
        {identityText}
      </Pressable>

      {(primaryAction || secondaryAction) && (
        <View style={styles.actions}>
          {secondaryAction ? (
            <Pressable
              onPress={() => handleAction(secondaryAction.onPress)}
              hitSlop={HitSlop.around(IconSize.compact)}
              style={({ pressed }) => [styles.actionHitTarget, pressed && styles.actionPressed]}
              accessibilityLabel={secondaryAction.accessibilityLabel ?? secondaryAction.label}
              accessibilityHint={secondaryAction.accessibilityHint}
              accessibilityRole="button"
            >
              <Text style={[styles.quietAction, { color: colors.textSecondary }]}>
                {secondaryAction.label}
              </Text>
            </Pressable>
          ) : null}
          {primaryAction ? (
            <Pressable
              onPress={() => handleAction(primaryAction.onPress)}
              hitSlop={HitSlop.around(IconSize.compact)}
              style={({ pressed }) => [styles.actionHitTarget, pressed && styles.actionPressed]}
              accessibilityLabel={primaryAction.accessibilityLabel ?? primaryAction.label}
              accessibilityHint={primaryAction.accessibilityHint}
              accessibilityRole="button"
            >
              <Text style={[styles.quietAction, { color: colors.textPrimary }]}>
                {primaryAction.label}
              </Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingVertical: Space.sm },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    flexShrink: 1,
    minHeight: Control.row },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: PressScale.gentle }] },
  actionPressed: {
    opacity: 0.85 },
  avatar: {
    width: AvatarSize.md,
    height: AvatarSize.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden' },
  // Institutional issuers use a rounded-square avatar to visually
  // distinguish them from individual sellers (circles).
  avatarInstitutional: {
    borderRadius: Radius.md },
  avatarImage: {
    width: '100%',
    height: '100%' },
  avatarInitial: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  identityText: {
    flexShrink: 1,
    gap: Space.xxs },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  name: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.semibold },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  metaLine: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  // Rich-variant line — captionElevated with tabular figures so a row that carries numbers
  // ("4.8 (12 reviews) · 12 sold") scans as one quiet numeric line, not two captions.
  metaLineRich: {
    fontSize: TypographyV2.captionElevated.size,
    lineHeight: TypographyV2.captionElevated.lineHeight,
    fontFamily: TypographyV2.captionElevated.fontFamily,
    fontVariant: ['tabular-nums'] },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    flexShrink: 0 },
  quietAction: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  actionHitTarget: {
    minHeight: Control.row,
    justifyContent: 'center' } });
