import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Modal,
  ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { FlashList } from '@shopify/flash-list';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { ButtonGeometry, Control, FontFamily, HitSlop, Space } from '../../theme/designTokens';
import { Motion } from '../../theme/motionTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { Listing } from '../../domain';
import { IconSize } from '../../theme/iconTokens';

// Scroll-bottom clearance under the tab rail — a rung-composed 100pt so the
// last row clears the dock. Shared literal across the storefront tab bodies.
const SCROLL_BOTTOM_CLEARANCE = Space.xxl * 2 + Space.xs;

export interface ClosetGridProps {
  listings: Listing[];
  reorderMode: boolean;
  isSaving: boolean;
  reducedMotion: boolean;
  onToggleReorder: () => void;
  onStartSelling: () => void;
  onImport: () => void;
  renderItem: (info: { item: Listing; index: number }) => React.ReactElement;
}

/**
 * Listings tab body — the seller's full closet, no preview cap and no
 * "View all" overflow: the profile IS the inventory surface.
 * FRESH-07: reorder mode does NOT mount the grid inline — it opens a
 * dedicated modal surface whose FlashList actually scrolls, so a
 * 1000-item reorder never mounts 1000 media views.
 */
export function ClosetGrid({
  listings,
  reorderMode,
  isSaving,
  reducedMotion,
  onToggleReorder,
  onStartSelling,
  onImport,
  renderItem }: ClosetGridProps) {
  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('myProfile');
  const insets = useSafeAreaInsets();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <Reanimated.View
      key="listings"
      entering={reducedMotion ? undefined : FadeIn.duration(Motion.transitions.tabSwitch.duration)}
      style={{ backgroundColor: colors.background, paddingBottom: SCROLL_BOTTOM_CLEARANCE, paddingTop: Space.md }}
    >
      {/* ── Reorder surface — dedicated virtualized modal (FRESH-07) ──
          The profile grid lives inside the screen's ScrollView with
          scrollEnabled={false}, so every cell mounts eagerly. Reorder
          therefore runs in a modal whose FlashList actually scrolls and
          recycles — a 1000-item closet no longer mounts 1000 media views.
          The modal's Done runs the same save path as the rail action
          (onToggleReorder → handleSaveReorder). */}
      <Modal
        visible={reorderMode}
        animationType={reducedMotion ? 'none' : 'slide'}
        onRequestClose={onToggleReorder}
      >
        <View style={[styles.reorderSurface, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <View style={styles.reorderHeader}>
            <Text style={styles.reorderTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {tt('listings.reorderTitle')}
            </Text>
            <Pressable
              onPress={onToggleReorder}
              disabled={isSaving}
              accessibilityRole="button"
              accessibilityLabel={tt('listings.done')}
              hitSlop={HitSlop.around(IconSize.compact)}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color={colors.brand} />
              ) : (
                <Text style={styles.gridHeaderAction} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {tt('listings.done')}
                </Text>
              )}
            </Pressable>
          </View>
          <FlashList
            data={listings}
            numColumns={3}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
          />
        </View>
      </Modal>

      {listings.length === 0 ? (
        <View style={styles.listingsEmpty}>
          <AppIcon name="bag-add" size="xl" color="textSecondary" decorative />
          <Text style={styles.listingsEmptyTitle}>{tt('listings.emptyTitle')}</Text>
          {tt('listings.emptyBody') ? (
            <Text style={styles.listingsEmptyBody} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {tt('listings.emptyBody')}
            </Text>
          ) : null}
          <AnimatedPressable
            style={styles.listingsEmptyCta}
            onPress={onStartSelling}
            accessibilityRole="button"
            accessibilityLabel={tt('listings.startSelling')}
          >
            <Text style={styles.listingsEmptyCtaText}>{tt('listings.startSelling')}</Text>
          </AnimatedPressable>
          <AnimatedPressable
            style={styles.listingsEmptyImportLink}
            onPress={onImport}
            accessibilityRole="button"
            accessibilityLabel={tt('listings.bringOverListings')}
            accessibilityHint={tt('accessibility.importListingsHint')}
            hitSlop={HitSlop.around(IconSize.compact)}
          >
            <Text style={styles.listingsEmptyImportText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {tt('listings.bringOverListings')}
            </Text>
          </AnimatedPressable>
        </View>
      ) : (
        <>
          <View style={styles.gridHeader}>
            <Text style={styles.gridHeaderCount}>{tt('listings.listingsCount', { count: listings.length })}</Text>
            {/* G4: Reorder-mode toggle — "Edit" enters, "Done" saves & exits */}
            <Pressable
              onPress={onToggleReorder}
              disabled={isSaving}
              accessibilityRole="button"
              accessibilityLabel={reorderMode ? tt('listings.done') : tt('listings.editOrder')}
              hitSlop={HitSlop.around(IconSize.compact)}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color={colors.brand} />
              ) : (
                <Text style={styles.gridHeaderAction} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {reorderMode ? tt('listings.done') : tt('listings.editOrder')}
                </Text>
              )}
            </Pressable>
          </View>
          <FlashList
            data={listings}
            numColumns={3}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            scrollEnabled={false}
          />
        </>
      )}
    </Reanimated.View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    gridHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      marginBottom: Space.sm },
    gridHeaderCount: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'] as ['tabular-nums'] },
    gridHeaderAction: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      color: colors.brand },
    // ── Reorder surface (FRESH-07) — full-screen modal; its FlashList
    // scrolls so the full closet is virtualized, not eagerly mounted.
    reorderSurface: {
      flex: 1,
      backgroundColor: colors.background },
    reorderHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    reorderTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary },


    // Listings empty state — compact in-grid prompt, not full blank page
    listingsEmpty: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Space.xlXxl,
      paddingHorizontal: Space.md,
      gap: Space.sm },
    listingsEmptyTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textPrimary },
    listingsEmptyBody: {
      maxWidth: 280,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      textAlign: 'center',
      color: colors.textMuted },
    listingsEmptyCta: {
      marginTop: Space.xsSm,
      minHeight: Control.row,
      paddingHorizontal: ButtonGeometry.lg.paddingHorizontal,
      justifyContent: 'center',
      borderRadius: ButtonGeometry.lg.radius,
      backgroundColor: colors.brand },
    listingsEmptyCtaText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.semibold,
      color: colors.textInverse },
    listingsEmptyImportLink: {
      marginTop: Space.sm,
      minHeight: Control.row,
      justifyContent: 'center',
      paddingHorizontal: Space.sm },
    listingsEmptyImportText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.medium,
      lineHeight: TypographyV2.body.lineHeight,
      letterSpacing: TypographyV2.body.letterSpacing,
      color: colors.brand } });
}
