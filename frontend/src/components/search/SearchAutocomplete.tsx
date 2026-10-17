import React, { useMemo, useCallback, useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useConnectivity } from '../../hooks/useConnectivity';
import { OfflineBanner } from '../../components/OfflineBanner';
import {
  Space,
  Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import {
  AUTOCOMPLETE_DEMO_MODE,
  fetchAutocompleteSuggestions,
  type AutocompleteSuggestion,
  type AutocompleteSuggestionType } from '../../services/searchAutocompleteApi';

// ---------------------------------------------------------------------------
// Icon mapping per suggestion type
// ---------------------------------------------------------------------------

const TYPE_ICON: Record<AutocompleteSuggestionType, keyof typeof Ionicons.glyphMap> = {
  category: 'grid-outline',
  brand: 'bag-handle-outline',
  style: 'shirt-outline',
  size: 'resize-outline',
  color: 'color-palette-outline',
  recent: 'time-outline' };

// ---------------------------------------------------------------------------
// Debounced backend autocomplete hook
// ---------------------------------------------------------------------------

/** Debounce delay for autocomplete API calls (ms). */
const AUTOCOMPLETE_DEBOUNCE_MS = 300;

interface UseAutocompleteSuggestionsResult {
  suggestions: AutocompleteSuggestion[];
  isLoading: boolean;
  isDemo: boolean;
  error: string | null;
}

/**
 * Debounced, stale-safe autocomplete fetcher. Calls the backend
 * `/search/autocomplete` endpoint 300ms after the query stops changing,
 * cancels in-flight results on unmount or new input, and falls back to the
 * client-side catalogue on error.
 *
 * When `enabled` is false (e.g. query too short or dropdown hidden) no
 * request is made and suggestions are cleared.
 */
function useAutocompleteSuggestions(
  query: string,
  enabled: boolean,
  userId?: string,
): UseAutocompleteSuggestionsResult {
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!enabled || trimmed.length < 2) {
      setSuggestions([]);
      setIsLoading(false);
      setIsDemo(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    const timer = setTimeout(() => {
      fetchAutocompleteSuggestions(trimmed, userId).then((result) => {
        if (cancelled) return;
        setSuggestions(result.suggestions);
        setIsDemo(result.isDemo);
        setError(result.error ?? null);
        setIsLoading(false);
      }).catch(() => {
        if (cancelled) return;
        setSuggestions([]);
        setIsLoading(false);
        setError('Failed to load suggestions');
      });
    }, AUTOCOMPLETE_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, enabled, userId]);

  return { suggestions, isLoading, isDemo, error };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export interface SearchAutocompleteProps {
  /**
   * Ranked autocomplete suggestions for the current query. When omitted,
   * the component fetches suggestions from the backend automatically with
   * 300ms debouncing.
   */
  suggestions?: AutocompleteSuggestion[];
  /** Real trending searches shown at the top (3–5). Pass only genuinely
   *  trend-ranked data — taxonomy categories belong in `categories`. */
  trending: string[];
  /** Popular taxonomy categories — rendered under their own honest label,
   *  never labelled as "trending". */
  categories?: string[];
  /** Recent searches shown when the input is empty and focused. */
  recent: string[];
  /** The raw query — used to highlight the matched portion and fetch suggestions. */
  query: string;
  /** Whether the dropdown is visible (focused + no explicit hide). */
  visible: boolean;
  /** Called when a suggestion or trending/recent term is tapped. */
  onSelect: (suggestion: AutocompleteSuggestion | { query: string; type: 'recent' | 'trending'; confidence: number; source: 'recent' | 'trending' }) => void;
  /** Called when the user clears recent searches. */
  onClearRecent?: () => void;
  /** Optional user id for recent-search enrichment in the fallback. */
  userId?: string;
}

/**
 * Search autocomplete dropdown.
 *
 * Renders below the search input. Shows trending searches at the top, recent
 * searches when available, and ranked suggestions for the current query with
 * the matched portion highlighted and a subtle confidence dot.
 *
 * Per AGENTS.md §11, a "Demo mode" indicator is shown while
 * `AUTOCOMPLETE_DEMO_MODE` is true so the user knows the ranking is
 * illustrative.
 */
export function SearchAutocomplete({
  suggestions: suggestionsProp,
  trending,
  categories = [],
  recent,
  query,
  visible,
  onSelect,
  onClearRecent,
  userId }: SearchAutocompleteProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // When no explicit suggestions are passed in, fetch from the backend with
  // 300ms debouncing. The hook handles loading, error, and client-side
  // fallback states internally.
  const isSelfFetching = suggestionsProp === undefined;
  const { suggestions: fetchedSuggestions, isLoading, isDemo: fetchedIsDemo } =
    useAutocompleteSuggestions(query, visible && isSelfFetching, userId);

  const suggestions = suggestionsProp ?? fetchedSuggestions;
  const isDemo = isSelfFetching ? fetchedIsDemo : AUTOCOMPLETE_DEMO_MODE;

  const handleSelect = useCallback(
    (s: Parameters<SearchAutocompleteProps['onSelect']>[0]) => {
      haptic.light();
      onSelect(s);
    },
    [haptic, onSelect],
  );

  // Build a flat list of renderable rows.
  type Row =
    | { kind: 'header'; text: string }
    | { kind: 'submit'; term: string }
    | { kind: 'trending'; term: string }
    | { kind: 'category'; term: string }
    | { kind: 'recent'; term: string }
    | { kind: 'clear' }
    | { kind: 'suggestion'; suggestion: AutocompleteSuggestion }
    | { kind: 'loading' }
    | { kind: 'demo' };

  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    const normalizedQuery = query.trim();
    if (normalizedQuery.length === 0) {
      if (recent.length > 0) {
        out.push({ kind: 'header', text: 'Recent' });
        for (const term of recent.slice(0, 4)) {
          out.push({ kind: 'recent', term });
        }
        if (onClearRecent) out.push({ kind: 'clear' });
      }
      if (trending.length > 0) {
        out.push({ kind: 'header', text: 'Trending' });
        for (const term of trending.slice(0, 5)) {
          out.push({ kind: 'trending', term });
        }
      }
      if (categories.length > 0) {
        out.push({ kind: 'header', text: 'Categories' });
        for (const term of categories.slice(0, 5)) {
          out.push({ kind: 'category', term });
        }
      }
    } else {
      // A typed query always yields an actionable row ("Search for X") so the
      // dropdown can never render as a blank surface — even when the backend
      // returns zero suggestions or is unreachable.
      out.push({ kind: 'submit', term: normalizedQuery });
      for (const suggestion of suggestions.slice(0, 5)) {
        out.push({ kind: 'suggestion', suggestion });
      }
    }
    if (isSelfFetching && isLoading && suggestions.length === 0) {
      out.push({ kind: 'loading' });
    }
    if (isDemo) {
      out.push({ kind: 'demo' });
    }
    return out;
  }, [trending, categories, recent, suggestions, onClearRecent, query, isSelfFetching, isLoading, isDemo]);

  const hasContent = rows.some(
    (r) =>
      r.kind === 'trending' ||
      r.kind === 'category' ||
      r.kind === 'recent' ||
      r.kind === 'submit' ||
      r.kind === 'suggestion' ||
      r.kind === 'loading',
  );
  if (!visible) return null;
  if (!hasContent && !isDemo) return null;

  const renderItem = ({ item }: { item: Row }) => {
    switch (item.kind) {
      case 'header':
        return <Text style={styles.sectionHeader}>{item.text}</Text>;
      case 'submit':
        return (
          <Pressable
            style={styles.row}
            onPress={() =>
              handleSelect({
                query: item.term,
                type: 'recent',
                confidence: 1,
                source: 'recent' })
            }
            accessibilityRole="button"
            accessibilityLabel={`Search for ${item.term}`}
            accessibilityHint="Runs the search"
          >
            <Ionicons name="search-outline" size={18} color={colors.textPrimary} style={styles.rowIcon} />
            <Text style={styles.rowText} numberOfLines={1}>
              {item.term}
            </Text>
            <Ionicons name="arrow-up-outline" size={16} color={colors.textMuted} style={{ transform: [{ rotate: '45deg' }] }} />
          </Pressable>
        );
      case 'trending':
        return (
          <Pressable
            style={styles.row}
            onPress={() =>
              handleSelect({
                query: item.term,
                type: 'trending',
                confidence: 0.8,
                source: 'trending' })
            }
            accessibilityRole="button"
            accessibilityLabel={`Search trending: ${item.term}`}
            accessibilityHint="Fills the search box and searches"
          >
            <Ionicons name="trending-up" size={18} color={colors.successText} style={styles.rowIcon} />
            <Text style={styles.rowText} numberOfLines={1}>
              {item.term}
            </Text>
          </Pressable>
        );
      case 'category':
        return (
          <Pressable
            style={styles.row}
            onPress={() =>
              handleSelect({
                query: item.term,
                type: 'trending',
                confidence: 0.5,
                source: 'trending' })
            }
            accessibilityRole="button"
            accessibilityLabel={`Browse category: ${item.term}`}
          >
            <Ionicons name="grid-outline" size={18} color={colors.textMuted} style={styles.rowIcon} />
            <Text style={styles.rowText} numberOfLines={1}>
              {item.term}
            </Text>
          </Pressable>
        );
      case 'recent':
        return (
          <Pressable
            style={styles.row}
            onPress={() =>
              handleSelect({
                query: item.term,
                type: 'recent',
                confidence: 0.6,
                source: 'recent' })
            }
            accessibilityRole="button"
            accessibilityLabel={`Search recent: ${item.term}`}
            accessibilityHint="Fills the search box and searches"
          >
            <Ionicons name="time-outline" size={18} color={colors.textMuted} style={styles.rowIcon} />
            <Text style={styles.rowText} numberOfLines={1}>
              {item.term}
            </Text>
          </Pressable>
        );
      case 'clear':
        return (
          <Pressable
            style={styles.clearRow}
            onPress={onClearRecent}
            accessibilityRole="button"
            accessibilityLabel="Clear recent searches"
          >
            <Ionicons name="close-circle" size={14} color={colors.textMuted} style={styles.rowIcon} />
            <Text style={styles.clearText}>Clear recent</Text>
          </Pressable>
        );
      case 'suggestion':
        return (
          <SuggestionRow
            suggestion={item.suggestion}
            query={query}
            colors={colors}
            styles={styles}
            onPress={() => handleSelect(item.suggestion)}
          />
        );
      case 'demo':
        return (
          <View style={styles.demoRow}>
            <Ionicons
              name="information-circle-outline"
              size={12}
              color={colors.textMuted}
              style={styles.demoIcon}
            />
            <Text style={styles.demoText}>
              Demo mode — autocomplete rankings are illustrative.
            </Text>
          </View>
        );
      case 'loading':
        return (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.textMuted} />
            <Text style={styles.loadingText}>Searching suggestions…</Text>
          </View>
        );
      default:
        return null;
    }
  };

  const keyExtractor = (item: Row, index: number) => {
    switch (item.kind) {
      case 'header':
        return `header_${index}`;
      case 'submit':
        return `submit_${item.term}`;
      case 'trending':
        return `trending_${item.term}`;
      case 'category':
        return `category_${item.term}`;
      case 'recent':
        return `recent_${item.term}`;
      case 'clear':
        return 'clear';
      case 'suggestion':
        return `suggestion_${item.suggestion.query}_${item.suggestion.type}`;
      case 'loading':
        return 'loading';
      case 'demo':
        return 'demo';
      default:
        return `row_${index}`;
    }
  };

  return (
    <View style={styles.container}>
      {isOffline ? <OfflineBanner compact /> : null}
      {/* Rows are bounded (≤ ~15: 4 recent + clear + 5 trending + 5 categories
          + 5 suggestions + headers) and non-scrolling, so a plain map is more
          reliable than FlashList — which can collapse to zero height inside
          an unbounded dropdown container and render an invisible blank. */}
      <View style={styles.listContent}>
        {rows.map((item, index) => (
          <React.Fragment key={keyExtractor(item, index)}>
            {renderItem({ item })}
          </React.Fragment>
        ))}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Suggestion row — matched text is the only ranking chrome users need.
// ---------------------------------------------------------------------------

interface SuggestionRowProps {
  suggestion: AutocompleteSuggestion;
  query: string;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onPress: () => void;
}

const SuggestionRow = React.memo(function SuggestionRow({
  suggestion,
  query,
  colors,
  styles,
  onPress }: SuggestionRowProps) {
  const iconName = TYPE_ICON[suggestion.type] ?? 'search-outline';
  const { before, match, after } = splitMatch(suggestion.query, query);

  return (
    <Pressable
      style={styles.row}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Search for ${suggestion.query}`}
      accessibilityHint="Fills the search box and searches"
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <Ionicons name={iconName} size={18} color={colors.textMuted} style={styles.rowIcon} />
      <Text style={styles.rowText} numberOfLines={1}>
        {before ? <Text style={styles.rowTextBase}>{before}</Text> : null}
        {match ? (
          <Text style={[styles.rowTextBase, styles.rowTextMatch]}>{match}</Text>
        ) : null}
        {after ? <Text style={styles.rowTextBase}>{after}</Text> : null}
      </Text>
    </Pressable>
  );
});

function splitMatch(term: string, query: string): {
  before: string;
  match: string;
  after: string;
} {
  if (!query) return { before: '', match: '', after: term };
  const lowerTerm = term.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const idx = lowerTerm.indexOf(lowerQuery);
  if (idx < 0) return { before: '', match: '', after: term };
  return {
    before: term.slice(0, idx),
    match: term.slice(idx, idx + query.length),
    after: term.slice(idx + query.length) };
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      backgroundColor: 'transparent',
      marginBottom: Space.sm },
    listContent: {
      paddingVertical: Space.xs },
    sectionHeader: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.xs },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 44,
      paddingHorizontal: Space.md,
      paddingVertical: 10,
      gap: Space.sm },
    rowIcon: {
      marginRight: Space.xxs },
    rowText: {
      flex: 1,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary },
    rowTextBase: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary },
    rowTextMatch: {
      fontFamily: Typography.family.semibold,
      color: colors.brand },
    clearRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      gap: Space.xs },
    clearText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: 0.15 },
    demoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      marginTop: Space.xs,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
      gap: Space.xs },
    demoIcon: {
      marginRight: Space.xxs },
    demoText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: 0.15 },
    loadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      gap: Space.sm },
    loadingText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textMuted } });
}
