/**
 * StickerBrowserSheet — bottom sheet for sticker selection.
 *
 * Extracted from CreatorAssetPicker's monolithic StickerTray (spec
 * 07_MEDIA_TOOLCHAIN). Provides a categorized, searchable sticker picker
 * rendered inside the shared SheetContainer.
 *
 * Features:
 *   - Category tabs at top (horizontal scroll, all STICKER_CATEGORIES)
 *   - Search bar that filters stickers by name (across all categories)
 *   - 4-column grid of square cells
 *   - Emoji stickers rendered as 32pt text glyphs
 *   - Icon-based stickers rendered as 28pt Ionicons
 *   - Interactive stickers (poll/quiz/question/mention/location/hashtag/link)
 *     show a description below the icon
 *   - Tap to select → onStickerSelect + close
 *   - Selected category highlighted with brand color
 *   - 44pt touch targets
 *   - Light haptic on select
 *   - Reduced-motion aware
 *
 * Visual design:
 *   - SheetContainer provides the slide-up sheet + backdrop + grabber
 *   - Header: title + close button
 *   - Search field below header
 *   - Horizontal category tab strip
 *   - Grid fills remaining space (FlashList virtualized)
 */
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  type TextStyle,
  type ViewStyle } from 'react-native';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import {
  Space,
  Radius,
  FontFamily,
  Control } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { SheetContainer } from '../../shared/CreatorAnimations';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useSheetContentWidth } from '../../shared/sheetChrome';
import { pickerColumnsFor } from '../pickers/pickerShared';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import { IconSize } from '../../../theme/iconTokens';
import {
  STICKER_CATEGORIES,
  AUTO_STICKER_CATEGORY,
  categoryDisplayName,
  stickerDisplayDescription,
  stickerDisplayName,
  type StickerDef,
  type StickerCategory } from './StickerCategories';
import { AutoStickerRail, type AutoStickerInput } from './AutoStickerRail';
import { loadRecentStickerIds, recordStickerUse } from './recentStickers';

// ── Props ────────────────────────────────────────────────────────────

export interface StickerBrowserSheetProps {
  visible: boolean;
  onClose: () => void;
  onStickerSelect: (sticker: StickerDef) => void;
  /** Override the category list. Defaults to STICKER_CATEGORIES. */
  categories?: StickerCategory[];
  /** Input for auto-suggested stickers (media palette + document). */
  autoStickerInput?: AutoStickerInput;
}

// ── Geometry ─────────────────────────────────────────────────────────

const GRID_COLUMNS = 4;
const CELL_TOUCH = 72;
const STICKER_VISIBLE = 48;
// ── Sheet ────────────────────────────────────────────────────────────

export function StickerBrowserSheet({
  visible,
  onClose,
  onStickerSelect,
  categories = STICKER_CATEGORIES,
  autoStickerInput }: StickerBrowserSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const reduceMotion = useReducedMotion();
  const sheetContentWidth = useSheetContentWidth();
  /* The cell count is derived from the published gutter model via the picker
     family owner: these cells have a touch-target floor, so the sheet asks how
     many fit rather than being told a column count. */
  const columns = useMemo(
    () => pickerColumnsFor(sheetContentWidth, CELL_TOUCH, GRID_COLUMNS),
    [sheetContentWidth],
  );
  const styles = useMemo(
    () => createStyles(colors, sheetContentWidth, columns),
    [colors, sheetContentWidth, columns],
  );

  const [activeCategoryId, setActiveCategoryId] = useState<string>(
    categories[0]?.id ?? 'auto',
  );
  const [query, setQuery] = useState('');
  const searchRef = useRef<TextInput>(null);

  // ── Recently used (Pinterest parity) ────────────────────────────────
  // The sticker search's empty state offers the stickers this seller has
  // actually placed before, instead of a dead end. Loaded when the sheet
  // opens; a corrupt or absent store degrades to no rail (fail-closed).
  const [recentIds, setRecentIds] = useState<string[]>([]);
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    void loadRecentStickerIds().then((ids) => {
      if (alive) setRecentIds(ids);
    });
    return () => { alive = false; };
  }, [visible]);
  const recentStickers = useMemo<StickerDef[]>(() => {
    if (recentIds.length === 0) return [];
    const byId = new Map(categories.flatMap((c) => c.stickers).map((s) => [s.id, s]));
    return recentIds
      .map((id) => byId.get(id))
      .filter((s): s is StickerDef => s != null)
      .slice(0, 12);
  }, [categories, recentIds]);

  // ── Search results (cross-category) ────────────────────────────────
  const searchResults = useMemo<StickerDef[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return categories.flatMap((c) =>
      c.stickers.filter((s) => {
        const name = stickerDisplayName(t, s);
        const description = stickerDisplayDescription(t, s);
        return (
          name.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          (description?.toLowerCase().includes(q) ?? false) ||
          (s.description?.toLowerCase().includes(q) ?? false)
        );
      }),
    );
  }, [categories, query, t]);

  const isSearching = query.trim().length > 0;

  // ── Quick-create tiles (Snap sticker-drawer parity) ───────────────
  // The reference drawer opens with a dedicated row of interactive
  // sticker creators (poll, mention, question…) above the emoji grid.
  // The row is sourced from the capability-filtered 'interactive'
  // category, so it can never offer a sticker the backend/viewer cannot
  // honor. Hidden while searching and while the Interactive tab itself
  // is active — its grid already shows the same items.
  const quickCreateStickers = useMemo<StickerDef[]>(
    () => categories.find((c) => c.id === 'interactive')?.stickers ?? [],
    [categories],
  );
  const showQuickCreate =
    !isSearching && activeCategoryId !== 'interactive' && quickCreateStickers.length > 0;

  // ── Active category stickers ───────────────────────────────────────
  const activeCategory = useMemo<StickerCategory | undefined>(
    () => categories.find((c) => c.id === activeCategoryId),
    [categories, activeCategoryId],
  );

  const gridData = useMemo<StickerDef[]>(
    () => (isSearching ? searchResults : activeCategory?.stickers ?? []),
    [isSearching, searchResults, activeCategory],
  );

  // ── Handlers ───────────────────────────────────────────────────────
  const handleSelect = useCallback(
    (sticker: StickerDef) => {
      haptic.light();
      recordStickerUse(sticker.id);
      onStickerSelect(sticker);
      onClose();
    },
    [haptic, onStickerSelect, onClose],
  );

  const handleCategoryTap = useCallback(
    (id: string) => {
      haptic.selection();
      setActiveCategoryId(id);
      // Exit search mode when a category is explicitly tapped.
      if (query.trim().length > 0) {
        setQuery('');
        searchRef.current?.blur();
      }
    },
    [haptic, query],
  );

  const handleClose = useCallback(() => {
    setQuery('');
    onClose();
  }, [onClose]);

  // ── Grid item renderer ─────────────────────────────────────────────
  const renderItem = useCallback<ListRenderItem<StickerDef>>(
    ({ item }) => (
      <StickerCell
        sticker={item}
        onPress={handleSelect}
        styles={styles}
        reduceMotion={reduceMotion}
      />
    ),
    [handleSelect, styles, reduceMotion],
  );

  const keyExtractor = useCallback((item: StickerDef) => item.id, []);

  return (
    <>
    <SheetContainer visible={visible} onClose={handleClose} compact>
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <AnimatedPressable
            accessibilityLabel={t('stickers.browser.closeA11y')}
            accessibilityHint={t('stickers.browser.closeHint')}
            accessibilityRole="button"
            onPress={handleClose}
            style={styles.closeButton}
          >
            <AppIcon name="close" size={IconSize.lg} color="textSecondary" opticalCenter={true} accessible={false} />
          </AnimatedPressable>
          <Text style={styles.title} numberOfLines={1}>
            {t('stickers.browser.title')}
          </Text>
          <View style={styles.headerActions}>
            <AnimatedPressable
              accessibilityLabel={t('stickers.browser.done')}
              accessibilityHint={t('stickers.browser.closeHint')}
              accessibilityRole="button"
              onPress={handleClose}
              style={styles.doneBtn}
            >
              <Text style={[styles.doneBtnText, { color: colors.brand }]}>{t('stickers.browser.done')}</Text>
            </AnimatedPressable>
          </View>
        </View>

        {/* Search */}
        <View style={styles.searchRow}>
          <AppIcon
            concept="search"
            size={IconSize.sm}
            color="textMuted"
            opticalCenter={true}
            accessible={false}
          />
          <TextInput
            ref={searchRef}
            style={styles.searchInput}
            placeholder={t('stickers.browser.searchPlaceholder')}
            placeholderTextColor={colors.textMuted}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            underlineColorAndroid="transparent"
            accessibilityLabel={t('stickers.browser.searchA11y')}
            accessibilityHint={t('stickers.browser.searchHint')}
          />
          {query.trim().length > 0 ? (
            <AnimatedPressable
              accessibilityLabel={t('stickers.browser.clearA11y')}
              accessibilityHint={t('stickers.browser.clearHint')}
              accessibilityRole="button"
              onPress={() => setQuery('')}
              style={styles.clearButton}
            >
              <AppIcon
                name="closeCircle"
                size={IconSize.sm}
                color="textMuted"
                opticalCenter={true}
                accessible={false}
              />
            </AnimatedPressable>
          ) : null}
        </View>

        {/* Category tabs (hidden while searching) */}
        {isSearching ? null : (
          <ScrollView keyboardShouldPersistTaps="handled"
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabsContent}
            style={styles.tabs}
          >
            {categories.map((cat) => {
              const active = cat.id === activeCategoryId;
              const catName = categoryDisplayName(t, cat);
              return (
                <AnimatedPressable
                  key={cat.id}
                  accessibilityLabel={t('stickers.browser.categoryA11y', { name: catName })}
                  accessibilityHint={t('stickers.browser.categoryHint')}
                  accessibilityRole="button"
                  onPress={() => handleCategoryTap(cat.id)}
                  style={[
                    styles.categoryPill,
                    active ? styles.categoryPillActive : styles.categoryPillInactive,
                  ]}
                >
                  <Text
                    style={[
                      styles.categoryPillLabel,
                      active ? styles.categoryPillLabelActive : styles.categoryPillLabelInactive,
                    ]}
                    numberOfLines={1}
                  >
                    {catName}
                  </Text>
                </AnimatedPressable>
              );
            })}
          </ScrollView>
        )}

        {/* Quick-create tiles — interactive sticker creators lead the
            drawer, above the static sticker grid (Snap parity). */}
        {showQuickCreate ? (
          <ScrollView keyboardShouldPersistTaps="handled"
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickTilesContent}
            style={styles.quickTiles}
          >
            {quickCreateStickers.map((sticker) => {
              const sName = stickerDisplayName(t, sticker);
              const sDesc = stickerDisplayDescription(t, sticker);
              return (
              <AnimatedPressable
                key={sticker.id}
                accessibilityLabel={
                  sDesc
                    ? t('stickers.browser.quickA11yDesc', { name: sName, description: sDesc })
                    : t('stickers.browser.quickA11y', { name: sName })
                }
                accessibilityHint={t('stickers.browser.addHint')}
                accessibilityRole="button"
                onPress={() => handleSelect(sticker)}
                style={styles.quickTile}
              >
                <View style={styles.quickTileIcon}>
                  {sticker.glyphRef ? (
                    // The quick-tile rail draws a custom noun for the stickers that have
                    // one and an Ionicon for the stickers that do not, at the same size in
                    // the same row: the glyph branch carries the row's weight, not its own.
                    <CreatorGlyph
                      name={sticker.glyphRef}
                      size={IconSize.lg}
                      colorRole="brand"
                      strokeWidth={IONICONS_MATCH_STROKE}
                    />
                  ) : (
                    <AppIcon
                      name={sticker.iconRef ?? 'shapes-outline'}
                      size={IconSize.lg}
                      color="brand"
                      opticalCenter={true}
                      accessible={false}
                    />
                  )}
                </View>
                <Text style={styles.quickTileLabel} numberOfLines={1}>
                  {sName}
                </Text>
              </AnimatedPressable>
              );
            })}
          </ScrollView>
        ) : null}

        {/* Grid — or AutoStickerRail when the Auto category is active */}
        <View style={styles.gridWrap}>
          {!isSearching && activeCategoryId === AUTO_STICKER_CATEGORY.id ? (
            <View style={styles.autoRailWrap}>
              <AutoStickerRail
                input={autoStickerInput ?? { palette: [] }}
                onStickerSelect={handleSelect}
              />
            </View>
          ) : gridData.length === 0 ? (
            isSearching && recentStickers.length > 0 ? (
              <View style={styles.recentWrap}>
                <Text style={styles.recentlyUsedLabel}>
                  {t('stickers.browser.recentlyUsed')}
                </Text>
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.recentRailContent}
                >
                  {recentStickers.map((sticker) => (
                    <StickerCell
                      key={sticker.id}
                      sticker={sticker}
                      onPress={handleSelect}
                      styles={styles}
                      reduceMotion={reduceMotion}
                    />
                  ))}
                </ScrollView>
              </View>
            ) : (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>
                  {t('stickers.browser.empty')}
                </Text>
              </View>
            )
          ) : (
            <FlashList
              data={gridData}
              renderItem={renderItem}
              keyExtractor={keyExtractor}
              numColumns={columns}
              contentContainerStyle={styles.gridContent}
              showsVerticalScrollIndicator={false}
            />
          )}
        </View>
      </View>
    </SheetContainer>
    </>
  );
}

// ── StickerCell ──────────────────────────────────────────────────────

interface StickerCellProps {
  sticker: StickerDef;
  onPress: (sticker: StickerDef) => void;
  styles: ReturnType<typeof createStyles>;
  reduceMotion: boolean;
}

const StickerCell = React.memo(function StickerCell({
  sticker,
  onPress,
  styles }: StickerCellProps) {
  const { t } = useAppTranslation('creator');
  const isInteractive = sticker.interactive === true;
  const sName = stickerDisplayName(t, sticker);
  const sDesc = stickerDisplayDescription(t, sticker);
  const label = sDesc ?? sName;

  return (
    <AnimatedPressable
      accessibilityLabel={
        sDesc
          ? t('stickers.browser.cellA11yDesc', { name: sName, description: sDesc })
          : t('stickers.browser.cellA11y', { name: sName })
      }
      accessibilityHint={t('stickers.browser.addHint')}
      accessibilityRole="button"
      onPress={() => onPress(sticker)}
      style={styles.cell}
    >
      <View style={styles.cellInner}>
        {sticker.emoji ? (
          <Text style={styles.emoji}>{sticker.emoji}</Text>
        ) : sticker.glyphRef ? (
          // Same rule as the quick-tile rail above: this grid cell's sibling branch draws
          // an Ionicon at the same size, so the cell must not carry two stroke weights.
          <CreatorGlyph
            name={sticker.glyphRef}
            size={IconSize.hero}
            colorRole={isInteractive ? 'brand' : 'default'}
            strokeWidth={IONICONS_MATCH_STROKE}
          />
        ) : sticker.iconRef ? (
          <AppIcon
            name={sticker.iconRef}
            size={IconSize.hero}
            color={isInteractive ? 'brand' : 'textPrimary'}
            opticalCenter={true}
            accessible={false}
          />
        ) : null}
        {isInteractive ? (
          <Text style={styles.cellDescription} numberOfLines={1}>
            {label}
          </Text>
        ) : null}
      </View>
    </AnimatedPressable>
  );
});

// ── Styles ───────────────────────────────────────────────────────────

function createStyles(colors: ThemeColors, contentWidth: number, columns: number) {
  /** Square cell side: capped sheet width minus padding and inter-cell gaps. */
  const CELL_SIZE = Math.floor(
    (contentWidth - Space.xl - Space.xs * (columns - 1)) / columns,
  );
  return StyleSheet.create({
    container: {
      flex: 1,
      paddingHorizontal: Space.md },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.sm } as ViewStyle,
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs } as ViewStyle,
    title: {
      flex: 1,
      textAlign: 'center',
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary } as TextStyle,
    closeButton: {
      width: Control.hit,
      height: Control.hit,
      alignItems: 'center',
      justifyContent: 'center' } as ViewStyle,
    doneBtn: {
      height: Control.row,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Space.xs } as ViewStyle,
    doneBtnText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.bodyStrong.size } as TextStyle,
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.sm,
      paddingHorizontal: Space.sm,
      height: 36 } as ViewStyle,
    searchIcon: {
      marginRight: Space.xs } as TextStyle,
    searchInput: {
      flex: 1,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.inputText,
      padding: 0 } as TextStyle,
    clearButton: {
      width: Control.hit,
      height: Control.hit,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: -Space.xs } as ViewStyle,
    tabs: {
      flexGrow: 0,
      marginVertical: Space.sm } as ViewStyle,
    tabsContent: {
      paddingRight: Space.md,
      gap: Space.xs } as ViewStyle,
    categoryPill: {
      height: Control.chrome,
      paddingHorizontal: Space.md,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.full } as ViewStyle,
    categoryPillActive: {
      backgroundColor: colors.brand } as ViewStyle,
    categoryPillInactive: {
      backgroundColor: colors.surfaceAlt } as ViewStyle,
    categoryPillLabel: {
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.captionElevated.size,
      lineHeight: TypographyV2.captionElevated.lineHeight } as TextStyle,
    categoryPillLabelActive: {
      color: colors.textInverse } as TextStyle,
    categoryPillLabelInactive: {
      color: colors.textSecondary } as TextStyle,
    quickTiles: {
      flexGrow: 0,
      marginBottom: Space.sm } as ViewStyle,
    quickTilesContent: {
      paddingRight: Space.md,
      gap: Space.sm } as ViewStyle,
    quickTile: {
      width: 60,
      alignItems: 'center' } as ViewStyle,
    quickTileIcon: {
      width: 52,
      height: 52,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center' } as ViewStyle,
    quickTileLabel: {
      marginTop: Space.xxs,
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textSecondary,
      textAlign: 'center' } as TextStyle,
    gridWrap: {
      flex: 1 } as ViewStyle,
    autoRailWrap: {
      flex: 1,
      paddingVertical: Space.sm } as ViewStyle,
    gridContent: {
      paddingVertical: Space.sm,
      gap: Space.sm } as ViewStyle,
    rowSeparator: {
      height: Space.xs } as ViewStyle,
    cell: {
      width: CELL_SIZE,
      height: CELL_TOUCH,
      alignItems: 'center',
      justifyContent: 'center' } as ViewStyle,
    cellInner: {
      width: STICKER_VISIBLE,
      height: STICKER_VISIBLE,
      alignItems: 'center',
      justifyContent: 'center' } as ViewStyle,
    emoji: {
      // The sticker glyph box already rendered at the display role's exact
      // metrics (32/38) — registered now, zero visual change.
      ...TypographyV2.display,
      color: colors.textPrimary } as TextStyle,
    cellDescription: {
      marginTop: Space.xxs,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary,
      textAlign: 'center' } as TextStyle,
    emptyState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Space.xl } as ViewStyle,
    emptyText: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textMuted,
      textAlign: 'center' } as TextStyle,
    // Recently-used rail (search empty state): one eyebrow label + a horizontal
    // strip of the same cells the grid uses — no second cell grammar.
    recentWrap: {
      paddingTop: Space.sm,
      gap: Space.sm } as ViewStyle,
    recentlyUsedLabel: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.captionElevated.size,
      letterSpacing: TypographyV2.label.letterSpacing,
      textTransform: 'uppercase',
      color: colors.textSecondary } as TextStyle,
    recentRailContent: {
      gap: Space.xs,
      paddingRight: Space.md } as ViewStyle });
}


