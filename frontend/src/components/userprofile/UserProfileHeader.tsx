import React from 'react';
import { ShopInventoryControls, type ShopInventoryControlsProps } from './ShopInventoryControls';
import { View, Text, StyleSheet } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import type {
  PublicProfileUser,
  PublicProfileStats,
  PublicProfileViewer,
  PublicProfileAway,
  PublicProfileTrader,
  PublicProfileStorefrontSummary,
} from '../../services/profileApi';
import type { SellerTrustSummary } from '../../platform/product';
import type { SellerReviewSummary } from '../../services/sellerReviewsApi';
import { ProfileHero } from '../profile/ProfileHero';
import { UserProfileTrustSeam } from './UserProfileTrustSeam';
import { TabRail, SegmentedControl, type TabKey } from '../profile/ProfileTabRail';
import { ReviewSummaryBlock } from '../profile/ProfileReviews';
import { ShopRail, type ShopRailItem } from '../profile/ShopRail';
import { AppIcon } from '../common/AppIcon';
import type { UserProfileTab, UserProfileShopSegment } from '../../hooks/userprofile';
import { formatShortDate } from '../../utils/dateFormat';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface UserProfileHeaderProps {
  targetProfile: PublicProfileUser | null;
  displayUsername: string;
  displayAvatar?: string;
  displayCover: string;
  viewer: PublicProfileViewer | null;
  stats: PublicProfileStats | null;
  activeCount: number;
  soldCount: number;
  reviewCount: number;
  memberSince?: string;
  sellerTrust?: SellerTrustSummary | null;
  traderDisclosure: PublicProfileTrader | null;
  awayState: PublicProfileAway | null;
  storefrontSummary: PublicProfileStorefrontSummary | null;

  shopRailItems: ShopRailItem[];
  inventoryControls?: ShopInventoryControlsProps;
  followPending: boolean;
  isBlocked: boolean;
  scrollY: SharedValue<number>;
  reducedMotion: boolean;
  activeTab: UserProfileTab;
  shopSegment: UserProfileShopSegment;
  tabs: { key: TabKey; label: string; count?: number }[];
  reviewSummary: SellerReviewSummary | null;
  onFollowToggle: () => void;
  onMessage: () => void;
  onMore: () => void;
  onOpenConnections: (segment: 'followers' | 'following') => void;
  onTabChange: (tab: UserProfileTab) => void;
  onSegmentChange: (segment: UserProfileShopSegment) => void;
  onTabRailLayout: (y: number) => void;

  onPressShopItem: (id: string) => void;
}

/**
 * The list header for the public profile, ordered as a storefront rather than
 * a settings page: identity hero → tab rail → inventory controls + curated
 * 3:4 shop window (real backend-pinned items) → status/policy copy → review
 * summary. The tab rail stays first after the hero so its measured Y seeds
 * the sticky-rail threshold; the curated rail is intentionally the first
 * media the eye meets in the first viewport.
 */
export function UserProfileHeader({
  targetProfile,
  displayUsername,
  displayAvatar,
  displayCover,
  viewer,
  stats,
  activeCount,
  soldCount,
  reviewCount,
  memberSince,
  sellerTrust,
  traderDisclosure,
  awayState,
  storefrontSummary,

  shopRailItems,
  inventoryControls,
  followPending,
  isBlocked,
  scrollY,
  reducedMotion,
  activeTab,
  shopSegment,
  tabs,
  reviewSummary,
  onFollowToggle,
  onMessage,
  onMore,
  onOpenConnections,
  onTabChange,
  onSegmentChange,
  onTabRailLayout,

  onPressShopItem,
}: UserProfileHeaderProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const MUTED = colors.textMuted;
  const TEXT = colors.textPrimary;

  return (
    <View>
      <ProfileHero
        targetProfile={targetProfile}
        displayUsername={displayUsername}
        displayAvatar={displayAvatar}
        displayCover={displayCover}
        viewer={viewer}
        stats={stats}
        activeCount={activeCount}
        soldCount={soldCount}
        memberSince={memberSince}
        sellerTrust={sellerTrust}
        traderClassification={traderDisclosure}
        followPending={followPending}
        isBlocked={isBlocked}
        scrollY={scrollY}
        reducedMotion={reducedMotion}
        onFollowToggle={onFollowToggle}
        onMessage={onMessage}
        onMore={onMore}
        onOpenConnections={onOpenConnections}
        onTabSelect={(t) => onTabChange(t)}
        onShopSegmentSelect={(s) => onSegmentChange(s)}
      />

      {/* Trust seam — the visitor-facing storefront reputation band (standing
          + earned badges + completed sales), composed only from the existing
          owners and fail-closed: a seller the record says nothing about
          renders no seam and the layout is untouched. It sits between the
          hero and the tab rail so the rating is in the first viewport — the
          gap the de-instrumented hero left — without becoming a second panel:
          flat metadata on the canvas, the hero still the dominant object. */}
      <UserProfileTrustSeam sellerTrust={sellerTrust} />

      {/* Tab rail - measures Y for sticky threshold. It stays directly after
          the hero (with the trust seam, itself persistent identity chrome,
          between them) so the measured Y — and therefore the sticky-rail
          threshold — reflects only persistent identity chrome, never
          tab-specific content. Status and policy copy is deliberately placed
          BELOW the curated media rail so the first viewport reads as a
          storefront, not a settings page. */}
      <View onLayout={(e) => onTabRailLayout(e.nativeEvent.layout.y)}>
        <TabRail
          tabs={tabs}
          activeKey={activeTab as any}
          onChange={(k) => onTabChange(k)}
          reducedMotion={reducedMotion}
        />
      </View>

      {activeTab === 'Listings' ? (
        <>
          <View style={styles.segmentWrap}>
            <SegmentedControl
              segments={[{ key: 'forsale', label: t('segments.forSale') }, { key: 'sold', label: t('segments.sold') }]}
              activeKey={shopSegment}
              onChange={(k) => onSegmentChange(k)}
              reducedMotion={reducedMotion}
            />
          </View>
          {inventoryControls ? <ShopInventoryControls {...inventoryControls} /> : null}
          {/* Keep controls above the curated window so hiding featured items
              during search cannot move the focused input. */}
          <ShopRail items={shopRailItems} onPressItem={onPressShopItem} />
        </>
      ) : null}

      {/* Status and policy copy lives BELOW the curated 3:4 media rail. All of
          it is backend-gated: null/empty ⇒ no render, so no trust signal is
          fabricated. It remains within the first scroll, just no longer
          displacing the storefront media from the first viewport. */}
      {/* Away-mode banner — the profile aggregate is authoritative (privacy-
          aware, viewer-dependent); sellerTrust is a secondary trust signal. */}
      {awayState?.holidayMode === true ? (
        <View style={[styles.awayBanner, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
          <AppIcon name="pause-circle" size="compact" color="textMuted" decorative />
          <View style={styles.awayBannerTextWrap}>
            <Text style={[styles.awayBannerTitle, { color: TEXT }]}>
              {t('common:awayMode.shopOnHoliday')}
            </Text>
            <Text style={[styles.awayBannerSub, { color: MUTED }]}>
              {awayState.awayMessage?.trim()
                ? awayState.awayMessage.trim()
                : t('common:awayMode.awayDefaultMessage')}
            </Text>
            {awayState.holidayModeUntil ? (
              <Text style={[styles.awayBannerSub, { color: MUTED }]}>
                {t('common:awayMode.backOn', { date: formatShortDate(awayState.holidayModeUntil) })}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Storefront announcement — only a published, real greeting renders.
          No decorative container: the seller's words are the label. */}
      {storefrontSummary?.announcement?.trim() ? (
        <View style={styles.announcementWrap}>
          <Text style={[styles.announcementText, { color: TEXT }]}>
            {storefrontSummary.announcement.trim()}
          </Text>
        </View>
      ) : null}

      {/* DSA Article 30 trader disclosure — legally required in EU/UK. One
          compact, reflowable line instead of a stacked settings-style block;
          every fact is backend-sourced and non-traders see only the class. */}
      {traderDisclosure ? (
        <View style={[styles.traderDisclosureWrap, { borderTopColor: colors.border }]}>
          <Text style={[styles.traderDisclosureText, { color: MUTED }]}>
            <Text style={[styles.traderClassification, { color: TEXT }]}>
              {traderDisclosure.classification === 'trader'
                ? t('trader.business')
                : t('trader.private')}
            </Text>
            {(traderDisclosure.classification === 'trader'
              ? [
                  traderDisclosure.legalName,
                  traderDisclosure.address,
                  traderDisclosure.registrationNumber
                    ? t('trader.reg', { value: traderDisclosure.registrationNumber })
                    : null,
                  traderDisclosure.vatNumber
                    ? t('trader.vat', { value: traderDisclosure.vatNumber })
                    : null,
                  traderDisclosure.contactEmail,
                ]
              : []
            ).filter((fact): fact is string => Boolean(fact)).map((fact, index) => (
              <Text key={index}>{` · ${fact}`}</Text>
            ))}
          </Text>
        </View>
      ) : null}

      {activeTab === 'Reviews' && reviewSummary && reviewCount > 0 ? (
        <ReviewSummaryBlock summary={reviewSummary} />
      ) : null}


    </View>
  );
}

const styles = StyleSheet.create({
  segmentWrap: { paddingHorizontal: Space.md, paddingVertical: Space.sm, flexDirection: 'row' },
  awayBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.smPlus,
    marginHorizontal: Space.md,
    marginTop: Space.sm,
    marginBottom: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smMd,
    borderRadius: RadiusRoleValue.contentBlock,
    borderWidth: StyleSheet.hairlineWidth,
  },
  awayBannerTextWrap: {
    flex: 1,
    gap: Space.xxs,
  },
  awayBannerTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  awayBannerSub: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.meta.lineHeight + 1,
  },
  // Storefront announcement — seller's shop greeting. No decorative
  // container, just text with horizontal padding matching the screen.
  announcementWrap: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.xs,
  },
  announcementText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.body.lineHeight,
  },
  // DSA Article 30 trader disclosure — factual, no decorative chrome.
  // Hairline top separator distinguishes it from the announcement above.
  traderDisclosureWrap: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: Space.xs,
  },
  traderDisclosureText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.meta.lineHeight + 1,
  },
  traderClassification: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    lineHeight: TypographyV2.meta.lineHeight + 1,
  },
});
