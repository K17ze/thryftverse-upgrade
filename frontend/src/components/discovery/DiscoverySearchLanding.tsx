import React, { useMemo } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { FontFamily, HitSlop, SearchLayout, Space } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { DISCOVERY_GRID_PADDING } from '../../presentation/unifiedDiscoveryStyles';
import type { AutocompleteSuggestion, AutocompleteSuggestionType } from '../../services/searchAutocompleteApi';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when the landing mounts outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ============================================================================
// SEARCH LANDING — the focused, pre-results search surface
// ============================================================================
// Pinterest static artifact evidence identifies a dedicated recent-search
// cell with title and icon slots. Together with Design.md's focused-search
// contract, recents stay as flat, tappable rows rather than a bubble cloud;
// this keeps intent scanning fast and avoids wrapping long queries into a
// second visual system.
//  - `search_guide_*` / `search_typeahead_*` layouts → a typed-but-
//    below-threshold query shows suggestion rows, not the bare feed.
//  - `typeahead_autocomplete_suggestions_single_tab_phone` = 8 → the hook
//    caps suggestion lists at the same eight.
//
// Composition rules (AGENTS.md §4): flat canvas, hairline separators, one
// quiet section-label grammar. No cards, no fabricated artwork — a search
// landing is text intent, not a media surface.

interface Props {
  /** Live query text — non-empty shows the suggestion list instead of the
   *  recents/trending landing; at the live-search minimum the first row is
   *  the broad exact-query action (Design.md focused-search contract). */
  query: string;
  recentSearches: string[];
  trendingSearches: string[];
  suggestions: AutocompleteSuggestion[];
  /** True while the suggestion fetch for the current draft is in flight —
   *  the quiet pending line, never a spinner. */
  suggestionsLoading?: boolean;
  /** True when the rows came from the on-device catalogue rather than the
   *  backend ranking — the fallback is labelled, not passed off as live. */
  suggestionsAreLocal?: boolean;
  /** Opens a taxonomy route only when autocomplete supplies its real id. */
  onPickCategory?: (categoryId: string) => void;
  /** Picks any term shown on this surface — fills the field, commits the
   *  search and runs it (same end state as typing it and pressing submit). */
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
  suggestionsLoading = false,
  suggestionsAreLocal = false,
  onPickCategory,
  onPickTerm,
  onClearRecent }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('search');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const trimmedQuery = query.trim();
  const typing = trimmedQuery.length > 0;
  // The broad exact-query action exists only where a commit can land —
  // below the live-search minimum "Search for 'a'" would be a dead row.
  const showExactRow = trimmedQuery.length >= 2;
  // One quiet status line at the foot of the typed list: pending while the
  // fetch is in flight, the honest no-close-matches note when a committable
  // query yields nothing, and the on-device label whenever the rows are the
  // client catalogue rather than live ranking (Design.md: autocomplete
  // failure never blocks Search; local matches are labelled).
  const statusText = suggestionsLoading
    ? t('autocomplete.loading')
    : showExactRow && suggestions.length === 0
      ? t('typeahead.noCloseSuggestions')
      : suggestions.length > 0 && suggestionsAreLocal
        ? t('autocomplete.demo')
        : null;
  const pickTerm = (term: string) => {
    Keyboard.dismiss();
    onPickTerm(term);
  };
  const pickSuggestion = (suggestion: AutocompleteSuggestion) => {
    Keyboard.dismiss();
    if (suggestion.type === 'category' && suggestion.categoryId && onPickCategory) {
      onPickCategory(suggestion.categoryId);
      return;
    }
    onPickTerm(suggestion.query);
  };

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="always"
      showsVerticalScrollIndicator={false}
    >
      {typing ? (
        // Typed query — the flat suggestion list the contract puts directly
        // below the field: the broad `Search for "query"` action first,
        // then at most five ranked suggestions. Every row runs the real
        // term through the same commit path as the keyboard's submit, so
        // nothing on this surface is a dead affordance.
        <View>
          {showExactRow ? (
            <AnimatedPressable
              onPress={() => pickTerm(trimmedQuery)}
              accessibilityRole="button"
              accessibilityLabel={t('typeahead.searchFor', { query: trimmedQuery })}
              accessibilityHint={t('autocomplete.searchForHint')}
              style={styles.suggestionRow}
              activeOpacity={0.85}
              // Rows already declare the 44pt box; slop would only reach
              // into the neighbouring row's target.
              hitSlop={HitSlop.around(SearchLayout.suggestionRowHeight)}
            >
              <AppIcon
                concept="search"
                size={IconSize.sm}
                color="textPrimary"
                accessible={false}
              />
              <Text style={styles.suggestionText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('typeahead.searchFor', { query: trimmedQuery })}
              </Text>
            </AnimatedPressable>
          ) : null}
          {suggestions.map((suggestion, index) => (
            <AnimatedPressable
              key={`${suggestion.type}:${suggestion.categoryId ?? suggestion.query}`}
              onPress={() => pickSuggestion(suggestion)}
              accessibilityRole="button"
              accessibilityLabel={suggestion.type === 'category' && suggestion.categoryId && onPickCategory
                ? t('autocomplete.categoryA11y', { term: suggestion.query })
                : suggestion.query}
              accessibilityHint={suggestion.type === 'category' && suggestion.categoryId && onPickCategory
                ? undefined
                : t('autocomplete.fillAndSearchHint')}
              style={[
                styles.suggestionRow,
                (showExactRow || index > 0) && styles.suggestionRowBorder]}
              activeOpacity={0.85}
              hitSlop={HitSlop.around(SearchLayout.suggestionRowHeight)}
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
            </AnimatedPressable>
          ))}
          {statusText ? (
            <Text style={styles.statusText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {statusText}
            </Text>
          ) : null}
        </View>
      ) : (
        <>
          {recentSearches.length > 0 ? (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('sections.recentSearches')}
                </Text>
                <AnimatedPressable
                  onPress={onClearRecent}
                  accessibilityRole="button"
                  accessibilityLabel={t('autocomplete.clearRecentA11y')}
                  hitSlop={HitSlop.around(IconSize.sm)}
                  activeOpacity={0.6}
                >
                  <Text style={styles.clearAction} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {t('autocomplete.clearRecent')}
                  </Text>
                </AnimatedPressable>
              </View>
              {/* Recents use the same 44pt row rhythm as ranked suggestions.
                  A clock glyph identifies history without adding a card or
                  inventing image associations the search record doesn't own. */}
              <View>
                {recentSearches.map((term, index) => (
                  <AnimatedPressable
                    key={term}
                    onPress={() => pickTerm(term)}
                    accessibilityRole="button"
                    accessibilityLabel={t('autocomplete.recentA11y', { term })}
                    accessibilityHint={t('autocomplete.fillAndSearchHint')}
                    style={[styles.suggestionRow, index > 0 && styles.suggestionRowBorder]}
                    activeOpacity={0.85}
                    // Rows meet the minimum themselves; slop would overlap
                    // the adjacent history row.
                    hitSlop={HitSlop.around(SearchLayout.suggestionRowHeight)}
                  >
                    <AppIcon
                      concept="clock"
                      size={IconSize.sm}
                      color="textMuted"
                      accessible={false}
                    />
                    <Text style={styles.suggestionText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                      {term}
                    </Text>
                  </AnimatedPressable>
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
                  <AnimatedPressable
                    key={term}
                    onPress={() => pickTerm(term)}
                    accessibilityRole="button"
                    accessibilityLabel={t('autocomplete.trendingA11y', { term })}
                    accessibilityHint={t('autocomplete.fillAndSearchHint')}
                    style={[
                      styles.suggestionRow,
                      index > 0 && styles.suggestionRowBorder]}
                    activeOpacity={0.85}
                    hitSlop={HitSlop.around(SearchLayout.suggestionRowHeight)}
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
                  </AnimatedPressable>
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
      color: colors.textPrimary },
    // Quiet footnote under the typed list — pending, empty or local-source
    // honesty. Meta size, muted ink, aligned to the row text's left edge.
    statusText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      paddingTop: Space.sm,
      paddingBottom: Space.xs,
      // Aligns with the row text: icon width + the row's icon/text gap.
      paddingLeft: IconSize.sm + Space.sm } });
}
