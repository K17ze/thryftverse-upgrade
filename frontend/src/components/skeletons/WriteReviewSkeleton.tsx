import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SkeletonLoader } from '../SkeletonLoader';
import { useAppTheme } from '../../theme/ThemeContext';
import { FieldGeometry, Space, Radius, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

// Mirrors WriteReviewScreen layout: order context card (thumbnail + title + meta),
// star rating row, text input area, photo upload section, submit button.
export function WriteReviewSkeleton() {
  const { colors } = useAppTheme();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Order context card */}
      <View style={[styles.orderCard, { backgroundColor: colors.surface }]}>
        <SkeletonLoader width={56} height={56} borderRadius={Radius.md} />
        <View style={styles.orderInfo}>
          <SkeletonLoader width="80%" height={16} borderRadius={Radius.sm} />
          <SkeletonLoader width={100} height={12} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
        </View>
      </View>

      {/* Rating prompt */}
      <View style={styles.section}>
        <SkeletonLoader width="70%" height={TypographyV2.itemTitle.size} borderRadius={Radius.sm} />
        <View style={styles.starsRow}>
          {Array.from({ length: 5 }).map((_, i) => (
            <SkeletonLoader key={i} width={Control.hit} height={Control.hit} borderRadius={Radius.full} />
          ))}
        </View>
      </View>

      {/* Detailed review input */}
      <View style={styles.section}>
        <SkeletonLoader width={180} height={TypographyV2.meta.size} borderRadius={Radius.sm} />
        <View style={[styles.inputCard, { backgroundColor: colors.surface }]}>
          <SkeletonLoader width="95%" height={13} borderRadius={Radius.sm} />
          <SkeletonLoader width="88%" height={13} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
          <SkeletonLoader width="60%" height={13} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
        </View>
      </View>

      {/* Photo section */}
      <View style={styles.section}>
        <SkeletonLoader width={140} height={TypographyV2.meta.size} borderRadius={Radius.sm} />
        <View style={[styles.photoAddBtn, { backgroundColor: colors.surface }]}>
          <SkeletonLoader width={Control.icon} height={Control.icon} borderRadius={Radius.full} />
          <SkeletonLoader width={100} height={13} borderRadius={Radius.sm} />
        </View>
      </View>

      {/* Submit button */}
      <View style={styles.submitRow}>
        <SkeletonLoader width="100%" height={52} borderRadius={Radius.full} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    gap: Space.lg,
  },
  orderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    borderRadius: Radius.xl,
    padding: Space.md,
  },
  orderInfo: {
    flex: 1,
    gap: Space.xs,
  },
  section: {
    gap: Space.sm,
  },
  starsRow: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.xs,
  },
  inputCard: {
    borderRadius: Radius.lg,
    padding: Space.md,
    // The same expression as the field this skeleton stands in for (WriteReviewScreen.textInput): four lines of
    // body at the same padding. A skeleton that reserves a different height moves the screen when the real field
    // arrives.
    minHeight: FieldGeometry.multiline(4, TypographyV2.body, Space.md),
    gap: Space.xxs,
  },
  photoAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    borderRadius: Radius.lg,
    paddingVertical: Space.md,
    marginTop: Space.xs,
  },
  submitRow: {
    marginTop: Space.sm,
  },
});
