import React, { useMemo } from 'react';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar } from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { AppIcon } from '../components/common/AppIcon';
import { RootStackParamList } from '../navigation/types';
import { useTaxonomy } from '../context/TaxonomyContext';
import { useBackendData } from '../context/BackendDataContext';
import { type TaxonomyNode } from '../contracts/taxonomy';
import { buildCategoryIndex,
  childrenOf,
  findRowByToken,
  parentOf,
  rootOf,
  rowForListing } from '../utils/categoryTree';
import { ChromeGeometry, Space, Radius, Control, LetterSpacing } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { VisualCategoryTile } from '../components/discover/VisualCategoryTile';
import '../i18n/i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';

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

type CategoryTreeParams = {
  categoryPrefix?: string;
  depth?: number;
};

/**
 * The category index.
 *
 * This page answers one question — "which category do I want?" — so it is an
 * index of categories and nothing else. Every tile carries the category's own
 * photography where the app already has it, because a wall of grey panels with
 * a grid glyph on each is a scaffold, not a marketplace. The count under a tile
 * is the number of sections the taxonomy actually has, which is knowable; the
 * number of items inside a category is not knowable from this page, so it is
 * not shown.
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
  // The listings the app already holds. Read, never re-requested: this is the
  // same pool the feed, Browse and the category pages share.
  const { listings } = useBackendData();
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
   * A category tile's photograph, taken from the listings that belong to it.
   *
   * One pass over the pool the app already has: a listing speaks for its own
   * row and for every category above it, because that is what a category tile
   * represents. A row with no image in its branch gets nothing and keeps the
   * tile's placeholder — no invented artwork, no reused stock cover for
   * eleven different categories.
   */
  const coverByRow = useMemo(() => {
    const covers = new Map<string, string>();
    if (categories.length === 0) return covers;
    for (const listing of listings) {
      // The same cover preference the feed cards use: the sized media record
      // when the row carries one, the plain image list otherwise.
      const uri = listing.media?.[0]?.uri ?? listing.images?.[0];
      if (!uri) continue;
      const row = rowForListing(categoryIndex, listing.category, listing.subcategory ?? undefined);
      if (!row) continue;
      const visited = new Set<string>();
      let cursor: TaxonomyNode | undefined = row;
      while (cursor && !visited.has(cursor.id)) {
        visited.add(cursor.id);
        if (!covers.has(cursor.id)) covers.set(cursor.id, uri);
        cursor = parentOf(categoryIndex, cursor);
      }
    }
    return covers;
  }, [categoryIndex, categories.length, listings]);

  const openCategoryDetail = (category: TaxonomyNode, subcategoryId?: string) => {
    // Section selections push CategoryDetail instead of navigating to Browse:
    // `navigate('Browse')` pops back to the tab's existing Browse root and
    // silently discards this index, so Back no longer returns to it. `push`
    // keeps the index underneath and Back walks back through it.
    navigation.push('CategoryDetail', {
      categoryId: category.id,
      subcategoryId });
  };

  // The count a tile may honestly carry: how many rows the taxonomy actually
  // has under this one. A section-less category is not "0 sections" — the
  // title is the label. Item counts are not knowable from this page, so no
  // tile carries one.
  const countChildren = (row: TaxonomyNode, labelKey: 'category.sectionCount' | 'category.subcategoryCount') => {
    const count = childrenOf(categoryIndex, row).length;
    if (count === 0) return undefined;
    return t(labelKey, { count });
  };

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
              accessibilityRole="button"
              accessibilityLabel={t('category.backA11y')}
            >
              <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" decorative />
            </AnimatedPressable>
            <Text style={styles.editorialTitle} accessibilityRole="header">
              {t('category.rootTitle')}
            </Text>
          </View>

          {topLevel.length > 0 ? (
            <View style={styles.gridWrap}>
              <View style={styles.grid}>
                {topLevel.map((row) => (
                  <VisualCategoryTile
                    key={row.id}
                    title={row.name}
                    imageUri={coverByRow.get(row.id)}
                    subtitle={countChildren(row, 'category.sectionCount')}
                    accessibilityLabel={t('category.tileA11y', { category: row.name })}
                    onPress={() => {
                      if (canPushTree) {
                        navigation.push('CategoryTree', {
                          categoryPrefix: row.id,
                          depth: depth + 1 });
                        return;
                      }
                      // Depth cap reached: open the category's listings rather
                      // than stacking another copy of the index.
                      openCategoryDetail(row);
                    }}
                    size="medium"
                  />
                ))}
              </View>
            </View>
          ) : isLoading ? (
            <View style={styles.errorWrap} accessibilityLiveRegion="polite">
              <Text style={styles.errorText}>{t('category.loading')}</Text>
            </View>
          ) : (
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
            accessibilityRole="button"
            accessibilityLabel={t('category.backA11y')}
          >
            <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" decorative />
          </AnimatedPressable>
          <Text style={styles.editorialTitle}>{t('category.unavailableTitle')}</Text>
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
            accessibilityRole="button"
            accessibilityLabel={t('category.backA11y')}
          >
            <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" decorative />
          </AnimatedPressable>
          <Text style={styles.editorialTitle}>{prefixNode.name}</Text>
        </View>

        {/* The whole category, which no section tile can show */}
        <View>
          <AnimatedPressable
            style={styles.viewAllRow}
            onPress={() => openCategoryDetail(prefixNode)}
            activeOpacity={0.92}
            accessibilityRole="button"
            accessibilityLabel={t('category.viewAll', { category: prefixNode.name })}
          >
            <Text style={styles.viewAllText}>{t('category.viewAll', { category: prefixNode.name })}</Text>
            <AppIcon concept="forward" variant="filled" size="md" color="background" decorative />
          </AnimatedPressable>
        </View>

        {sections.length > 0 ? (
          <View style={styles.gridWrap}>
            <View style={styles.grid}>
              {sections.map((row) => (
                <VisualCategoryTile
                  key={row.id}
                  title={row.name}
                  imageUri={coverByRow.get(row.id)}
                  subtitle={countChildren(row, 'category.subcategoryCount')}
                  accessibilityLabel={t('category.tileA11y', { category: row.name })}
                  onPress={() => openCategoryDetail(prefixNode, row.id)}
                  size="medium"
                />
              ))}
            </View>
          </View>
        ) : null}

        <View style={{ height: 60 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },

    editorialHeader: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.lg },
    backBtn: {
      width: Control.hit,
      height: Control.hit,
      justifyContent: 'center',
      alignItems: 'flex-start',
      marginBottom: Space.sm },
    editorialTitle: {
      fontSize: TypographyV2.display.size,
      fontFamily: TypographyV2.display.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.display.letterSpacing - 0.3,
      lineHeight: TypographyV2.display.lineHeight + 2 },

    viewAllRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: Space.lg,
      paddingHorizontal: Space.lg,
      backgroundColor: colors.brand,
      marginHorizontal: Space.md,
      marginBottom: Space.lg,
      borderRadius: Radius.xl },
    viewAllText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.background,
      letterSpacing: LetterSpacing.wide + 0.18 },

    gridWrap: {
      marginHorizontal: Space.md,
      marginBottom: Space.lg },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.sm },

    // Explore-tab nested: the tab bar floats over this page (scroll-bottom
    // contract, ChromeGeometry docs).
    pageContent: { paddingBottom: ChromeGeometry.scrollBottomInset },

    errorWrap: {
      flex: 1,
      paddingHorizontal: Space.md,
      paddingTop: Space.xl,
      alignItems: 'center' },
    errorText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: TypographyV2.body.lineHeight + 4,
      marginBottom: Space.lg },
    errorCta: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: Space.lg,
      paddingHorizontal: Space.lg,
      backgroundColor: colors.brand,
      borderRadius: Radius.xl,
      minWidth: 220 },
    errorCtaText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.background,
      letterSpacing: LetterSpacing.wide + 0.18 } });
}
