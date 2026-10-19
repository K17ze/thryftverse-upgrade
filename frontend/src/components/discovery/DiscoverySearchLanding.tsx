import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { Control, FontFamily, HitSlop, Radius, SearchLayout, Space } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { DISCOVERY_GRID_PADDING } from './unifiedDiscoveryStyles';
import type { AutocompleteSuggestion, AutocompleteSuggestionType } from '../../services/searchAutocompleteApi';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when the landing mounts outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ============================================================================
// SEARCH LANDING — the focused, pre-results search surface
// ============================================================================
// Pinterest evidence (base.apk resources):
//  - `search_autocomplete_recent_search_pill_height` = 44dp → recents render
//    as a bubble cloud, one pill per past query.
//  - `search_guide_*` / `search_typeahead_*` layouts → a typed-but-
//    below-threshold query shows suggestion rows, not the bare feed.
//  - `typeahead_autocomplete_suggestions_single_tab_phone` = 8 → the hook
//    caps suggestion lists at the same eight.
//
// Composition rules (AGENTS.md §4): flat canvas, hairline separators, one
// quiet section-label grammar. No cards, no fabricated artwork — a search
// landing is text intent, not a media surface.

interface Props {
  /** Live query text — non-empty (but below the live-search minimum) shows
   *  suggestion rows instead of the recents/trending landing. */
  query: string;
  recentSearches: string[];
  trendingSearches: string[];
  suggestions: AutocompleteSuggestion[];
  /** Picks any term shown on this surface — fills the field and runs the
   *  search (same end state as typing it and pressing submit). */
  onPickTerm: (term: string) => void;
  onClearRecent: () => void;
}

/** Leading glyph per suggestion type — one outline family, 20pt. */
const SUGGESTION_GLYPH: Record<AutocompleteSuggestionType, IoniconsGlyphName> = {
  category: 'grid-outline',
  brand: 'pricetag-outline',
  size: 'resize-outline',
  color: 'color-palette-outline',
  recent: 'time-outline',
  style: 'search-outline' };

export function DiscoverySearchLanding({
  query,
  recentSearches,
  trendingSearches,
  suggestions,
  onPickTerm,
  onClearRecent }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('search');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const typing = query.trim().length > 0;

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="always"
      showsVerticalScrollIndicator={false}
    >
      {typing ? (
        // Sub-threshold typing — catalogue suggestion rows. Each row runs
        // the real term through the same search path as the keyboard's
        // submit, so nothing on this surface is a dead affordance.
        <View>
          {suggestions.map((suggestion, index) => (
            <Pressable
              key={`${suggestion.type}:${suggestion.query}`}
              onPress={() => onPickTerm(suggestion.query)}
              accessibilityRole="button"
              accessibilityLabel={suggestion.query}
              accessibilityHint={t('autocomplete.fillAndSearchHint')}
              style={({ pressed }) => [
                styles.suggestionRow,
                index > 0 && styles.suggestionRowBorder,
                pressed && { backgroundColor: colors.surfaceAlt }]}
            >
              <AppIcon
                name={SUGGESTION_GLYPH[suggestion.type]}
                size={IconSize.sm}
                color="textMuted"
                accessible={false}
              />
              <Text style={styles.suggestionText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {suggestion.query}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <>
          {recentSearches.length > 0 ? (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('sections.recentSearches')}
                </Text>
                <Pressable
                  onPress={onClearRecent}
                  accessibilityRole="button"
                  accessibilityLabel={t('autocomplete.clearRecentA11y')}
                  hitSlop={HitSlop.around(IconSize.sm)}
                  style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                >
                  <Text style={styles.clearAction} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {t('autocomplete.clearRecent')}
                  </Text>
                </Pressable>
              </View>
              {/* 44pt bubbles — Pinterest's packaged recents grammar. */}
              <View style={styles.bubbleCloud}>
                {recentSearches.map((term) => (
                  <Pressable
                    key={term}
                    onPress={() => onPickTerm(term)}
                    accessibilityRole="button"
                    accessibilityLabel={t('autocomplete.recentA11y', { term })}
                    accessibilityHint={t('autocomplete.fillAndSearchHint')}
                    style={({ pressed }) => [
                      styles.bubble,
                      pressed && { backgroundColor: colors.surfaceAlt }]}
                  >
                    <Text style={styles.bubbleText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                      {term}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          {trendingSearches.length > 0 ? (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('sections.trending')}
                </Text>
              </View>
              <View>
                {trendingSearches.map((term, index) => (
                  <Pressable
                    key={term}
                    onPress={() => onPickTerm(term)}
                    accessibilityRole="button"
                    accessibilityLabel={t('autocomplete.trendingA11y', { term })}
                    accessibilityHint={t('autocomplete.fillAndSearchHint')}
                    style={({ pressed }) => [
                      styles.suggestionRow,
                      index > 0 && styles.suggestionRowBorder,
                      pressed && { backgroundColor: colors.surfaceAlt }]}
                  >
                    <AppIcon
                      concept="trending"
                      size={IconSize.sm}
                      color="textMuted"
                      accessible={false}
                    />
                    <Text style={styles.suggestionText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                      {term}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    fill: {
      flex: 1,
      backgroundColor: colors.background },
    content: {
      paddingHorizontal: DISCOVERY_GRID_PADDING,
      paddingTop: Space.sm,
      paddingBottom: Space.xl },
    section: {
      marginBottom: Space.lg },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: Space.xs,
      paddingBottom: Space.xs },
    sectionTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary },
    clearAction: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textSecondary },
    // Recent-search bubble: 44pt tall, full radius, hairline outline —
    // `search_autocomplete_recent_search_pill_height` = 44dp on Pinterest.
    bubbleCloud: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.xs },
    bubble: {
      minHeight: Control.hit,
      justifyContent: 'center',
      paddingHorizontal: Space.smMd + 2,
      borderRadius: Radius.full,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      maxWidth: '100%' },
    bubbleText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      color: colors.textPrimary },
    // Suggestion / trending row — the 44pt suggestion row grammar already
    // used by the design tokens (`suggestionRowHeight`).
    suggestionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      minHeight: SearchLayout.suggestionRowHeight,
      paddingVertical: Space.xs },
    suggestionRowBorder: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border },
    suggestionText: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      color: colors.textPrimary } });
}
