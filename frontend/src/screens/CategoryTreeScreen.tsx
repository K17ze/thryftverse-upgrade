import React, { useMemo } from 'react';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
  useWindowDimensions } from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { AppIcon } from '../components/common/AppIcon';
import { RootStackParamList } from '../navigation/types';
import { useTaxonomy } from '../context/TaxonomyContext';
import { type TaxonomyNode } from '../contracts/taxonomy';
import { buildCategoryIndex,
  childrenOf,
  findRowByToken,
  rootOf } from '../utils/categoryTree';
import { ChromeGeometry, FeedLayout, Space, Radius, Control } from '../theme/designTokens';
import { MAX_FONT_SCALE, typographyV2Style } from '../theme/typography.v2';
import {
  VisualCategoryTile,
  VisualCategoryTileSkeleton } from '../components/discover/VisualCategoryTile';
import '../i18n/i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { categoryGridLayout } from '../utils/categoryGridLayout';

type RouteT = RouteProp<RootStackParamList, 'CategoryTree'>;

/**
 * How many CategoryTree screens one drill-down may stack. The taxonomy is
 * top-level → section → subcategory; past three copies the stack stops adding
 * tree pages to peel back, and the tile opens the category's listings page
 * instead.
 *
 * The level travels as a route param rather than being counted from
 * `navigation.getState()` because this screen is registered in both the Explore
 * tab stack and the root stack — the param survives either entry point, while
 * the state count would only see the owning navigator's routes. Screens opened
 * from the Explore header, Filter, or a deep link arrive with no `depth` and are
 * level 1.
 */
const MAX_TREE_DEPTH = 3;

/** Loading draws this many placeholder rows under the header. */
const SKELETON_ROWS = 3;

type CategoryTreeParams = {
  categoryPrefix?: string;
  depth?: number;
};

/** The two counts the index may honestly state: how many rows sit beneath a tile. */
type SectionCountKey = 'category.sectionCount' | 'category.subcategoryCount';

/**
 * The category index.
 *
 * This page answers one question — "which category do I want?" — so it is an
 * index of categories and nothing else. Every row is the same authored,
 * typography-led entry: a bare monochrome mark, the category's own name, and
 * the number of sections the taxonomy really has beneath it, all on the flat
 * canvas — no plate, no fill, no hairline around a cell. No photography is
 * drawn here and no label is composited over an image; a category is a
 * destination, not media. That is what closes the old failure where a borrowed
 * listing cover carried a baked-in label under our own title ("Women" over
 * "WOMEN").
 *
 * Drilling into a section opens that section's listings page. It used to open
 * the parent category instead, which meant a tile named "Clothing" and a tile
 * named "Shoes" both landed on the same wall of everything — the control did
 * not do the thing it said. Deeper levels are then chosen on the listings page
 * itself, whose section rail walks the branch in place.
 */
export default function CategoryTreeScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteT>();
  const { colors, isDark } = useAppTheme();
  const { categories, isLoading } = useTaxonomy();
  const { t } = useAppTranslation('browse');
  const styles = useMemo(() => createStyles(colors), [colors]);

  // The Browse header's "All categories" row, Filter's category context, and
  // the command palette all open this screen with no params. That means "the
  // root index", not a missing category — destructuring `route.params` directly
  // crashed the entry into the error boundary on every tap.
  const params = route.params as CategoryTreeParams | undefined;
  const categoryPrefix = params?.categoryPrefix ?? '';
  const depth = params?.depth ?? 1;
  const isRoot = categoryPrefix === '';
  const canPushTree = depth < MAX_TREE_DEPTH;

  // The category tree as one structure, walked by the shared owner so a tile
  // here is never a dead end on the listings page.
  const categoryIndex = useMemo(() => buildCategoryIndex(categories), [categories]);

  const topLevel = categoryIndex.topLevel;

  // A prefix arrives either as a row id or as a display name, depending on
  // which surface opened this page, and it resolves up to the root that owns
  // it: this page indexes a category's children, whichever name was used to
  // reach it.
  const prefixNode = useMemo(() => {
    if (isRoot) return undefined;
    const named = findRowByToken(categoryIndex, categoryPrefix);
    return named ? rootOf(categoryIndex, named) : undefined;
  }, [categoryPrefix, categoryIndex, isRoot]);

  const sections = prefixNode ? childrenOf(categoryIndex, prefixNode) : [];

  /**
   * Grid geometry from the published feed owner, at the width this page actually
   * uses. The page insets its content by `FeedLayout.gridEdgeMargin`, and the
   * tiles must fill what is left after the real gutters — deriving the tile
   * width from the raw window with a different inset assumption is what made two
   * columns impossible and left the whole right half of the viewport empty.
   */
  const { width: windowWidth } = useWindowDimensions();
  const gridLayout = categoryGridLayout(windowWidth);
  const { columns, tileWidthAt } = gridLayout;

  const openCategoryDetail = (category: TaxonomyNode, subcategoryId?: string) => {
    // Section selections push CategoryDetail instead of navigating to Browse:
    // `navigate('Browse')` pops back to the tab's existing Browse root and
    // silently discards this index, so Back no longer returns to it. `push`
    // keeps the index underneath and Back walks back through it.
    navigation.push('CategoryDetail', {
      categoryId: category.id,
      subcategoryId });
  };

  /**
   * A top-level tile either opens the next level of the index or, at the depth
   * cap, the category's listings. A row with no children skips the push: its
   * index page could only ever show the "View all" action, so the tile goes
   * where that action goes instead of making the buyer tap twice for nothing.
   */
  const openRootCategory = (row: TaxonomyNode) => {
    if (canPushTree && childrenOf(categoryIndex, row).length > 0) {
      navigation.push('CategoryTree', {
        categoryPrefix: row.id,
        depth: depth + 1 });
      return;
    }
    openCategoryDetail(row);
  };

  // The count a tile may honestly carry: how many rows the taxonomy actually
  // has under this one. A section-less category is not "0 sections" — the
  // title is the label, and the count line is simply absent (fail-closed).
  const countChildren = (row: TaxonomyNode, labelKey: SectionCountKey) => {
    const count = childrenOf(categoryIndex, row).length;
    if (count === 0) return undefined;
    return t(labelKey, { count });
  };

  /**
   * One grid for every level of the index. The placeholder rows the loading
   * state draws use the same columns and the same cell width, so the silhouette
   * that resolves into categories is the one that was reserved.
   */
  const renderGrid = (
    rows: TaxonomyNode[],
    countKey: SectionCountKey,
    select: (row: TaxonomyNode) => void,
  ) => (
    <View style={styles.gridWrap}>
      <View style={styles.grid}>
        {rows.map((row, index) => (
          <VisualCategoryTile
            key={row.id}
            categoryId={row.id}
            title={row.name}
            width={tileWidthAt(index)}
            subtitle={countChildren(row, countKey)}
            accessibilityLabel={t('category.tileA11y', { category: row.name })}
            onPress={() => select(row)}
          />
        ))}
      </View>
    </View>
  );

  const renderLoadingGrid = () => (
    <View
      style={styles.gridWrap}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('category.loading')}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.grid}>
        {Array.from({ length: columns * SKELETON_ROWS }, (_, index) => (
          <VisualCategoryTileSkeleton key={index} width={tileWidthAt(index)} />
        ))}
      </View>
    </View>
  );

  const renderSectionChips = (category: TaxonomyNode, rows: TaxonomyNode[]) => (
    <View style={styles.sectionChipWrap}>
      {rows.map((row) => (
        <AnimatedPressable
          key={row.id}
          style={styles.sectionChip}
          onPress={() => openCategoryDetail(category, row.id)}
          activeOpacity={0.85}
          scaleValue={0.97}
          accessibilityRole="button"
          accessibilityLabel={t('category.tileA11y', { category: row.name })}
          accessibilityHint={t('category.railNarrowHint', { subcategory: row.name })}
        >
          <Text
            style={styles.sectionChipText}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {row.name}
          </Text>
        </AnimatedPressable>
      ))}
    </View>
  );

  const browseMarketplaceCta = (
    <AnimatedPressable
      style={styles.errorCta}
      onPress={() => navigation.replace('Browse', { categoryId: 'all', title: 'Browse' })}
      activeOpacity={0.92}
      accessibilityRole="button"
      accessibilityLabel={t('category.unavailableCta')}
    >
      <Text style={styles.errorCtaText}>{t('category.unavailableCta')}</Text>
      <AppIcon concept="forward" variant="filled" size="md" color="background" decorative />
    </AnimatedPressable>
  );

  if (isRoot || (!prefixNode && isLoading)) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.pageContent}>
          <View style={styles.editorialHeader}>
            <AnimatedPressable
              style={styles.backBtn}
              onPress={() => navigation.goBack()}
              activeOpacity={0.92}
              accessibilityRole="button"
              accessibilityLabel={t('category.backA11y')}
            >
              <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" decorative />
            </AnimatedPressable>
            <Text style={styles.editorialTitle} accessibilityRole="header">
              {t('category.rootTitle')}
            </Text>
          </View>

          {topLevel.length > 0
            ? renderGrid(topLevel, 'category.sectionCount', openRootCategory)
            : isLoading
              ? renderLoadingGrid()
              : (
                <View style={styles.errorWrap}>
                  <Text style={styles.errorText}>{t('category.loadFailedBody')}</Text>
                  {browseMarketplaceCta}
                </View>
              )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (!prefixNode) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
        <View style={styles.editorialHeader}>
          <AnimatedPressable
            style={styles.backBtn}
            onPress={() => navigation.goBack()}
            activeOpacity={0.92}
            accessibilityRole="button"
            accessibilityLabel={t('category.backA11y')}
          >
            <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" decorative />
          </AnimatedPressable>
          <Text style={styles.editorialTitle} accessibilityRole="header">{t('category.unavailableTitle')}</Text>
        </View>
        <View style={styles.errorWrap}>
          <Text style={styles.errorText}>{t('category.unavailableBody')}</Text>
          {browseMarketplaceCta}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.pageContent}>
        {/* Editorial header */}
        <View style={styles.editorialHeader}>
          <AnimatedPressable
            style={styles.backBtn}
            onPress={() => navigation.goBack()}
            activeOpacity={0.92}
            accessibilityRole="button"
            accessibilityLabel={t('category.backA11y')}
          >
            <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" decorative />
          </AnimatedPressable>
          <Text style={styles.editorialTitle} accessibilityRole="header">{prefixNode.name}</Text>
        </View>

        {/* The whole category, which no section tile can show */}
        <AnimatedPressable
          style={styles.viewAllRow}
          onPress={() => openCategoryDetail(prefixNode)}
          activeOpacity={0.92}
          accessibilityRole="button"
          accessibilityLabel={t('category.viewAll', { category: prefixNode.name })}
        >
          <Text style={styles.viewAllText} numberOfLines={2}>
            {t('category.viewAll', { category: prefixNode.name })}
          </Text>
          <AppIcon concept="forward" variant="filled" size="md" color="background" decorative />
        </AnimatedPressable>

        {sections.length > 0 ? renderSectionChips(prefixNode, sections) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },

    /* Back control, then the page title. The back box is a 44pt target with no
       visible container — the title keyline, not a chrome plate, aligns it. */
    editorialHeader: {
      paddingHorizontal: FeedLayout.gridEdgeMargin,
      paddingTop: Space.sm,
      paddingBottom: Space.lg },
    backBtn: {
      width: Control.hit,
      height: Control.hit,
      justifyContent: 'center',
      alignItems: 'flex-start',
      marginBottom: Space.sm },
    editorialTitle: {
      ...typographyV2Style('screenTitle'),
      color: colors.textPrimary },

    /* The whole category. One filled action above the index: the section tiles
       all lead into the same page, so the shortcut stays the dominant control. */
    viewAllRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.mdLg,
      paddingHorizontal: Space.md,
      backgroundColor: colors.brand,
      marginHorizontal: FeedLayout.gridEdgeMargin,
      marginBottom: Space.lg,
      borderRadius: Radius.lg },
    viewAllText: {
      ...typographyV2Style('bodyStrong'),
      flexShrink: 1,
      color: colors.background },

    gridWrap: {
      marginHorizontal: FeedLayout.gridEdgeMargin,
      marginBottom: Space.lg },
    /* The column gutter is the feed's own 8pt; rows take a 24pt break because a
       plate-free cell ends in a meta line on the flat canvas — nothing but the
       gap separates it from the mark below, so the feed's 8pt vertical gutter
       would read the meta line as part of the next tile. */
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: FeedLayout.gridGap,
      rowGap: Space.lg },
    sectionChipWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-start',
      gap: Space.sm,
      marginHorizontal: FeedLayout.gridEdgeMargin,
      marginBottom: Space.lg },
    sectionChip: {
      minHeight: Control.chrome,
      maxWidth: '100%',
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.xs,
      borderWidth: 1,
      borderColor: colors.borderInteractive,
      borderRadius: Radius.lg,
      backgroundColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center' },
    sectionChipText: {
      ...typographyV2Style('body'),
      color: colors.textPrimary,
      flexShrink: 1 },

    // Explore-tab nested: the tab bar floats over this page (scroll-bottom
    // contract, ChromeGeometry docs).
    pageContent: { paddingBottom: ChromeGeometry.scrollBottomInset },

    errorWrap: {
      flex: 1,
      paddingHorizontal: FeedLayout.gridEdgeMargin,
      paddingTop: Space.xl,
      alignItems: 'center' },
    errorText: {
      ...typographyV2Style('body'),
      color: colors.textSecondary,
      textAlign: 'center',
      marginBottom: Space.lg },
    errorCta: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.mdLg,
      paddingHorizontal: Space.md,
      backgroundColor: colors.brand,
      borderRadius: Radius.lg,
      minWidth: 220 },
    errorCtaText: {
      ...typographyV2Style('bodyStrong'),
      color: colors.background } });
}
