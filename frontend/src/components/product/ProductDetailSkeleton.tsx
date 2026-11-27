import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AvatarSize, AspectRatio, Control, DockConstants, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { SkeletonGeometry } from '../../theme/skeletonGeometry';

export function ProductDetailSkeleton() {
  const { colors } = useAppTheme();
  const { width, height } = useWindowDimensions();
  const heroHeight = Math.min(height * (width < 390 ? 0.54 : 0.58), width / AspectRatio.portrait);
  // Static placeholders by design (same choice as CoOwnSkeletons): the PDP
  // skeleton reserves exact geometry and lets the shared sweep grammar stay
  // opt-in per surface — see flagship/skeleton/shimmerSweep.tsx (P1-2).
  const block = { backgroundColor: colors.surfaceAlt };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.hero, { height: heroHeight }, block]} />

      <View style={styles.identity}>
        <View style={[styles.line, styles.brand, block]} />
        <View style={[styles.line, styles.title, block]} />
        <View style={[styles.line, styles.price, block]} />
        <View style={[styles.line, styles.meta, block]} />
      </View>

      {/* Elevated trust strip placeholder — matches the new trust chips
          that now sit immediately after the identity and before the
          seller row. Per AGENTS.md §14: skeletons should resemble the
          final layout; this avoids a loading → populated geometry shift. */}
      <View style={styles.trustStrip}>
        <View style={[styles.line, styles.trustChip, block]} />
        <View style={[styles.line, styles.trustChip, block]} />
        <View style={[styles.line, styles.trustChip, block]} />
      </View>

      <View style={[styles.hairline, { backgroundColor: colors.borderSubtle }]} />

      <View style={styles.seller}>
        <View style={[styles.avatar, block]} />
        <View style={styles.sellerCopy}>
          <View style={[styles.line, styles.sellerName, block]} />
          <View style={[styles.line, styles.sellerMeta, block]} />
        </View>
        <View style={[styles.line, styles.sellerAction, block]} />
      </View>

      <View style={[styles.hairline, { backgroundColor: colors.borderSubtle }]} />

      <View style={styles.section}>
        <View style={[styles.line, styles.sectionTitle, block]} />
        <View style={[styles.line, styles.bodyLine, block]} />
        <View style={[styles.line, styles.bodyLineShort, block]} />
      </View>

      {/* Sticky dock skeleton — matches the CommerceDetailStateDock
          geometry at the bottom of the screen. Per AGENTS.md §14:
          skeletons should resemble the final layout to avoid
          loading → populated geometry shift. */}
      <View style={[styles.dock, { backgroundColor: colors.background, borderTopColor: colors.borderSubtle }]}>
        <View style={[styles.line, styles.dockPrice, block]} />
        <View style={[styles.line, styles.dockBtn, block]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1 },
  hero: {
    width: '100%' },
  identity: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    paddingBottom: Space.lg,
    gap: Space.sm },
  line: {
    borderRadius: Radius.sm },
  brand: {
    // A single field value: the ramp, not 84px.
    width: SkeletonGeometry.width.minimal,
    height: TypographyV2.meta.lineHeight },
  title: {
    width: '84%',
    height: TypographyV2.screenTitle.lineHeight },
  price: {
    width: SkeletonGeometry.width.brief,
    height: TypographyV2.priceHero.lineHeight },
  meta: {
    width: '58%',
    height: TypographyV2.meta.lineHeight },
  hairline: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: Space.md },
  trustStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm,
    gap: Space.sm },
  trustChip: {
    width: SkeletonGeometry.width.brief,
    height: TypographyV2.meta.lineHeight,
    borderRadius: Radius.sm },
  seller: {
    // Reserved from the live CommerceDetailSellerRow: its row contract
    // (Control.row) and its avatar rung (AvatarSize.md) — the skeleton drew
    // a 44px avatar and a 76pt block, neither published nor what the row
    // actually reserves, so the identity section shrank when data landed
    // (VNT-039 pairing pass, wave-34 item 11).
    minHeight: Control.row,
    paddingHorizontal: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  avatar: {
    width: AvatarSize.md,
    height: AvatarSize.md,
    borderRadius: Radius.full },
  sellerCopy: {
    flex: 1,
    gap: Space.xs },
  sellerName: {
    width: '52%',
    height: TypographyV2.body.lineHeight },
  sellerMeta: {
    width: '68%',
    height: TypographyV2.meta.lineHeight },
  sellerAction: {
    // The seller row's action is a control target; the placeholder reserves the same rung.
    width: Control.hit,
    height: TypographyV2.meta.lineHeight },
  section: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg,
    gap: Space.sm },
  sectionTitle: {
    width: SkeletonGeometry.width.short,
    height: TypographyV2.sectionTitle.lineHeight },
  bodyLine: {
    width: '100%',
    height: TypographyV2.body.lineHeight },
  bodyLineShort: {
    width: '78%',
    height: TypographyV2.body.lineHeight },
  dock: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth },
  dockPrice: {
    width: SkeletonGeometry.width.minimal,
    height: TypographyV2.priceList.lineHeight },
  dockBtn: {
    width: SkeletonGeometry.width.short,
    // The dock's primary action is the dock CTA rung (52pt), not a 36pt chrome band: a dock button
    // placeholder that reserves 36pt is a jump the moment the CTA lands.
    height: DockConstants.primaryButtonHeight,
    borderRadius: Radius.sm } });
