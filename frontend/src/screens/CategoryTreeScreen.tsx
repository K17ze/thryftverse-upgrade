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
import { Space, Radius, Control, Stroke, LetterSpacing } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { VisualCategoryTile } from '../components/discover/VisualCategoryTile';
import { DiscoverySectionHeader } from '../components/discover/DiscoverySectionHeader';

type RouteT = RouteProp<RootStackParamList, 'CategoryTree'>;

export default function CategoryTreeScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteT>();
  const { show } = useToast();
  const { colors, isDark } = useAppTheme();
  const { categories, isLoading } = useTaxonomy();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Explore's "Browse categories" entry opens this screen with no params and
  // FilterScreen / the command palette pass ''. Both mean "the root index",
  // not a missing category — destructuring `route.params` directly crashed
  // the Explore entry into the error boundary on every tap.
  const categoryPrefix = route.params?.categoryPrefix ?? '';
  const isRoot = categoryPrefix === '';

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

  if (isRoot || (!hasPrefix && isLoading)) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
        <ScrollView showsVerticalScrollIndicator={false}>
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
                    onPress={() => navigation.push('CategoryTree', { categoryPrefix: name })}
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
          <AnimatedPressable style={styles.backBtn} onPress={() => navigation.goBack()}>
            <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" />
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

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Editorial header */}
        <View style={styles.editorialHeader}>
          <AnimatedPressable style={styles.backBtn} onPress={() => navigation.goBack()}>
            <AppIcon concept="back" variant="filled" size="lg" color="textPrimary" />
          </AnimatedPressable>
          <Text style={styles.editorialTitle}>{categoryPrefix}</Text>
        </View>

        {/* Premium full-width View All */}
        <View>
          <AnimatedPressable
            style={styles.viewAllRow}
            onPress={() => navigation.navigate('Browse', { categoryId: categoryPrefix.toLowerCase(), title: `All ${categoryPrefix}` })}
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
                onPress={() => navigation.navigate('Browse', {
                  categoryId: categoryPrefix.toLowerCase(),
                  title: `${categoryPrefix} ${section.title}`
                })}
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
              onAction={() => navigation.navigate('Browse', {
                categoryId: categoryPrefix.toLowerCase(),
                title: `${categoryPrefix} ${section.title}`
              })}
            />
            {section.subs.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.subsScroll}>
                {section.subs.map(sub => (
                  <AnimatedPressable
                    key={sub}
                    style={styles.subPill}
                    activeOpacity={0.85}
                    onPress={() => navigation.navigate('Browse', {
                      categoryId: categoryPrefix.toLowerCase(),
                      subcategoryId: sub.toLowerCase(),
                      title: sub
                    })}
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