import React, { useMemo } from 'react';
import {
  AnimatedPressable } from '../components/AnimatedPressable';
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
import { useToast } from '../context/ToastContext';
import { useTaxonomy } from '../context/TaxonomyContext';
import { ChromeGeometry, Space, Radius, Control, Stroke, LetterSpacing } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { VisualCategoryTile } from '../components/discover/VisualCategoryTile';
import { DiscoverySectionHeader } from '../components/discover/DiscoverySectionHeader';

type RouteT = RouteProp<RootStackParamList, 'CategoryTree'>;

/**
 * How many CategoryTree screens one drill-down may stack. The taxonomy is
 * top-level → section → subcategory; past three copies the stack stops adding
 * tree pages to peel back, and the tile opens the category's detail page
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

export default function CategoryTreeScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteT>();
  const { show } = useToast();
  const { colors, isDark } = useAppTheme();
  const { categories, isLoading } = useTaxonomy();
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

  const tree = useMemo(() => {
    const topLevel = categories.filter((c) => c.parentId === null);
    const map: Record<string, { title: string; subs: string[] }[]> = {};
    for (const top of topLevel) {
      const children = categories.filter((c) => c.parentId === top.id);
      map[top.name] = children.map((child) => ({
        title: child.name,
        subs: categories
          .filter((c) => c.parentId === child.id)
          .map((c) => c.name) }));
    }
    return map;
  }, [categories]);

  const hasPrefix = Boolean(tree[categoryPrefix]);
  const sections = tree[categoryPrefix] ?? [];
  const topLevelNames = Object.keys(tree);

  // Leaf selections push CategoryDetail instead of navigating to Browse:
  // `navigate('Browse')` pops back to the tab's existing Browse root and
  // silently discards this tree, so Back no longer returns to it. `push` keeps
  // the tree underneath and Back walks back through it.
  const openCategoryDetail = (categoryName: string) => {
    // CategoryDetail resolves first-level categories only, so every leaf on the
    // category page opens the tree's top-level prefix (the page's own
    // subcategory rail narrows the listings from there). The root tiles pass
    // the tile's top-level name through the same helper when the depth cap is
    // reached.
    navigation.push('CategoryDetail', { categoryId: categoryName });
  };

  if (isRoot || (!hasPrefix && isLoading)) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.pageContent}>
          <View style={styles.editorialHeader}>
            <AnimatedPressable
              style={styles.backBtn}
              onPress={() => navigation.goBack()}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" decorative />
            </AnimatedPressable>
            <Text style={styles.editorialTitle} accessibilityRole="header">
              {isRoot ? 'Categories' : categoryPrefix}
            </Text>
          </View>
          {isLoading && topLevelNames.length === 0 ? (
            <View style={styles.errorWrap} accessibilityLiveRegion="polite">
              <Text style={styles.errorText}>Loading categories…</Text>
            </View>
          ) : isRoot && topLevelNames.length > 0 ? (
            <View style={styles.gridWrap}>
              <View style={styles.grid}>
                {topLevelNames.map((name) => (
                  <VisualCategoryTile
                    key={name}
                    title={name}
                    subtitle={`${tree[name].length} sections`}
                    onPress={() => {
                      if (canPushTree) {
                        navigation.push('CategoryTree', {
                          categoryPrefix: name,
                          depth: depth + 1,
                        });
                        return;
                      }
                      // Depth cap reached: open the category's listings rather
                      // than stacking another copy of the tree.
                      openCategoryDetail(name);
                    }}
                    size="medium"
                  />
                ))}
              </View>
            </View>
          ) : (
            <View style={styles.errorWrap}>
              <Text style={styles.errorText}>Categories couldn’t load. Browse the marketplace instead.</Text>
              <AnimatedPressable
                style={styles.errorCta}
                onPress={() => navigation.replace('Browse', { categoryId: 'all', title: 'Browse' })}
                activeOpacity={0.92}
                accessibilityRole="button"
              >
                <Text style={styles.errorCtaText}>Browse marketplace</Text>
                <AppIcon concept="forward" variant="filled" size="md" color="background" decorative />
              </AnimatedPressable>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (!hasPrefix) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
        <View style={styles.editorialHeader}>
          <AnimatedPressable
            style={styles.backBtn}
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" decorative />
          </AnimatedPressable>
          <Text style={styles.editorialTitle}>Category unavailable</Text>
        </View>
        <View style={styles.errorWrap}>
          <Text style={styles.errorText}>
            This category may have moved. Browse the current marketplace categories instead.
          </Text>
          <AnimatedPressable
            style={styles.errorCta}
            onPress={() => navigation.replace('Browse', { categoryId: 'all', title: 'Browse' })}
            activeOpacity={0.92}
          >
            <Text style={styles.errorCtaText}>Browse marketplace</Text>
            <AppIcon concept="forward" variant="filled" size="md" color="background" decorative />
          </AnimatedPressable>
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
            accessibilityLabel="Back"
          >
            <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" decorative />
          </AnimatedPressable>
          <Text style={styles.editorialTitle}>{categoryPrefix}</Text>
        </View>

        {/* Premium full-width View All */}
        <View>
          <AnimatedPressable
            style={styles.viewAllRow}
            onPress={() => openCategoryDetail(categoryPrefix)}
            activeOpacity={0.92}
          >
            <Text style={styles.viewAllText}>View All {categoryPrefix}</Text>
            <AppIcon concept="forward" variant="filled" size="md" color="background" decorative />
          </AnimatedPressable>
        </View>

        {/* 2-column VisualCategoryTile grid */}
        <View style={styles.gridWrap}>
          <View style={styles.grid}>
            {sections.map((section, index) => (
              <VisualCategoryTile
                key={section.title}
                title={section.title}
                subtitle={`${section.subs.length} subcategories`}
                onPress={() => openCategoryDetail(categoryPrefix)}
                size="medium"
              />
            ))}
          </View>
        </View>

        {/* Sections with DiscoverySectionHeader and refined pills */}
        {sections.map((section, index) => (
          <View
            key={section.title}
            style={styles.section}
          >
            <DiscoverySectionHeader
              title={section.title}
              actionLabel="Explore"
              onAction={() => openCategoryDetail(categoryPrefix)}
            />
            {section.subs.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.subsScroll}>
                {section.subs.map(sub => (
                  <AnimatedPressable
                    key={sub}
                    style={styles.subPill}
                    activeOpacity={0.85}
                    onPress={() => openCategoryDetail(categoryPrefix)}
                  >
                    <Text style={styles.subPillText}>{sub}</Text>
                  </AnimatedPressable>
                ))}
              </ScrollView>
            )}
          </View>
        ))}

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
    section: {
      marginTop: Space.md,
      paddingHorizontal: Space.md },

    subsScroll: {
      paddingTop: Space.sm,
      paddingBottom: Space.sm,
      gap: Space.sm },
    subPill: {
      backgroundColor: colors.surface,
      paddingHorizontal: Space.md - 2,
      paddingVertical: Space.sm,
      borderRadius: Radius.full,
      borderWidth: Stroke.standard,
      borderColor: colors.border },
    subPillText: {
      color: colors.textPrimary,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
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