import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily, Control, CommerceLayout } from '../../theme/designTokens';
import { CHECKOUT_ACTION_MIN_HEIGHT } from './CheckoutFooter';
import { CHECKOUT_SELECTION_ROW_MIN_HEIGHT, CHECKOUT_SELECTION_ICON_SLOT } from './CheckoutSelectionRow';
import { TypographyV2 } from '../../theme/typography.v2';
import { SkeletonGeometry } from '../../theme/skeletonGeometry';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// CheckoutSkeleton — matches the final checkout layout geometry so the
// loading-to-populated transition has no layout shift. Per AGENTS.md §14:
// "Skeletons should resemble the final layout."
//
// Static placeholders by design (same choice as CoOwnSkeletons and
// ProductDetailSkeleton): geometry-matched `surfaceAlt` blocks on the
// contract-paired CommerceLayout rungs, shimmer opt-in per surface — the
// shared sweep grammar lives in flagship/skeleton/shimmerSweep.tsx
// (UX-polish audit P1-2).
export function CheckoutSkeleton({ colors }: { colors: ThemeColors }) {
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation('commerce');
  const skeletonStyles = useMemo(() => StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.md,
      paddingBottom: Space.sm,
      paddingTop: insets.top,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    headerTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
    },
    headerSpacer: {
      width: Control.hit,
    },
    scrollContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      gap: Space.md,
    },
    itemSummaryBlock: {
      flexDirection: 'row',
      gap: Space.md,
      paddingVertical: Space.sm,
    },
    skeletonImage: {
      // The live CheckoutItemSummary media box, named — not an approximate
      // square (wave-34 item 11 / VNT-039: the loading state declares the
      // final geometry, so populating a populated checkout never reflows).
      width: CommerceLayout.checkoutItemMediaWidth,
      height: CommerceLayout.checkoutItemMediaHeight,
      borderRadius: RadiusRoleValue.mediaThumbnail,
      backgroundColor: colors.surfaceAlt,
    },
    skeletonTextCol: {
      flex: 1,
      gap: Space.xsSm,
      paddingVertical: Space.xs,
    },
    skeletonLine: {
      // Line placeholders stand in for real text rows, so they take the
      // real rows' heights (VNT-039; same grammar as ProductDetailSkeleton
      // and the masonry skeletons). 14pt under-reserved both body (20) and
      // meta (16) lines — the whole column grew when data landed.
      height: TypographyV2.body.lineHeight,
      borderRadius: RadiusRoleValue.compactControl,
      backgroundColor: colors.surfaceAlt,
    },
    skeletonLineMeta: {
      height: TypographyV2.meta.lineHeight,
    },
    skeletonLineShort: {
      width: '60%',
    },
    skeletonLineMedium: {
      width: '80%',
    },
    skeletonRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      paddingVertical: Space.md,
      minHeight: CHECKOUT_SELECTION_ROW_MIN_HEIGHT,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    skeletonIcon: {
      width: CHECKOUT_SELECTION_ICON_SLOT,
      height: CHECKOUT_SELECTION_ICON_SLOT,
      borderRadius: RadiusRoleValue.pillAvatar,
      backgroundColor: colors.surfaceAlt,
    },
    skeletonRowText: {
      flex: 1,
      gap: Space.xxs },
    skeletonFooter: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      paddingHorizontal: Space.md,
      paddingTop: Space.smPlus,
      paddingBottom: Math.max(insets.bottom, Space.md),
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      backgroundColor: colors.background,
      gap: Space.sm,
    },
    skeletonPayBtn: {
      height: CHECKOUT_ACTION_MIN_HEIGHT,
      borderRadius: RadiusRoleValue.pillAvatar,
      backgroundColor: colors.surfaceAlt,
    },
    skeletonSummary: {
      // Mirrors the footer's compactSummary block — one wrapper so the
      // footer gap treats the whole cost list as a single child, exactly
      // like the live Pressable summary.
    },
    // The footer now reserves a flat trust row above the cost list. Matching
    // that box keeps the loading→populated transition free of vertical jump.
    skeletonTrust: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.smPlus,
      paddingBottom: Space.xs,
    },
    skeletonTrustItem: {
      height: TypographyV2.meta.lineHeight,
      borderRadius: RadiusRoleValue.compactControl,
      backgroundColor: colors.surfaceAlt,
    },
    skeletonSummaryRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.xs,
    },
    skeletonDivider: {
      height: StyleSheet.hairlineWidth,
      marginVertical: Space.xs,
      backgroundColor: colors.border,
    },
    skeletonTotalRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: Space.xs,
    },
  }), [colors, insets.top, insets.bottom]);

  return (
    <View style={skeletonStyles.container}>
      <View style={skeletonStyles.header}>
        <View style={{ width: Control.hit, height: Control.hit, alignItems: 'center', justifyContent: 'center' }}>
          <AppIcon concept="close" size="standard" color="textPrimary" decorative />
        </View>
        <Text style={skeletonStyles.headerTitle}>{t('checkout.title')}</Text>
        <View style={skeletonStyles.headerSpacer} />
      </View>
      <View style={skeletonStyles.scrollContent}>
        {/* Item summary skeleton */}
        <View style={skeletonStyles.itemSummaryBlock}>
          <View style={skeletonStyles.skeletonImage} />
          <View style={skeletonStyles.skeletonTextCol}>
            <View style={[skeletonStyles.skeletonLine, skeletonStyles.skeletonLineMedium]} />
            <View style={[skeletonStyles.skeletonLine, skeletonStyles.skeletonLineMeta, skeletonStyles.skeletonLineShort]} />
          </View>
        </View>
        {/* Delivery address row skeleton */}
        <View style={skeletonStyles.skeletonRow}>
          <View style={skeletonStyles.skeletonIcon} />
          <View style={skeletonStyles.skeletonRowText}>
            <View style={[skeletonStyles.skeletonLine, skeletonStyles.skeletonLineShort]} />
            <View style={[skeletonStyles.skeletonLine, skeletonStyles.skeletonLineMeta, { width: '90%' }]} />
          </View>
        </View>
        {/* Delivery method row skeleton */}
        <View style={skeletonStyles.skeletonRow}>
          <View style={skeletonStyles.skeletonIcon} />
          <View style={skeletonStyles.skeletonRowText}>
            <View style={[skeletonStyles.skeletonLine, skeletonStyles.skeletonLineShort]} />
            <View style={[skeletonStyles.skeletonLine, skeletonStyles.skeletonLineMeta, { width: '70%' }]} />
          </View>
        </View>
        {/* Payment method row skeleton */}
        <View style={skeletonStyles.skeletonRow}>
          <View style={skeletonStyles.skeletonIcon} />
          <View style={skeletonStyles.skeletonRowText}>
            <View style={[skeletonStyles.skeletonLine, skeletonStyles.skeletonLineShort]} />
            <View style={[skeletonStyles.skeletonLine, skeletonStyles.skeletonLineMeta, { width: '80%' }]} />
          </View>
        </View>
      </View>
      {/* Footer skeleton — reserves the compact cost rows the populated
          footer draws (item, delivery, VAT, protection) plus the total, so
          the measured footer height does not jump on data arrival. */}
      <View style={skeletonStyles.skeletonFooter}>
        <View style={skeletonStyles.skeletonTrust}>
          <View style={[skeletonStyles.skeletonTrustItem, { width: SkeletonGeometry.width.brief }]} />
          <View style={[skeletonStyles.skeletonTrustItem, { width: SkeletonGeometry.width.short }]} />
        </View>
        <View style={skeletonStyles.skeletonSummary}>
          {[0, 1, 2, 3].map((row) => (
            <View key={row} style={skeletonStyles.skeletonSummaryRow}>
              <View style={[skeletonStyles.skeletonLine, { width: '38%' }]} />
              <View style={[skeletonStyles.skeletonLine, { width: '30%' }]} />
            </View>
          ))}
        </View>
        <View style={skeletonStyles.skeletonDivider} />
        <View style={skeletonStyles.skeletonTotalRow}>
          <View style={[skeletonStyles.skeletonLine, skeletonStyles.skeletonLineMeta, { width: SkeletonGeometry.width.micro }]} />
          <View style={[skeletonStyles.skeletonLine, skeletonStyles.skeletonLineMeta, { width: SkeletonGeometry.width.minimal }]} />
        </View>
        <View style={skeletonStyles.skeletonPayBtn} />
      </View>
    </View>
  );
}
