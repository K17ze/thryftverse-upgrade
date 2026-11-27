import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Platform,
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
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { Listing } from '../../domain';
import { IconSize } from '../../theme/iconTokens';
import {
  GRID_COLS,
  SHOP_GRID_CELL_PAD,
  SHOP_GRID_ROW_GAP } from '../../hooks/myprofile/constants';

// AnimatedFlashList crashes on web with Reanimated 4.x (issue #9266): plain
// FlashList on web, the animated one on native so the cover parallax and any
// scroll-driven chrome read position off the UI thread.
const AnimatedFlashList: any = Platform.OS === 'web'
  ? FlashList
  : Reanimated.createAnimatedComponent(FlashList);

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
  /**
   * Screen chrome that must scroll with the closet (identity block, utility
   * rail, tab rail, curated shop rail). The closet IS the page scroll, so this
   * becomes the list's own header rather than a sibling of it.
   */
  listHeader?: React.ReactNode;
  /** Content that follows the closet inside the same scroll (growth panel). */
  listFooter?: React.ReactNode;
  /** Ref to the scroll-owning list — scroll-to-top, "For sale" jump. */
  listRef?: React.MutableRefObject<any>;
  /** Animated worklet on native, plain handler on web (issue #9266). */
  scrollHandler?: unknown;
  /** Reserve for the fixed cover overlay that sits above this list. */
  topInset?: number;
}

/**
 * Listings tab body — the seller's full closet, no preview cap and no
 * "View all" overflow: the profile IS the inventory surface.
 *
 * The grid owns the tab's scroll. It used to render a FlashList with
 * `scrollEnabled={false}` inside the screen's ScrollView, which cannot
 * recycle — a VirtualizedList that is not the scroller has no viewport to
 * bound its mounted cells, so a 1000-item closet mounted 1000 media views,
 * 1000 gradients and 1000 press targets before the first one left the screen
 * (AGENTS.md §16). The public profile already ships this surface the other
 * way (UserProfileList): the items are the scroll and everything above them is
 * a header item of the same list. The owner profile now does the same, and the
 * loading / empty states live in the list body so the chrome above them stays
 * reachable (AGENTS.md §14).
 *
 * Reorder mode is unchanged: it still runs in a dedicated modal whose FlashList
 * actually scrolls, and its Done runs the same save path (onToggleReorder →
 * handleSaveReorder).
 */
export function ClosetGrid({
  listings,
  reorderMode,
  isSaving,
  reducedMotion,
  onToggleReorder,
  onStartSelling,
  onImport,
  renderItem,
  listHeader,
  listFooter,
  listRef,
  scrollHandler,
  topInset = 0 }: ClosetGridProps) {
  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('myProfile');
  const insets = useSafeAreaInsets();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  // The cell carries the gutter, not the tile: FlashList sizes cells from the
  // list's own content box, so a margin on the tile would not move the column
  // boundary. Shared by the inline grid and the reorder surface, so both
  // render the same mosaic.
  const renderCell = React.useCallback(
    ({ item, index }: { item: Listing; index: number }) => (
      <View style={styles.cell}>{renderItem({ item, index })}</View>
    ),
    [renderItem, styles],
  );

  const controlsRow = listings.length > 0 ? (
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
  ) : null;

  const header = (
    <>
      {listHeader}
      {controlsRow}
    </>
  );

  const emptyBody = (
    <View style={styles.listingsEmpty}>
      <AppIcon name="bag-add" size="xl" color="textSecondary" decorative />
      <Text style={styles.listingsEmptyTitle}>{tt('listings.emptyTitle')}</Text>
      <Text style={styles.listingsEmptyBody} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {tt('listings.emptyBody')}
      </Text>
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
  );

  return (
    <>
      {/* ── Reorder surface — dedicated virtualized modal (FRESH-07) ──
          Unchanged: the modal's own FlashList is the scroller, so a
          1000-item reorder mounts only the visible window. */}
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
            numColumns={GRID_COLS}
            keyExtractor={(item) => item.id}
            renderItem={renderCell}
          />
        </View>
      </Modal>

      {/* The closet is the scroll. The identity block, tab rail and curated
          shop rail are its header; the empty state is its body; the growth
          panel follows it as its footer. */}
      <Reanimated.View
        key="listings"
        entering={reducedMotion ? undefined : FadeIn.duration(Motion.transitions.tabSwitch.duration)}
        style={{ flex: 1, backgroundColor: colors.background }}
      >
        <AnimatedFlashList
          ref={listRef}
          data={listings}
          numColumns={GRID_COLS}
          keyExtractor={(item: Listing) => item.id}
          renderItem={renderCell}
          ListHeaderComponent={header}
          ListEmptyComponent={emptyBody}
          ListFooterComponent={listFooter ?? null}
          contentContainerStyle={{
            paddingTop: topInset + Space.md,
            paddingBottom: SCROLL_BOTTOM_CLEARANCE,
          }}
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        />
      </Reanimated.View>
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    cell: {
      paddingHorizontal: SHOP_GRID_CELL_PAD,
      paddingBottom: SHOP_GRID_ROW_GAP },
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
