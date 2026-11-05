import React from 'react';
import { View, Text, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, Control, PressScale } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export type CommerceStateType = 'loading' | 'error' | 'unavailable';

export interface CommerceStateCanvasProps {
  state: CommerceStateType;
  title?: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  /**
   * Optional family hint to tune the loading skeleton's hero height and
   * composition. Defaults to "direct" which mirrors the direct-listing
   * detail layout.
   */
  family?: 'direct' | 'auction' | 'coown';
  /**
   * Exact hero height fraction used by the populated media stage, for
   * loading→populated geometry parity. When omitted, the skeleton uses
   * the family defaults that mirror the shipped detail screens.
   */
  heroFraction?: number;
}

/**
 * Theme-aware state canvas for the commerce detail screens.
 *
 * Loading state renders a layout-matching skeleton (no generic centred
 * spinner) per AGENTS.md §14: "Skeletons should resemble the final
 * layout. Do not use a generic centred spinner for every state."
 *
 * Error / unavailable states render a quiet but visually distinct
 * composition with a prominent retry action.
 */
export function CommerceStateCanvas({
  state,
  title,
  message,
  onRetry,
  retryLabel = 'Try again',
  secondaryActionLabel,
  onSecondaryAction,
  family = 'direct',
  heroFraction }: CommerceStateCanvasProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();

  if (state === 'loading') {
    return <CommerceDetailSkeleton family={family} heroFraction={heroFraction} />;
  }

  const defaultTitle =
    state === 'error' ? 'Something went wrong'
    : 'Unavailable';

  const defaultMessage =
    state === 'error' ? 'Pull down to refresh or try again.'
    : 'This item is no longer available.';

  const iconName =
    state === 'error' ? 'cloud-offline-outline' : 'bag-handle-outline';

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: insets.top + 60,
          backgroundColor: colors.background },
      ]}
    >
      <AppIcon
        name={iconName}
        size="hero"
        color="textMuted"
        style={styles.icon}
        decorative
      />

      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {title ?? defaultTitle}
      </Text>

      <Text style={[styles.message, { color: colors.textSecondary }]}>
        {message ?? defaultMessage}
      </Text>

      {onRetry && (
        <Pressable
          style={({ pressed }) => [
            styles.retryBtn,
            { backgroundColor: colors.surface, borderColor: colors.border },
            pressed && { opacity: 0.85, transform: [{ scale: PressScale.gentle }] },
          ]}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={retryLabel}
        >
          <Text style={[styles.retryText, { color: colors.textPrimary }]}>
            {retryLabel}
          </Text>
        </Pressable>
      )}
      {secondaryActionLabel && onSecondaryAction ? (
        <Pressable
          style={({ pressed }) => [
            styles.secondaryBtn,
            pressed && { opacity: 0.85, transform: [{ scale: PressScale.gentle }] },
          ]}
          onPress={onSecondaryAction}
          accessibilityRole="button"
          accessibilityLabel={secondaryActionLabel}
        >
          <Text style={[styles.secondaryText, { color: colors.textSecondary }]}>
            {secondaryActionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Layout-matching skeleton for the commerce detail screens.
 *
 * Mirrors the final composition: hero media → identity → transaction
 * surface → section → section. The hero height tracks the same
 * heightFraction used by the real screens so the loading → populated
 * transition is geometry-stable.
 */
function CommerceDetailSkeleton({
  family,
  heroFraction }: {
  family: 'direct' | 'auction' | 'coown';
  heroFraction?: number;
}) {
  const { colors } = useAppTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isCompact = width < 390;
  // Defaults mirror the heightFraction values the shipped detail screens
  // pass to CommerceMediaStage so the skeleton matches the final hero.
  const defaultFraction = family === 'coown'
    ? (width < 340 ? 0.5 : isCompact ? 0.54 : 0.58)
    : (isCompact ? 0.54 : 0.58);
  const heroHeight = Math.min(height * (heroFraction ?? defaultFraction), width * 1.35);

  return (
    <View style={[styles.skeletonContainer, { backgroundColor: colors.background }]}>
      {/* Hero media placeholder */}
      <View style={[styles.skeletonHero, { height: heroHeight, backgroundColor: colors.surfaceAlt }]} />

      {/* Identity seam */}
      <View style={styles.skeletonIdentity}>
        <View style={[styles.skeletonLine, { width: 90, height: TypographyV2.meta.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        <View style={{ height: Space.xs }} />
        <View style={[styles.skeletonLine, { width: '80%', height: TypographyV2.screenTitle.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        <View style={{ height: Space.xs }} />
        <View style={[styles.skeletonLine, { width: '45%', height: TypographyV2.priceList.lineHeight, backgroundColor: colors.surfaceAlt }]} />
      </View>

      {/* Transaction surface */}
      <View style={[styles.skeletonSurface, { backgroundColor: colors.surface }]}>
        <View style={[styles.skeletonLine, { width: '30%', height: TypographyV2.meta.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        <View style={{ height: Space.xs }} />
        <View style={[styles.skeletonLine, { width: '55%', height: TypographyV2.priceHero.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        <View style={{ height: Space.sm }} />
        <View style={styles.skeletonRow}>
          <View style={[styles.skeletonLine, { flex: 1, height: TypographyV2.body.lineHeight, backgroundColor: colors.surfaceAlt }]} />
          <View style={[styles.skeletonLine, { width: 80, height: TypographyV2.body.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        </View>
      </View>

      {/* Trust-facts silhouette — icon + line rows mirror the
          populated dossier's icon-led facts (rating / delivery /
          returns / protection), one 16pt glyph + one line each. */}
      <View style={styles.skeletonTrustRows}>
        {[0, 1].map((i) => (
          <View key={i} style={styles.skeletonTrustRow}>
            <View style={[styles.skeletonTrustIcon, { backgroundColor: colors.surfaceAlt }]} />
            <View style={[styles.skeletonLine, { width: i === 0 ? '52%' : '38%', height: TypographyV2.body.lineHeight, backgroundColor: colors.surfaceAlt }]} />
          </View>
        ))}
      </View>

      {/* Seller strip silhouette — circle + two lines mirrors the
          one-row avatar/identity/follow strip of the populated page. */}
      <View style={styles.skeletonSellerRow}>
        <View style={[styles.skeletonAvatar, { backgroundColor: colors.surfaceAlt }]} />
        <View style={styles.skeletonSellerLines}>
          <View style={[styles.skeletonLine, { width: '38%', height: TypographyV2.bodyStrong.lineHeight, backgroundColor: colors.surfaceAlt }]} />
          <View style={{ height: Space.xs }} />
          <View style={[styles.skeletonLine, { width: '26%', height: TypographyV2.meta.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        </View>
        <View style={[styles.skeletonLine, styles.skeletonFollowPill, { backgroundColor: colors.surfaceAlt }]} />
      </View>

      {/* Section placeholder */}
      <View style={styles.skeletonSection}>
        <View style={[styles.skeletonLine, { width: '40%', height: TypographyV2.body.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        <View style={{ height: Space.sm }} />
        <View style={[styles.skeletonLine, { width: '100%', height: TypographyV2.body.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        <View style={{ height: Space.xs }} />
        <View style={[styles.skeletonLine, { width: '85%', height: TypographyV2.body.lineHeight, backgroundColor: colors.surfaceAlt }]} />
      </View>

      {/* Section placeholder */}
      <View style={styles.skeletonSection}>
        <View style={[styles.skeletonLine, { width: '35%', height: TypographyV2.body.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        <View style={{ height: Space.sm }} />
        <View style={styles.skeletonRow}>
          <View style={[styles.skeletonLine, { flex: 1, height: TypographyV2.body.lineHeight, backgroundColor: colors.surfaceAlt }]} />
          <View style={[styles.skeletonLine, { width: 60, height: TypographyV2.body.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        </View>
        <View style={{ height: Space.xs }} />
        <View style={styles.skeletonRow}>
          <View style={[styles.skeletonLine, { flex: 1, height: TypographyV2.body.lineHeight, backgroundColor: colors.surfaceAlt }]} />
          <View style={[styles.skeletonLine, { width: 60, height: TypographyV2.body.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        </View>
      </View>

      {/* Dock silhouette — the populated screen always carries the
          sticky action dock; the skeleton draws its outline (hairline
          top, value line + CTA block) so the loading → populated swap
          does not pop a new chrome band into existence. */}
      <View
        style={[
          styles.skeletonDock,
          {
            borderTopColor: colors.borderSubtle,
            backgroundColor: colors.background,
            paddingBottom: Math.max(insets.bottom + Space.xs, Space.sm) + Space.sm,
          },
        ]}
        pointerEvents="none"
      >
        <View style={[styles.skeletonLine, { width: 72, height: TypographyV2.priceList.lineHeight, backgroundColor: colors.surfaceAlt }]} />
        <View style={[styles.skeletonCta, { backgroundColor: colors.surfaceAlt }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xl },
  icon: {
    marginBottom: Space.md },
  title: {
    fontSize: TypographyV2.itemTitle.size,
    fontFamily: TypographyV2.itemTitle.fontFamily,
    textAlign: 'center',
    marginBottom: Space.xs },
  message: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center',
    lineHeight: TypographyV2.body.lineHeight },
  retryBtn: {
    marginTop: Space.lg,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    minHeight: Control.row,
    alignItems: 'center',
    justifyContent: 'center' },
  retryText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  secondaryBtn: {
    minHeight: Control.row,
    marginTop: Space.sm,
    paddingHorizontal: Space.md,
    alignItems: 'center',
    justifyContent: 'center' },
  secondaryText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  // ── Skeleton ──
  skeletonContainer: {
    flex: 1 },
  skeletonHero: {
    width: '100%',
    // Mirrors the heroMedia radius CommerceMediaStage now carries so the
    // loading→populated swap keeps the same media shape.
    borderRadius: Radius.md },
  skeletonIdentity: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md },
  // Flat on the canvas — mirrors the transparent transaction surface so
  // the loading→populated transition introduces no new surface.
  skeletonSurface: {
    marginHorizontal: Space.md,
    marginTop: Space.sm,
    padding: Space.md + 2,
    gap: Space.xs },
  skeletonSection: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg },
  skeletonRow: {
    flexDirection: 'row',
    gap: Space.sm,
    alignItems: 'center' },
  skeletonLine: {
    borderRadius: Radius.sm },
  // ── Trust-facts silhouette ──
  // Icon + line rows match the dossier's trustFactRow rhythm (icon-led
  // fact, 48pt row box) so the loading→populated swap keeps geometry.
  skeletonTrustRows: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm },
  skeletonTrustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus },
  skeletonTrustIcon: {
    width: 16,
    height: 16,
    borderRadius: Radius.sm },
  // ── Seller strip silhouette ──
  // Circle + two text lines + a small pill block mirrors the one-row
  // seller strip (avatar / name+rating / follow) of the populated page.
  skeletonSellerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingTop: Space.lg },
  skeletonAvatar: {
    width: 48,
    height: 48,
    borderRadius: Radius.full },
  skeletonSellerLines: {
    flex: 1 },
  skeletonFollowPill: {
    width: 64,
    height: 30 },
  // ── Dock silhouette ──
  // Absolute bottom bar echoing the sticky action dock — hairline top
  // border, value line left, CTA block right. Drawn on the canvas so no
  // extra surface appears when the real dock fades in.
  skeletonDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.md,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm + Space.xs,
    borderTopWidth: StyleSheet.hairlineWidth },
  skeletonCta: {
    width: 112,
    height: 40,
    borderRadius: Radius.md } });
