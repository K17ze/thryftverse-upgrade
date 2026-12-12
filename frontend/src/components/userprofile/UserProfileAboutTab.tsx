import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useSafeOpenURL } from '../../hooks/useSafeOpenURL';
import type { PublicProfileUser, PublicProfileStorefrontSummary } from '../../services/profileApi';
import type { SellerTrustSummary } from '../../platform/product';

interface UserProfileAboutTabProps {
  targetProfile: PublicProfileUser | null;
  storefrontSummary: PublicProfileStorefrontSummary | null;
  sellerTrust?: SellerTrustSummary | null;
}

/**
 * About tab — static editorial content, not a paginated list.
 * Renders bio, website, shop policies and trust signals. Bypasses the
 * loading/error/empty states of the listing queries since the data is
 * already resolved by the public profile aggregate.
 */
export function UserProfileAboutTab({ targetProfile, storefrontSummary, sellerTrust }: UserProfileAboutTabProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('profile');
  // The row's "open" glyph promises an external destination, so this is where it
  // is delivered — through the app's one link boundary, which names the failure
  // and hands the address back rather than dropping it.
  const openLink = useSafeOpenURL();
  const MUTED = colors.textMuted;
  const TEXT = colors.textPrimary;
  const BORDER = colors.border;

  const bio = targetProfile?.bio?.trim();
  const website = targetProfile?.website?.trim();
  const hasPolicies = Boolean(sellerTrust);
  const hasAboutContent = Boolean(bio || website || hasPolicies || storefrontSummary?.announcement?.trim());
  if (!hasAboutContent) {
    return (
      <View style={styles.listState}>
        <Text style={[styles.listStateTitle, { color: TEXT }]}>{t('about.emptyTitle')}</Text>
        <Text style={[styles.listStateSub, { color: MUTED }]}>{t('about.emptyBody')}</Text>
      </View>
    );
  }
  return (
    <View style={{ paddingTop: Space.md, paddingBottom: Space.xxl * 2 + Space.xs }}>
      {storefrontSummary?.announcement?.trim() ? (
        <View style={styles.aboutContainer}>
          <Text style={[styles.announcementText, { color: TEXT }]}>
            {storefrontSummary.announcement.trim()}
          </Text>
        </View>
      ) : null}

      {/* The bio is the tab's content — the tab label is the section
          context, so no repeated "About" heading restates it. */}
      {bio ? (
        <View style={styles.aboutContainer}>
          <Text style={[styles.aboutBio, { color: TEXT }]}>{bio}</Text>
        </View>
      ) : null}

      {website ? (
        <View style={styles.aboutContainer}>
          {/* Website — a real link, same normalization + a11y contract as
              ProfileHero's website seam (the "open" glyph promises an
              external destination, so the row must deliver it). */}
          <Pressable
            style={({ pressed }) => [styles.aboutRow, { borderBottomColor: BORDER }, styles.aboutRowLast, pressed && { opacity: 0.6 }]}
            onPress={() => void openLink(website, website)}
            accessibilityRole="link"
            accessibilityLabel={t('hero.openWebsiteA11y', { url: website })}
          >
            <Text style={[styles.aboutLabel, { color: MUTED }]}>{t('about.website')}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.xs }}>
              <Text style={[styles.aboutValue, { color: TEXT }, { flexShrink: 1 }]} numberOfLines={1}>{website}</Text>
              <AppIcon name="open" size="micro" color="textMuted" decorative />
            </View>
          </Pressable>
        </View>
      ) : null}

      {/* Shop policies — dispatch/response details from seller trust. */}
      <View style={styles.aboutContainer}>
        <Text style={[styles.aboutSectionTitle, { color: TEXT }]}>{t('about.shopPolicies')}</Text>
        <View style={[styles.aboutRow, { borderBottomColor: BORDER }]}>
          <Text style={[styles.aboutLabel, { color: MUTED }]}>{t('about.payments')}</Text>
          <Text style={[styles.aboutValue, { color: TEXT }]}>{t('about.paymentsValue')}</Text>
        </View>
        <View style={[styles.aboutRow, { borderBottomColor: BORDER }]}>
          <Text style={[styles.aboutLabel, { color: MUTED }]}>{t('about.shipping')}</Text>
          <Text style={[styles.aboutValue, { color: TEXT }]}>
            {storefrontSummary?.policies?.shipping?.trim()
              ? storefrontSummary.policies.shipping.trim()
              : sellerTrust?.dispatchTimeLabel
                ? t('about.shippingDispatch', { label: sellerTrust.dispatchTimeLabel.toLowerCase() })
                : t('about.shippingFallback')}
          </Text>
        </View>
        <View style={[styles.aboutRow, { borderBottomColor: BORDER }]}>
          <Text style={[styles.aboutLabel, { color: MUTED }]}>{t('about.returns')}</Text>
          <Text style={[styles.aboutValue, { color: TEXT }]}>
            {storefrontSummary?.policies?.returns?.trim()
              ? storefrontSummary.policies.returns.trim()
              : t('about.returnsFallback')}
          </Text>
        </View>
        {storefrontSummary?.policies?.additional?.trim() ? (
          <View style={[styles.aboutRow, { borderBottomColor: BORDER }]}>
            <Text style={[styles.aboutLabel, { color: MUTED }]}>{t('about.policies')}</Text>
            <Text style={[styles.aboutValue, { color: TEXT }]}>{storefrontSummary.policies.additional.trim()}</Text>
          </View>
        ) : null}
        {sellerTrust?.responseRate !== null && sellerTrust?.responseRate !== undefined ? (
          <View style={[styles.aboutRow, { borderBottomColor: BORDER }]}>
            <Text style={[styles.aboutLabel, { color: MUTED }]}>{t('about.responseRate')}</Text>
            <Text style={[styles.aboutValue, { color: TEXT }]}>{sellerTrust.responseRate}%</Text>
          </View>
        ) : null}
        <View style={[styles.aboutRow, { borderBottomColor: BORDER }, styles.aboutRowLast]}>
          <Text style={[styles.aboutLabel, { color: MUTED }]}>{t('about.response')}</Text>
          <Text style={[styles.aboutValue, { color: TEXT }]}>
            {sellerTrust?.responseTimeLabel
              ? t('about.responseTime', { label: sellerTrust.responseTimeLabel.toLowerCase() })
              : t('about.responseFallback')}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  listState: { alignItems: 'center', justifyContent: 'center', paddingVertical: Space.xl, paddingHorizontal: Space.md, gap: Space.sm },
  listStateTitle: { fontSize: TypographyV2.bodyStrong.size, fontFamily: FontFamily.semibold },
  listStateSub: { fontSize: TypographyV2.meta.size, fontFamily: FontFamily.regular, textAlign: 'center' },
  announcementText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.body.lineHeight,
  },
  // About tab — flat editorial rows, mirroring MyProfile About composition.
  aboutContainer: { paddingHorizontal: Space.md },
  aboutSectionTitle: {
    fontSize: TypographyV2.label.size,
    fontFamily: FontFamily.bold,
    // `label` tracking is uppercase-tuned; this copy is sentence-case.
    letterSpacing: TypographyV2.meta.letterSpacing,
    paddingTop: Space.mdLg,
    paddingBottom: Space.sm },
  aboutBio: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.body.lineHeight },
  aboutRow: {
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Space.xs },
  aboutRowLast: { borderBottomWidth: 0 },
  aboutLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing },
  aboutValue: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.body.lineHeight },
});
