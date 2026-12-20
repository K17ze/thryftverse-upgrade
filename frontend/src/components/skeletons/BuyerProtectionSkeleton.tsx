import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SkeletonLoader } from '../SkeletonLoader';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

// Mirrors BuyerProtectionScreen's benefit-first layout: the coverage panel
// (icon + status title + coverage figure + window line + fee row), the
// server-stated policy line, and the claim CTA. Geometry follows the final
// composition so loading → final carries no layout shift.
export function BuyerProtectionSkeleton() {
  const { colors } = useAppTheme();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Coverage panel — the dominant object */}
      <View style={[styles.coveragePanel, { backgroundColor: colors.surfaceAlt }]}>
        <View style={styles.coverageHead}>
          <SkeletonLoader width={28} height={28} borderRadius={Radius.sm} />
          <View style={styles.coverageHeadText}>
            <SkeletonLoader width={150} height={TypographyV2.itemTitle.size} borderRadius={Radius.sm} />
            <SkeletonLoader width={110} height={TypographyV2.priceList.size} borderRadius={Radius.sm} style={{ marginTop: Space.xs }} />
            <SkeletonLoader width={190} height={13} borderRadius={Radius.sm} style={{ marginTop: Space.xxs }} />
          </View>
        </View>
        {/* Fee row */}
        <View style={styles.feeRow}>
          <SkeletonLoader width={130} height={13} borderRadius={Radius.sm} />
          <SkeletonLoader width={60} height={13} borderRadius={Radius.sm} />
        </View>
      </View>

      {/* Server-stated policy line */}
      <SkeletonLoader width="82%" height={13} borderRadius={Radius.sm} />

      {/* Claim CTA button */}
      <SkeletonLoader width="100%" height={52} borderRadius={Radius.full} style={{ marginTop: Space.xs }} />
    </View>
  );
}

const styles = StyleSheet.create({
  // The screen's panels carry marginHorizontal: Space.md; the skeleton
  // carries the same inset as container padding so the geometry matches.
  container: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    gap: Space.md,
  },
  coveragePanel: {
    padding: Space.md,
    borderRadius: Radius.xl,
    gap: Space.md,
  },
  coverageHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.smMd,
  },
  coverageHeadText: {
    flex: 1,
    gap: Space.xxs,
  },
  feeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});