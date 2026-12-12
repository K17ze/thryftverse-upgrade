import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TextInput } from 'react-native';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import Reanimated, { useSharedValue, useAnimatedStyle, withSpring } from 'react-native-reanimated';
import { FeedLayout, Space, Radius, Typography, Control, Stroke, HitSlop } from '../../theme/designTokens';
import { AppIcon } from '../../components/common/AppIcon';
import { TypographyV2 } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { useSheetContentWidth } from '../../theme/sheetChrome';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import {
  getTemplatesByCategory,
  TEMPLATE_CATEGORIES,
  type CreatorTemplate,
  type TemplateCategory } from '../core/templates';
import type { CreatorDocument } from '../core/projectStore/composition';
import { CreatorCanvas } from '../canvas/CreatorCanvas';
import { SheetContainer } from '../shared/CreatorAnimations';
import { useHaptic } from '../../hooks/useHaptic';
import { useStore } from '../../store/useStore';
import { ConfirmationSheet } from '../../components/ConfirmationSheet';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTranslation } from '../../i18n/useAppTranslation';



// ── Underline tab for category filtering ────────────────────────────
// Replaces pill-background chips with text-only tabs + 2pt spring-animated
// underline indicator (brand color, Stroke.emphasis).
interface CategoryTabProps {
  label: string;
  isActive: boolean;
  onPress: () => void;
  colors: ThemeColors;
}

function CategoryTab({ label, isActive, onPress, colors }: CategoryTabProps) {
  const reducedMotion = useReducedMotion();
  const { t } = useAppTranslation('creator');
  const underlineOpacity = useSharedValue(isActive ? 1 : 0);

  useEffect(() => {
    underlineOpacity.value = reducedMotion
      ? (isActive ? 1 : 0)
      : withSpring(isActive ? 1 : 0, Motion.spring.indicator);
  }, [isActive, underlineOpacity, reducedMotion]);

  const underlineStyle = useAnimatedStyle(() => ({
    opacity: underlineOpacity.value }));

  return (
    <AnimatedPressable
      onPress={onPress}
      style={{
        paddingHorizontal: Space.md,
        paddingVertical: Space.sm,
        alignItems: 'center',
        marginRight: Space.xs }}
      accessibilityLabel={t('templateBrowser.filterByA11y', { label })}
      accessibilityHint={t('templateBrowser.showsTemplatesHint', { label })}
      accessibilityRole="button"
      hitSlop={HitSlop.around(Control.chrome)}
    >
      <Text
        style={{
          fontFamily: Typography.family.semibold,
          fontSize: TypographyV2.body.size,
          color: isActive ? colors.textPrimary : colors.textSecondary }}
      >
        {label}
      </Text>
      <Reanimated.View
        style={[
          {
            height: Stroke.emphasis,
            backgroundColor: colors.brand,
            width: '100%',
            marginTop: Space.xxs },
          underlineStyle,
        ]}
      />
    </AnimatedPressable>
  );
}

export interface CreatorTemplateBrowserProps {
  visible: boolean;
  documentType: 'look' | 'poster';
  onClose: () => void;
  onApply: (template: CreatorTemplate) => void;
  hasExistingWork: boolean;
}

/**
 * Instagram-grade template browser:
 * - Search bar at top to filter by name/description
 * - Category filter chips (All, Featured, Interactive, Story, etc.)
 * - Featured templates get larger preview cards
 * - Real canvas previews, not flat placeholder cards
 * - Smooth haptic feedback on category change
 */
/** Template cards are shown two across so each preview is large enough to judge the
 *  composition it represents — the point of a template browser is seeing the layout,
 *  which a denser grid would defeat. Named because that is a deliberate choice about
 *  this surface, not an inherited default. */
const TEMPLATE_GRID_COLUMNS = 2;

export function CreatorTemplateBrowser({
  visible,
  documentType,
  onClose,
  onApply,
  hasExistingWork }: CreatorTemplateBrowserProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');
  // The featured cards are sheet content: they must be measured against the
  // sheet's capped frame, not the raw window, or a wide window lays out cards
  // wider than the 640pt sheet they are inside.
  const screenWidth = useSheetContentWidth();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const [activeCategory, setActiveCategory] = useState<TemplateCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<TextInput>(null);
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
    onConfirm: () => void;
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });

  const templates = useMemo(
    () => getTemplatesByCategory(documentType, activeCategory),
    [documentType, activeCategory],
  );

  // Template name/description are data-file English; the display strings
  // resolve through creator.templates.<id>.* keys with the authored copy as
  // the fallback so persisted/unknown ids never render a raw key.
  const templateName = useCallback(
    (tpl: CreatorTemplate) => t(`templates.${tpl.id}.name`, { defaultValue: tpl.name }),
    [t],
  );
  const templateDesc = useCallback(
    (tpl: CreatorTemplate) => t(`templates.${tpl.id}.description`, { defaultValue: tpl.description }),
    [t],
  );

  // Preview documents are built once per template list. `build()` mints
  // fresh page/layer ids on every call, so invoking it inside renderItem
  // handed CreatorCanvas a new document identity on every render — the
  // memo keeps preview props stable while searching or re-sorting.
  const previewDocs = useMemo(() => {
    const map = new Map<string, CreatorDocument>();
    for (const t of templates) map.set(t.id, t.build());
    return map;
  }, [templates]);

  const filteredTemplates = useMemo(() => {
    if (!searchQuery.trim()) return templates;
    const q = searchQuery.trim().toLowerCase();
    return templates.filter(
      (tpl) =>
        templateName(tpl).toLowerCase().includes(q) ||
        templateDesc(tpl).toLowerCase().includes(q),
    );
  }, [templates, searchQuery, templateName, templateDesc]);

  // ── Style-preference-aware sorting ────────────────────────────────
  // Templates whose styleTags overlap with the user's style
  // preferences (stored in personalisationPreferences.categoriesAndSizesPref
  // as a comma-separated string) are sorted to the top so the creator
  // surface reflects the user's taste. Templates without styleTags or
  // with no overlap retain their original order.
  const stylePrefs = useStore(
    (s) => s.personalisationPreferences.categoriesAndSizesPref,
  );
  const preferredStyles = useMemo(
    () =>
      stylePrefs && stylePrefs !== 'Balanced'
        ? stylePrefs.split(',').map((s) => s.trim()).filter(Boolean)
        : [],
    [stylePrefs],
  );

  const sortedTemplates = useMemo(() => {
    if (preferredStyles.length === 0) return filteredTemplates;
    return [...filteredTemplates].sort((a, b) => {
      const aMatch = (a.styleTags ?? []).some((tag) =>
        preferredStyles.includes(tag),
      );
      const bMatch = (b.styleTags ?? []).some((tag) =>
        preferredStyles.includes(tag),
      );
      if (aMatch === bMatch) return 0;
      return aMatch ? -1 : 1;
    });
  }, [filteredTemplates, preferredStyles]);

  // The featured rail is a merchandising element of the "All" browse. In a
  // specific category the grid carries every match — including featured
  // ones — so picking "Featured" no longer duplicates the rail above an
  // empty grid.
  const showFeaturedRail = activeCategory === 'all';
  const featuredTemplates = useMemo(
    () => (showFeaturedRail ? sortedTemplates.filter((t) => t.category === 'featured') : []),
    [sortedTemplates, showFeaturedRail],
  );

  const standardTemplates = useMemo(
    () => (showFeaturedRail ? sortedTemplates.filter((t) => t.category !== 'featured') : sortedTemplates),
    [sortedTemplates, showFeaturedRail],
  );

  // The 2-column grid sits inside listContent's Space.md gutters with a
  /* Preview width derived from the published card geometry for this sheet: two cards
     across, published edge margins and gutter, minus each card's own Space.xs padding.
     The previous expression hand-combined three spacing values (`Space.md * 2`, `Space.md`
     and `Space.xs * 4`) so the numbers could not be checked against anything; the intent
     they encoded is preserved here in terms the grid owner actually publishes. Deriving
     from the measured sheet width rather than a fixed 140pt keeps the canvas filling its
     cell on every device. */
  const cardWidth = FeedLayout.tileWidth(screenWidth, TEMPLATE_GRID_COLUMNS);
  const gridPreviewWidth = Math.max(96, cardWidth - Space.xs * 2);

  const handleApply = useCallback(
    (template: CreatorTemplate) => {
      haptic.medium();
      if (hasExistingWork) {
        setConfirmSheet({
          visible: true,
          title: t('templateBrowser.replaceTitle'),
          message: t('templateBrowser.replaceMessage', { name: templateName(template) }),
          confirmLabel: t('templateBrowser.replaceConfirm'),
          variant: 'danger',
          onConfirm: () => {
            haptic.warning();
            onApply(template);
            onClose();
          } });
      } else {
        onApply(template);
        onClose();
      }
    },
    [hasExistingWork, onApply, onClose, haptic, t, templateName],
  );

  const handleCategoryChange = useCallback((cat: TemplateCategory | 'all') => {
    haptic.selection();
    setActiveCategory(cat);
  }, [haptic]);

  const handleClearSearch = useCallback(() => {
    haptic.selection();
    setSearchQuery('');
    searchInputRef.current?.focus();
  }, [haptic]);

  const renderFeaturedItem = useCallback(
    ({ item }: { item: CreatorTemplate }) => {
      const previewDoc = previewDocs.get(item.id);
      if (!previewDoc) return null;
      const previewWidth = cardWidth * 0.84;
      const previewHeight = Math.floor(previewWidth / previewDoc.canvas.aspectRatio);

      return (
        <AnimatedPressable
          onPress={() => handleApply(item)}
          style={styles.featuredCard}
          accessibilityLabel={t('templateBrowser.applyFeaturedA11y', { name: templateName(item) })}
          accessibilityHint={t('templateBrowser.applyHint', { name: templateName(item) })}
          accessibilityRole="button"
          hitSlop={HitSlop.around(Control.chrome)}
        >
          <View style={styles.featuredPreviewWrap}>
            <CreatorCanvas
              document={previewDoc}
              page={previewDoc.pages[0]}
              canvasWidth={previewWidth}
              canvasHeight={previewHeight}
              mode="preview"
            />
            <View style={styles.featuredBadge}>
              <AppIcon concept="star" variant="filled" size="micro" color="mediaOverlayText" decorative />
              <Text style={styles.featuredBadgeText}>{t('templateBrowser.featured')}</Text>
            </View>
          </View>
          <View style={styles.featuredInfo}>
            <Text style={styles.featuredName} numberOfLines={1}>{templateName(item)}</Text>
          </View>
          <Text style={styles.featuredDesc} numberOfLines={1}>{templateDesc(item)}</Text>
        </AnimatedPressable>
      );
    },
    [handleApply, styles, screenWidth, previewDocs, t, templateName, templateDesc],
  );

  const renderStandardItem = useCallback(
    ({ item }: { item: CreatorTemplate }) => {
      const previewDoc = previewDocs.get(item.id);
      if (!previewDoc) return null;
      const previewWidth = gridPreviewWidth;
      const previewHeight = Math.floor(previewWidth / previewDoc.canvas.aspectRatio);

      return (
        <AnimatedPressable
          onPress={() => handleApply(item)}
          style={styles.templateCard}
          accessibilityLabel={t('templateBrowser.applyA11y', { name: templateName(item) })}
          accessibilityHint={t('templateBrowser.applyHint', { name: templateName(item) })}
          accessibilityRole="button"
          hitSlop={HitSlop.around(Control.chrome)}
        >
          <View style={styles.previewContainer}>
            <CreatorCanvas
              document={previewDoc}
              page={previewDoc.pages[0]}
              canvasWidth={previewWidth}
              canvasHeight={previewHeight}
              mode="preview"
            />
          </View>
          <Text style={styles.templateName} numberOfLines={1}>{templateName(item)}</Text>
          <Text style={styles.templateDesc} numberOfLines={1}>{templateDesc(item)}</Text>
        </AnimatedPressable>
      );
    },
    [handleApply, styles, previewDocs, gridPreviewWidth, t, templateName, templateDesc],
  );

  return (
    <SheetContainer visible={visible} onClose={onClose} maxHeight={0.88}>
      <View style={styles.header}>
        <Text style={styles.title}>{t('templateBrowser.title')}</Text>
        <AnimatedPressable
          onPress={onClose}
          style={styles.closeBtn}
          accessibilityLabel={t('templateBrowser.closeA11y')}
          accessibilityHint={t('templateBrowser.closeHint')}
        >
          <AppIcon concept="close" size="standard" color="textSecondary" decorative />
        </AnimatedPressable>
      </View>

      {/* Search bar */}
      <View style={styles.searchContainer}>
        <View style={styles.searchBar}>
          <AppIcon concept="search" size="sm" color="textMuted" decorative />
          <TextInput
            ref={searchInputRef}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t('templateBrowser.searchPlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={styles.searchInput}
            autoCorrect={false}
            returnKeyType="search"
          />
          {searchQuery.length > 0 && (
            <AnimatedPressable
              onPress={handleClearSearch}
              style={styles.searchClearBtn}
              accessibilityLabel={t('templateBrowser.clearSearchA11y')}
              accessibilityHint={t('templateBrowser.clearSearchHint')}
              accessibilityRole="button"
              hitSlop={HitSlop.around(Control.chrome)}
            >
              <AppIcon name="close-circle" size="sm" color="textMuted" decorative />
            </AnimatedPressable>
          )}
        </View>
      </View>

      {/* Category filter tabs */}
      <ScrollView keyboardShouldPersistTaps="handled"
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.categoryScroll}
      >
        {TEMPLATE_CATEGORIES.map((cat) => (
          <CategoryTab
            key={cat.key}
            label={t(`templates.category.${cat.key}`, { defaultValue: cat.label })}
            isActive={activeCategory === cat.key}
            onPress={() => handleCategoryChange(cat.key)}
            colors={colors}
          />
        ))}
      </ScrollView>

      <FlatList
        data={standardTemplates}
        keyExtractor={(item) => item.id}
        renderItem={renderStandardItem}
        numColumns={TEMPLATE_GRID_COLUMNS}
        contentContainerStyle={styles.listContent}
        columnWrapperStyle={styles.columnWrapper}
        ListHeaderComponent={
          featuredTemplates.length > 0 ? (
            <View style={styles.featuredSection}>
              <Text style={styles.sectionLabel}>{t('templateBrowser.featured')}</Text>
              <FlatList
                data={featuredTemplates}
                keyExtractor={(item) => item.id}
                renderItem={renderFeaturedItem}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.featuredScroll}
              />
              {standardTemplates.length > 0 && (
                <Text style={styles.sectionLabel}>{t('templateBrowser.allTemplates')}</Text>
              )}
            </View>
          ) : null
        }
        // The empty state only speaks for a genuinely empty result set —
        // when the featured rail carries matches, an empty standard grid
        // is not "no templates".
        ListEmptyComponent={
          featuredTemplates.length === 0 ? (
            <View style={styles.emptyState}>
              <AppIcon concept="gallery" size="hero" color="textMuted" decorative />
              <Text style={styles.emptyText}>
                {searchQuery.trim() ? t('templateBrowser.emptySearch') : t('templateBrowser.emptyCategory')}
              </Text>
            </View>
          ) : null
        }
      />
      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((s) => ({ ...s, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? t('common:buttons.confirm')}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={() => { confirmSheet.onConfirm(); setConfirmSheet((s) => ({ ...s, visible: false })); }}
      />
    </SheetContainer>
  );
}

function createStyles(colors: ThemeColors, screenWidth: number) {
  return StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  title: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.sectionTitle.size,
    color: colors.textPrimary },
  closeBtn: {
    // Grow the drawn close box to the preferred 48pt target; this header has
    // no compact chrome band that needs to remain at 36pt.
    width: Control.row,
    height: Control.row,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.sm },
  // ── Search bar ──
  searchContainer: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.lg,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    gap: Space.sm },
  searchInput: {
    flex: 1,
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.body.size,
    color: colors.textPrimary,
    padding: 0 },
  searchClearBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center' },
  // ── Category tabs ──
  categoryScroll: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  // ── Featured section ──
  featuredSection: {
    marginBottom: Space.md },
  sectionLabel: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size,
    color: colors.textPrimary,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.xs },
  featuredScroll: {
    paddingHorizontal: Space.md,
    gap: Space.md,
    paddingBottom: Space.sm },
  featuredCard: {
    width: screenWidth * 0.42 },
  featuredPreviewWrap: {
    borderRadius: Radius.lg,
    overflow: 'hidden',
    marginBottom: Space.xs,
    position: 'relative' },
  featuredBadge: {
    position: 'absolute',
    top: Space.sm,
    left: Space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    // The badge floats over the template preview — media-overlay roles keep
    // it legible in both themes (brand/textPrimary pairs are unreadable
    // black-on-black in light and cream-on-white in dark).
    backgroundColor: colors.mediaOverlayScrim,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full },
  featuredBadgeText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    color: colors.mediaOverlayText,
    letterSpacing: 0.3 },
  featuredInfo: {
    marginBottom: Space.xxs },
  featuredName: {
    flex: 1,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    color: colors.textPrimary },
  featuredDesc: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted },
  // ── Standard grid ──
  listContent: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.lg },
  columnWrapper: {
    gap: Space.md,
    marginBottom: Space.md },
  templateCard: {
    flex: 1,
    padding: Space.xs },
  previewContainer: {
    alignItems: 'center',
    marginBottom: Space.xs,
    borderRadius: Radius.md,
    overflow: 'hidden' },
  templateName: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    color: colors.textPrimary,
    marginBottom: Space.xxs,
    paddingHorizontal: Space.xs },
  templateDesc: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    lineHeight: TypographyV2.meta.lineHeight,
    paddingHorizontal: Space.xs },
  emptyState: {
    alignItems: 'center',
    paddingVertical: Space.xl * 2,
    gap: Space.sm },
  emptyText: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.body.size,
    color: colors.textSecondary,
    textAlign: 'center' } });
}
