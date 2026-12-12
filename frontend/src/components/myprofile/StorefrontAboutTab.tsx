import React from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet } from 'react-native';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Motion } from '../../theme/motionTokens';
import { Control, FontFamily, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useSafeOpenURL } from '../../hooks/useSafeOpenURL';
import type { SellerTrustSummary } from '../../platform/product';
import type { StorefrontPolicies } from '../../services/storefrontApi';

// Scroll-bottom clearance under the tab rail — a rung-composed 100pt so the
// last row clears the dock. Shared literal across the storefront tab bodies.
const SCROLL_BOTTOM_CLEARANCE = Space.xxl * 2 + Space.xs;

export interface CoOwnHoldingPreview {
  id: string;
  title: string;
  image: string;
  yourUnits: number;
}

export interface StorefrontAboutTabProps {
  coOwnHoldings: CoOwnHoldingPreview[];
  website: string | null;
  sellerTrust: SellerTrustSummary | null | undefined;
  /** Seller-authored shop note + policies from the owner's storefront. */
  shopAnnouncement: string | null;
  shopPolicies: StorefrontPolicies | null;
  reducedMotion: boolean;
  onViewPortfolio: () => void;
  onEditShop: () => void;
}

/**
 * About tab body — flat editorial layout showing co-own portfolio preview,
 * website, and shop policies. Extracted from MyProfileScreen.
 */
export function StorefrontAboutTab({
  coOwnHoldings,
  website,
  sellerTrust,
  shopAnnouncement,
  shopPolicies,
  reducedMotion,
  onViewPortfolio,
  onEditShop }: StorefrontAboutTabProps) {
  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('myProfile');
  // The same action the public profile's hero and About tab offer, asked with the
  // same vocabulary (`profile:hero.*`) rather than a copy written here, and
  // opened through the app's one link boundary.
  const openLink = useSafeOpenURL();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <Reanimated.View
      key="about"
      entering={reducedMotion ? undefined : FadeIn.duration(Motion.transitions.tabSwitch.duration)}
      style={{ backgroundColor: colors.background, paddingBottom: SCROLL_BOTTOM_CLEARANCE, paddingTop: Space.md }}
    >
      {/* ── CO-OWN PORTFOLIO PREVIEW — recessed into About tab ── */}
      {coOwnHoldings.length > 0 ? (
        <AnimatedPressable
          style={styles.portfolioPreview}
          onPress={onViewPortfolio}
          accessibilityRole="button"
          accessibilityLabel={tt('accessibility.viewCoOwnPortfolio')}
          accessibilityHint={tt('accessibility.viewCoOwnPortfolioHint')}
        >
          <View style={styles.portfolioHeader}>
            <Text style={styles.portfolioLabel}>{tt('about.coOwnPortfolio')}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.xxs }}>
              <Text style={styles.portfolioHoldingUnits}>{tt('about.viewAll')}</Text>
              <AppIcon concept="chevron-right" size="micro" color="textMuted" decorative />
            </View>
          </View>
          <View style={styles.portfolioHoldings}>
            {coOwnHoldings.slice(0, 3).map((h) => (
              <View key={h.id} style={styles.portfolioHoldingCard}>
                {h.image ? (
                  <CachedImage
                    uri={h.image}
                    style={styles.portfolioHoldingImage}
                    contentFit="cover"
                  />
                ) : (
                  <View style={[styles.portfolioHoldingImage, { backgroundColor: colors.surfaceAlt }]} />
                )}
                <View style={styles.portfolioHoldingInfo}>
                  <Text style={styles.portfolioHoldingTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {h.title}
                  </Text>
                  <Text style={styles.portfolioHoldingUnits} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {h.yourUnits} {h.yourUnits === 1 ? tt('about.unit') : tt('about.units')}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </AnimatedPressable>
      ) : null}

      {shopAnnouncement?.trim() ? (
        <View style={styles.aboutContainer}>
          <Text style={styles.announcementText}>{shopAnnouncement.trim()}</Text>
        </View>
      ) : null}

      {website ? (
        <View style={styles.aboutContainer}>
          {/* Website — a real link, same normalization + a11y contract as
              the identity-hero website seam (the "open" glyph promises an
              external destination, so the row must deliver it). */}
          <Pressable
            style={({ pressed }) => [styles.aboutRow, styles.aboutRowLast, pressed && { opacity: 0.6 }]}
            onPress={() => void openLink(website, website)}
            accessibilityRole="link"
            accessibilityLabel={tt('profile:hero.openWebsiteA11y', { url: website })}
          >
            <Text style={styles.aboutLabel}>{tt('about.website')}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.xs }}>
              <Text style={[styles.aboutValue, { flexShrink: 1 }]} numberOfLines={1}>{website}</Text>
              <AppIcon name="open" size="micro" color="textMuted" decorative />
            </View>
          </Pressable>
        </View>
      ) : null}

      {/* Shop policies — canonical home for dispatch/response details.
          Trust badges above show a compact "Replies Xh" pill; this section
          provides the full policy context without duplicating the badge. */}
      <View style={styles.aboutContainer}>
        <Text style={styles.aboutSectionTitle}>{tt('about.shopPolicies')}</Text>
        <View style={styles.aboutRow}>
          <Text style={styles.aboutLabel}>{tt('about.payments')}</Text>
          <Text style={styles.aboutValue}>{tt('about.paymentsValue')}</Text>
        </View>
        <View style={styles.aboutRow}>
          <Text style={styles.aboutLabel}>{tt('about.shipping')}</Text>
          <Text style={styles.aboutValue} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {shopPolicies?.shipping?.trim()
              ? shopPolicies.shipping.trim()
              : sellerTrust?.dispatchTimeLabel
                ? tt('about.shippingSeller', { label: sellerTrust.dispatchTimeLabel.toLowerCase() })
                : tt('about.shippingDefault')}
          </Text>
        </View>
        <View style={styles.aboutRow}>
          <Text style={styles.aboutLabel}>{tt('about.returns')}</Text>
          <Text style={styles.aboutValue} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {shopPolicies?.returns?.trim() ? shopPolicies.returns.trim() : tt('about.returnsValue')}
          </Text>
        </View>
        {shopPolicies?.additional?.trim() ? (
          <View style={styles.aboutRow}>
            <Text style={styles.aboutLabel}>{tt('about.additionalPolicies')}</Text>
            <Text style={styles.aboutValue} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{shopPolicies.additional.trim()}</Text>
          </View>
        ) : null}
        {sellerTrust?.responseRate !== null && sellerTrust?.responseRate !== undefined ? (
          <View style={styles.aboutRow}>
            <Text style={styles.aboutLabel}>{tt('about.responseRate')}</Text>
            <Text style={styles.aboutValue}>{sellerTrust.responseRate}%</Text>
          </View>
        ) : null}
        <View style={[styles.aboutRow, styles.aboutRowLast]}>
          <Text style={styles.aboutLabel}>{tt('about.response')}</Text>
          <Text style={styles.aboutValue} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {sellerTrust?.responseTimeLabel
              ? tt('about.responseSeller', { label: sellerTrust.responseTimeLabel.toLowerCase() })
              : tt('about.responseDefault')}
          </Text>
        </View>
      </View>

      {!website && !sellerTrust && !shopAnnouncement?.trim() && (
        <Text style={styles.aboutEmpty}>{tt('about.noDetails')}</Text>
      )}

      {/* Owner affordance — the About tab is where the authored copy lands,
          so the edit entry point lives here rather than buried in settings. */}
      <AnimatedPressable
        style={styles.editShopLink}
        onPress={onEditShop}
        accessibilityRole="button"
        accessibilityLabel={tt('about.editShopDetails')}
      >
        <Text style={styles.editShopLinkText}>{tt('about.editShopDetails')}</Text>
        <AppIcon concept="chevron-right" size="xs" color="textMuted" decorative />
      </AnimatedPressable>
    </Reanimated.View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Co-Own portfolio preview — flagship elevated card ──
    portfolioPreview: {
      marginHorizontal: Space.md,
      marginTop: Space.md,
      paddingHorizontal: Space.md,
      paddingVertical: Space.md,
      borderRadius: RadiusRoleValue.contentBlock,
      backgroundColor: colors.surfaceAlt },
    portfolioHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Space.md },
    portfolioLabel: {
      fontSize: TypographyV2.label.size,
      fontFamily: FontFamily.bold,
      // `label` tracking is uppercase-tuned; this copy is sentence-case.
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary },
    portfolioHoldings: {
      flexDirection: 'row',
      gap: Space.md },
    portfolioHoldingCard: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm },
    portfolioHoldingImage: {
      width: Space.xxl,
      height: Space.xxl,
      borderRadius: RadiusRoleValue.mediaThumbnail,
      flexShrink: 0 },
    portfolioHoldingInfo: {
      flexShrink: 1,
      gap: Space.xxs },
    portfolioHoldingTitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textPrimary },
    portfolioHoldingUnits: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.meta.lineHeight,
      fontVariant: ['tabular-nums'] as ['tabular-nums'],
      color: colors.textMuted },

    // About — flat editorial rows, flagship elevated
    aboutContainer: {
      paddingHorizontal: Space.md },
    aboutSectionTitle: {
      fontSize: TypographyV2.label.size,
      fontFamily: FontFamily.bold,
      // `label` tracking is uppercase-tuned; this copy is sentence-case.
      letterSpacing: TypographyV2.meta.letterSpacing,
      paddingTop: Space.mdLg,
      paddingBottom: Space.sm,
      color: colors.textPrimary },
    aboutRow: {
      paddingVertical: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      gap: Space.xs },
    aboutRowLast: {
      borderBottomWidth: 0 },
    aboutLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted },
    aboutValue: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textPrimary },
    announcementText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.body.lineHeight,
      paddingTop: Space.md,
      color: colors.textPrimary },
    aboutEmpty: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      textAlign: 'center',
      paddingVertical: Space.xlXxl,
      color: colors.textMuted },
    editShopLink: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginHorizontal: Space.md,
      marginTop: Space.lg,
      paddingVertical: Space.smPlus,
      minHeight: Control.row },
    editShopLinkText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary } });
}
