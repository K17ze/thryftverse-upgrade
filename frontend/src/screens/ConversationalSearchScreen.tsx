/**
 * ConversationalSearchScreen — flagship natural-language search surface.
 *
 * Per AGENTS.md §11 (Truthful UI): this screen is honest about what the
 * backend actually is. `POST /search/conversational` uses a deterministic
 * keyword parser — NOT an LLM. Extracted filters are labelled "matched
 * keywords", never "AI inference". When the API is unreachable the service
 * falls back to identical client-side keyword matching; only then is the
 * disclosure line shown (driven by the real `isDemo` flag on each message,
 * not a compile-time `__DEV__` assumption).
 *
 * Per AGENTS.md §4 (Push to Maximum Quality):
 *  - FlagshipScreen + FlagshipHeader; flat canvas, hairline separators
 *  - Two non-avatar radii: Radius.lg (bubbles/field) + Radius.full (chips)
 *  - AppIcon + IconSize only — no raw Ionicons
 *  - useAppTheme() for all colours
 *
 * Per AGENTS.md §14 (State Completeness): loading skeleton, populated,
 * empty, error + retry, and offline states are all designed.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  ActivityIndicator } from 'react-native';
import { FlashList, ListRenderItem, FlashListRef } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { Radius, Space, Control, Stroke, HitSlop, FontFamily } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { IconSize } from '../theme/iconTokens';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import { TypingIndicator } from '../components/chat/TypingIndicator';
import { AITrustSignal, type AIConfidence } from '../components/ai/AITrustSignal';
import { OfflineBanner } from '../components/OfflineBanner';
import {
  FlagshipScreen,
  FlagshipHeader,
  SkeletonBlock } from '../components/flagship';
import { useConnectivity } from '../hooks/useConnectivity';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import type { BrowseFilterState } from '../store/useStore';
import { RootStackParamList } from '../navigation/types';
import {
  ChatMessage,
  SearchConversation,
  SearchFilters,
  SearchSuggestion,
  continueConversation,
  fetchSuggestions,
  startConversation } from '../services/conversationalSearchApi';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'ConversationalSearch'>;

/** A row in the FlashList — either a real chat message or the typing indicator. */
type ConversationRow =
  | { kind: 'message'; message: ChatMessage }
  | { kind: 'typing' };

/**
 * The Browse handoff contract — what "View results" carries. The updates are
 * exactly the fields BrowseFilterState owns; the query text is what Browse's
 * search runs. Colours, styles and `sustainableOnly` have no Browse filter
 * slot, so they never enter `updates` — styles ride the query only when they
 * are the sole descriptive signal (the composition below). Exported for the
 * handoff contract tests: the chip row, the confidence count and the
 * affordance gate all read this mapping, so it is the single source of what
 * the handoff can act on.
 */
export function browseHandoffFromFilters(filters: SearchFilters): {
  updates: Partial<BrowseFilterState>;
  queryText: string;
} {
  const updates: Partial<BrowseFilterState> = {};
  if (filters.brands?.length) updates.brands = filters.brands;
  if (filters.sizes?.length) updates.sizes = filters.sizes;
  // The parser maps condition keywords onto the ListingCondition union
  // (CONDITION_MAP in the service), so the first value is a valid browse
  // condition — a targeted cast, not an `any` escape.
  const condition = filters.conditions?.[0];
  if (condition) updates.condition = condition as BrowseFilterState['condition'];
  // The price chip promises a bound — Browse must open with that bound
  // applied, or the displayed filter is a scope the destination ignores.
  if (filters.priceRange?.min !== undefined) updates.priceMin = filters.priceRange.min;
  if (filters.priceRange?.max !== undefined) updates.priceMax = filters.priceRange.max;
  // Use the first category as the search query so Browse's text filter
  // catches category-relevant listings. `||` not `??`: an empty array
  // joins to '' (not nullish), which must still fall through to brands
  // and styles rather than committing an empty query.
  const queryText =
    filters.categories?.join(' ') ||
    filters.brands?.join(' ') ||
    filters.styles?.join(' ') ||
    '';
  if (queryText) updates.query = queryText;
  return { updates, queryText };
}

export default function ConversationalSearchScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const { isOffline } = useConnectivity();
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation('conversationalSearch');

  // ── Local state ──
  const [input, setInput] = useState('');
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(true);
  const [conversation, setConversation] = useState<SearchConversation | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The exact query whose send failed — the retry identity. Re-issuing this
  // text (not a guess from the transcript) is what makes Retry a real action
  // even when the opening query failed and no conversation exists yet.
  const [failedQuery, setFailedQuery] = useState<string | null>(null);
  const listRef = useRef<FlashListRef<ConversationRow>>(null);
  const inputRef = useRef<TextInput>(null);

  // ── Load suggested starting queries on mount ──
  useEffect(() => {
    let cancelled = false;
    setSuggestionsLoading(true);
    fetchSuggestions()
      .then((result) => {
        if (cancelled) return;
        setSuggestions(result);
      })
      .catch(() => {
        if (cancelled) return;
        // Non-fatal — the empty state still works without suggestions.
      })
      .finally(() => {
        if (!cancelled) setSuggestionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ── Honest demo disclosure ──
  // Shown only when the conversation actually contains locally generated
  // (fallback) messages — i.e. the API was unreachable and the service
  // flagged its response `isDemo`. Never shown on compile-time __DEV__ alone.
  const demoActive = useMemo(
    () => conversation?.messages.some((m) => m.isDemo) ?? false,
    [conversation],
  );

  // ── Build the FlashList rows (messages + optional typing indicator) ──
  const rows: ConversationRow[] = useMemo(() => {
    if (!conversation) return [];
    const messageRows: ConversationRow[] = conversation.messages.map((m) => ({
      kind: 'message' as const,
      message: m }));
    if (isProcessing) {
      messageRows.push({ kind: 'typing' });
    }
    return messageRows;
  }, [conversation, isProcessing]);

  // ── Scroll to bottom when new rows arrive ──
  useEffect(() => {
    if (rows.length > 0) {
      const t = setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: !reducedMotion });
      }, 80);
      return () => clearTimeout(t);
    }
  }, [rows.length, reducedMotion]);

  // ── Send a query ──
  const sendQuery = useCallback(
    async (query: string) => {
      const trimmed = query.trim();
      if (!trimmed || isProcessing) return;
      if (isOffline) {
        setError(t('error.offline'));
        return;
      }

      setInput('');
      setError(null);
      setFailedQuery(null);
      setIsProcessing(true);

      try {
        if (!conversation) {
          const conv = await startConversation(trimmed);
          setConversation(conv);
        } else {
          try {
            await continueConversation(conversation.id, trimmed);
            // Re-read the conversation from the in-memory store by re-creating
            // a shallow copy so React detects the change. The service mutates
            // the stored conversation's messages array in place.
            setConversation({ ...conversation, messages: [...conversation.messages] });
          } catch {
            // The service's only rejection is a lost in-memory session
            // (module reload). Retrying the same dead id can never land, so
            // recovery restarts the session with the exact failed query —
            // a real answer, not an error loop.
            const conv = await startConversation(trimmed);
            setConversation(conv);
          }
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : t('error.generic'));
        setFailedQuery(trimmed);
        // Return the draft to the composer so the query is never lost —
        // the person can edit it or send it again without retyping.
        setInput(trimmed);
      } finally {
        setIsProcessing(false);
      }
    },
    [conversation, isProcessing, isOffline, t],
  );

  // ── Retry the exact failed query ──
  const handleRetry = useCallback(() => {
    if (failedQuery) void sendQuery(failedQuery);
  }, [failedQuery, sendQuery]);

  // ── Navigate to Browse with extracted filters applied ──
  const handleViewResults = useCallback(
    (filters: SearchFilters) => {
      const { updates, queryText } = browseHandoffFromFilters(filters);
      navigation.navigate('Browse', {
        categoryId: 'search',
        title: t('browseTitle'),
        searchQuery: queryText || undefined,
        initialFilters: updates,
      });
    },
    [navigation, t],
  );

  // ── Render a filter chip inside an assistant message ──
  const renderFilterChip = useCallback(
    (label: string, key: string) => (
      <View
        key={key}
        style={[localStyles.filterChip, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
      >
        <Text
          style={[localStyles.filterChipText, { color: colors.textSecondary }]}
          accessibilityRole="text"
        >
          {label}
        </Text>
      </View>
    ),
    [colors.surfaceAlt, colors.border, colors.textSecondary],
  );

  // ── The parse disclosure — every dimension the parser matched ──
  // One table feeds three readers: the chip row (the `actable` subset — the
  // handoff's filter preview), the confidence count, and the trust
  // citation. Colours and styles are `actable: false` because Browse's
  // filter contract (BrowseFilterState) has no colour or style slot — a
  // chip for them would promise a refinement "View results" cannot keep
  // (AGENTS.md §11). They stay in the table so the assistant's summary and
  // the trust signal still disclose what was understood; the parser itself
  // is unchanged and the backend keeps parsing them.
  const buildMatchedDimensions = useCallback(
    (filters: SearchFilters): { label: string; key: string; actable: boolean }[] => {
      const dimensions: { label: string; key: string; actable: boolean }[] = [];
      if (filters.brands?.length) {
        dimensions.push({ label: t('filters.brand', { value: filters.brands.join(', ') }), key: 'brand', actable: true });
      }
      if (filters.categories?.length) {
        dimensions.push({ label: t('filters.category', { value: filters.categories.join(', ') }), key: 'cat', actable: true });
      }
      if (filters.sizes?.length) {
        dimensions.push({ label: t('filters.size', { value: filters.sizes.join(', ') }), key: 'size', actable: true });
      }
      if (filters.conditions?.length) {
        dimensions.push({ label: t('filters.condition', { value: filters.conditions.join(', ') }), key: 'cond', actable: true });
      }
      if (filters.colors?.length) {
        dimensions.push({ label: t('filters.colour', { value: filters.colors.join(', ') }), key: 'colour', actable: false });
      }
      if (filters.styles?.length) {
        dimensions.push({ label: t('filters.style', { value: filters.styles.join(', ') }), key: 'style', actable: false });
      }
      if (filters.priceRange) {
        const { min, max } = filters.priceRange;
        let priceLabel = t('filters.priceLabel');
        const fiat = { displayMode: 'fiat' as const };
        if (min !== undefined && max !== undefined) priceLabel += `${formatFromFiat(min, 'GBP', fiat)}–${formatFromFiat(max, 'GBP', fiat)}`;
        else if (max !== undefined) priceLabel += t('filters.priceUnder', { value: formatFromFiat(max, 'GBP', fiat) });
        else if (min !== undefined) priceLabel += t('filters.priceOver', { value: formatFromFiat(min, 'GBP', fiat) });
        dimensions.push({ label: priceLabel, key: 'price', actable: true });
      }
      return dimensions;
    },
    [formatFromFiat, t],
  );

  // ── Render an assistant message bubble ──
  const renderAssistantMessage = useCallback(
    (message: ChatMessage) => {
      const dimensions = message.filterResults ? buildMatchedDimensions(message.filterResults) : [];
      // The chips are the handoff's filter preview — only the dimensions the
      // Browse handoff carries. Confidence and the trust citation describe
      // the full parse (what was understood), not just the actable subset,
      // so a colour-only parse still reads as "matched" in the disclosure
      // while offering no filter it cannot apply.
      const chips = dimensions.filter((dimension) => dimension.actable);
      const handoff = message.filterResults ? browseHandoffFromFilters(message.filterResults) : null;
      // View results appears when the handoff carries something Browse can
      // act on — an applied filter or a query to run. A parse with only
      // unactable dimensions and no query (colour alone) gets no button:
      // the old gate offered one that handed off nothing.
      const canHandOff = handoff !== null && Object.keys(handoff.updates).length > 0;
      // Confidence is derived from the number of matched dimensions (honest
      // heuristic — the service uses deterministic keyword matching, not an
      // LLM). 3+ matches = high, 1–2 = medium, 0 = low.
      const matchedCount = dimensions.length;
      const confidence: AIConfidence =
        matchedCount >= 3 ? 'high' : matchedCount >= 1 ? 'medium' : 'low';
      const matchedSource =
        matchedCount > 0
          ? t('trust.matchedKeywords', { keywords: dimensions.map((dimension) => dimension.label).join(', ') })
          : t('trust.noMatch');
      return (
        <View
          style={[localStyles.bubbleAssistant, { backgroundColor: colors.surface }]}
          accessibilityLiveRegion="polite"
        >
          <Text
            style={[localStyles.bubbleText, { color: colors.textPrimary }]}
            accessibilityRole="text"
          >
            {message.content}
          </Text>

          {/* Trust signal — confidence + matched-keyword source. isDemo is
              the per-message flag from the service, not a build constant. */}
          <AITrustSignal
            confidence={confidence}
            source={matchedSource}
            isDemo={message.isDemo}
            style={localStyles.trustSignal}
          />

          {/* Matched-keyword filter chips */}
          {chips.length > 0 && (
            <View style={localStyles.filterChipRow}>
              <Text
                style={[localStyles.matchedKeywordsLabel, { color: colors.textMuted }]}
                accessibilityRole="text"
              >
                {t('matched.label')}
              </Text>
              <View style={localStyles.filterChipWrap}>
                {chips.map((chip) => renderFilterChip(chip.label, chip.key))}
              </View>
            </View>
          )}

          {/* View results + refinement suggestions */}
          {canHandOff && message.filterResults && (
            <View style={localStyles.actionsRow}>
              <AnimatedPressable
                style={[
                  localStyles.viewResultsBtn,
                  { backgroundColor: colors.brand },
                ]}
                onPress={() => handleViewResults(message.filterResults!)}
                activeOpacity={0.85}
                hapticFeedback="light"
                accessibilityLabel={t('actions.viewResults')}
                accessibilityHint={t('search.browseResultsHint')}
                accessibilityRole="button"
              >
                <Text
                  style={[localStyles.viewResultsText, { color: colors.textInverse }]}
                  accessibilityRole="text"
                >
                  {t('actions.viewResults')}
                </Text>
                <AppIcon name="arrow-forward" size={IconSize.sm} color={colors.textInverse} accessible={false} />
              </AnimatedPressable>
            </View>
          )}

          {/* Refinement suggestions */}
          {message.suggestions && message.suggestions.length > 0 && (
            <View style={localStyles.refineWrap}>
              <Text
                style={[localStyles.refineLabel, { color: colors.textMuted }]}
                accessibilityRole="text"
              >
                {t('actions.refine')}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={localStyles.refineScroll}
              >
                {message.suggestions.map((suggestion) => (
                  <AnimatedPressable
                    key={suggestion}
                    style={[
                      localStyles.refineChip,
                      { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                    ]}
                    onPress={() => sendQuery(suggestion)}
                    activeOpacity={0.8}
                    hapticFeedback="light"
                    disabled={isProcessing}
                    hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                    accessibilityLabel={t('search.refine', { suggestion })}
                    accessibilityHint={t('search.refineHint')}
                    accessibilityRole="button"
                  >
                    <Text
                      style={[localStyles.refineChipText, { color: colors.textPrimary }]}
                      accessibilityRole="text"
                    >
                      {suggestion}
                    </Text>
                  </AnimatedPressable>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
      );
    },
    [
      colors.surface,
      colors.textPrimary,
      colors.textMuted,
      colors.textInverse,
      colors.brand,
      colors.surfaceAlt,
      colors.border,
      buildMatchedDimensions,
      renderFilterChip,
      handleViewResults,
      sendQuery,
      isProcessing,
      t,
    ],
  );

  // ── Render a user message bubble ──
  const renderUserMessage = useCallback(
    (message: ChatMessage) => (
      <View style={localStyles.userBubbleCol}>
        <View style={[localStyles.bubbleUser, { backgroundColor: colors.brand }]}>
          <Text
            style={[localStyles.bubbleText, { color: colors.textInverse }]}
            accessibilityRole="text"
          >
            {message.content}
          </Text>
        </View>
      </View>
    ),
    [colors.brand, colors.textInverse],
  );

  // ── FlashList row renderer ──
  const renderRow: ListRenderItem<ConversationRow> = useCallback(
    ({ item }) => {
      if (item.kind === 'typing') {
        return (
          <View
            style={localStyles.typingRow}
            accessibilityRole="progressbar"
            accessibilityLabel={t('messaging:conversation.typingIndicator')}
            accessibilityState={{ busy: true }}
          >
            <View style={[localStyles.bubbleAssistant, { backgroundColor: colors.surface }]}>
              <TypingIndicator dotColor={colors.textMuted} />
            </View>
          </View>
        );
      }
      const message = item.message;
      if (message.role === 'user') {
        return (
          <View style={localStyles.messageRow}>
            {renderUserMessage(message)}
          </View>
        );
      }
      return (
        <View style={localStyles.messageRow}>
          {renderAssistantMessage(message)}
        </View>
      );
    },
    [colors.surface, colors.textMuted, renderUserMessage, renderAssistantMessage, t],
  );

  // ── Empty / first-viewport state ──
  const renderEmptyState = () => (
    <View style={localStyles.emptyStateWrap}>
      <View style={localStyles.greetingWrap}>
        <Text
          style={[localStyles.greetingTitle, { color: colors.textPrimary }]}
          accessibilityRole="header"
        >
          {t('empty.greetingTitle')}
        </Text>
        <Text
          style={[localStyles.greetingSubtitle, { color: colors.textSecondary }]}
          accessibilityRole="text"
        >
          {t('empty.greetingSubtitle')}
        </Text>
      </View>

      {/* Suggested query chips — skeleton blocks while loading so the
          first-viewport geometry does not shift when they resolve. */}
      <View style={localStyles.suggestionsSection}>
        <Text
          style={[localStyles.suggestionsLabel, { color: colors.textMuted }]}
          accessibilityRole="text"
        >
          {t('empty.suggestionsLabel')}
        </Text>
        {suggestionsLoading ? (
          <View style={localStyles.suggestionSkeletonRow}>
            {[120, 168, 140].map((w) => (
              <SkeletonBlock key={w} width={w} height={Control.row} radius={Radius.full} />
            ))}
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={localStyles.suggestionScroll}
          >
            {suggestions.map((suggestion) => (
              <AnimatedPressable
                key={suggestion.id}
                style={[
                  localStyles.suggestionChip,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
                onPress={() => sendQuery(suggestion.query)}
                activeOpacity={0.8}
                hapticFeedback="light"
                disabled={isProcessing}
                accessibilityLabel={t('search.searchFor', { suggestion: suggestion.label })}
                accessibilityHint={t('search.startQueryHint')}
                accessibilityRole="button"
              >
                <Text
                  style={[localStyles.suggestionChipText, { color: colors.textPrimary }]}
                  accessibilityRole="text"
                >
                  {suggestion.label}
                </Text>
              </AnimatedPressable>
            ))}
          </ScrollView>
        )}
      </View>
    </View>
  );

  const showEmptyState = !conversation && !isProcessing;
  const canSend = input.trim().length > 0 && !isProcessing && !isOffline;

  // ── Composer (sticky footer) ──
  // A failed send surfaces as a quiet strip above the field — the same
  // grammar as the discovery failed-page retry row (meta copy, brand text
  // action) — while the transcript or the starting suggestions stay on
  // screen. Replacing the whole conversation with an error page threw away
  // the context the person was refining, and the old Retry did nothing when
  // the opening query failed before a conversation existed.
  const composer = (
    <View style={{ paddingBottom: insets.bottom }}>
      {error ? (
        <View style={localStyles.errorStrip} accessibilityLiveRegion="polite">
          <Text
            style={[localStyles.errorStripText, { color: colors.textSecondary }]}
            numberOfLines={2}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {error}
          </Text>
          {/* Retry only when there is a failed query to re-issue. The
              offline error has no send to retry — its recovery is
              reconnecting, which the offline banner already states. */}
          {failedQuery ? (
            <AnimatedPressable
              onPress={handleRetry}
              accessibilityRole="button"
              accessibilityLabel={t('error.retry')}
              hitSlop={HitSlop.around(IconSize.compact)}
              activeOpacity={0.6}
            >
              <Text
                style={[localStyles.errorStripRetry, { color: colors.brand }]}
                maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
              >
                {t('error.retry')}
              </Text>
            </AnimatedPressable>
          ) : null}
        </View>
      ) : null}
      <View style={localStyles.inputBar}>
        <View
          style={[
            localStyles.inputShell,
            { backgroundColor: colors.input, borderColor: colors.border },
          ]}
        >
          <TextInput
            ref={inputRef}
            style={[localStyles.input, { color: colors.inputText }]}
            placeholder={t('input.placeholder')}
            placeholderTextColor={colors.textMuted}
            value={input}
            onChangeText={setInput}
            onSubmitEditing={() => void sendQuery(input)}
            returnKeyType="send"
            autoCapitalize="none"
            autoCorrect
            editable={!isProcessing && !isOffline}
            accessibilityLabel={t('search.queryInput')}
            accessibilityHint={t('search.queryInputHint')}
            accessibilityRole="search"
          />
        </View>
        <AnimatedPressable
          style={[
            localStyles.sendBtn,
            { backgroundColor: canSend ? colors.brand : colors.surfaceAlt },
          ]}
          onPress={() => void sendQuery(input)}
          disabled={!canSend}
          activeOpacity={0.85}
          hapticFeedback="light"
          accessibilityLabel={t('search.sendQuery')}
          accessibilityHint={t('search.sendQueryHint')}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSend, busy: isProcessing }}
        >
          {isProcessing ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <AppIcon
              name="arrow-up"
              size={IconSize.md}
              color={canSend ? colors.textInverse : colors.textMuted}
              accessible={false}
            />
          )}
        </AnimatedPressable>
      </View>
    </View>
  );

  return (
    <FlagshipScreen
      testID="conversational-search-screen"
      scrollEnabled={false}
      keyboardAvoiding
      contentStyle={localStyles.content}
      stickyFooter={composer}
      header={
        <FlagshipHeader
          title={t('header.title')}
          backIcon="arrow-back"
          onBack={() => navigation.goBack()}
        />
      }
    >
      {/* ── Offline banner ── */}
      {isOffline && <OfflineBanner message={t('offline.banner')} />}

      {/* ── Demo disclosure — only when the service actually fell back to
          local keyword matching (truthful UI per AGENTS.md §11) ── */}
      {demoActive && (
        <View
          style={[
            localStyles.demoBanner,
            { backgroundColor: colors.surfaceAlt, borderBottomColor: colors.borderSubtle },
          ]}
        >
          <AppIcon name="info" size={IconSize.xs} color="textMuted" accessible={false} />
          <Text
            style={[localStyles.demoBannerText, { color: colors.textMuted }]}
            accessibilityRole="text"
          >
            {t('demo.banner')}
          </Text>
        </View>
      )}

      {/* ── Conversation / empty ── */}
      {showEmptyState ? (
        renderEmptyState()
      ) : (
        <FlashList
          ref={listRef}
          data={rows}
          renderItem={renderRow}
          keyExtractor={(item) =>
            item.kind === 'typing' ? 'typing-indicator' : item.message.id
          }
          contentContainerStyle={localStyles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        />
      )}
    </FlagshipScreen>
  );
}

// ---------------------------------------------------------------------------
// Styles — design tokens only, no hardcoded values.
// Radii: two non-avatar sizes — Radius.lg (12) for bubbles/field, Radius.full
// for chips/buttons. Type: three sizes in the first viewport (title, body,
// caption).
// ---------------------------------------------------------------------------
const localStyles = StyleSheet.create({
  content: {
    flex: 1,
    paddingHorizontal: 0,
    paddingTop: 0 },

  // Demo disclosure banner
  demoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth },
  demoBannerText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },

  // List
  listContent: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.md },
  messageRow: {
    marginVertical: Space.xs },

  // User bubble (right-aligned, brand-tinted)
  userBubbleCol: {
    flexDirection: 'row',
    justifyContent: 'flex-end' },
  bubbleUser: {
    maxWidth: '82%',
    borderRadius: Radius.lg,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus },

  // Assistant bubble (left-aligned, surface)
  bubbleAssistant: {
    maxWidth: '88%',
    borderRadius: Radius.lg,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    alignSelf: 'flex-start' },
  bubbleText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  trustSignal: {
    marginTop: Space.sm },

  // Filter chips inside assistant message
  filterChipRow: {
    marginTop: Space.sm },
  matchedKeywordsLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginBottom: Space.xs },
  filterChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.xs },
  filterChip: {
    borderRadius: Radius.full,
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xs + 1,
    borderWidth: StyleSheet.hairlineWidth },
  filterChipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },

  // Actions row (View results)
  actionsRow: {
    marginTop: Space.sm },
  viewResultsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    borderRadius: Radius.full,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md,
    minHeight: Control.row },
  viewResultsText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },

  // Refinement suggestions
  refineWrap: {
    marginTop: Space.md },
  refineLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginBottom: Space.xs },
  refineScroll: {
    gap: Space.xs,
    paddingRight: Space.md },
  refineChip: {
    borderRadius: Radius.full,
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xs + 1,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: Control.chrome,
    alignItems: 'center',
    justifyContent: 'center' },
  refineChipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },

  // Typing indicator row
  typingRow: {
    marginVertical: Space.xs },

  // Empty / first-viewport state
  emptyStateWrap: {
    flex: 1,
    paddingHorizontal: Space.md,
    paddingTop: Space.xl },
  greetingWrap: {
    alignItems: 'flex-start' },
  greetingTitle: {
    fontSize: TypographyV2.screenTitle.size,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    letterSpacing: TypographyV2.screenTitle.letterSpacing },
  greetingSubtitle: {
    marginTop: Space.xs,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  suggestionsSection: {
    marginTop: Space.xl },
  suggestionsLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginBottom: Space.sm },
  suggestionSkeletonRow: {
    flexDirection: 'row',
    gap: Space.sm },
  suggestionScroll: {
    gap: Space.sm,
    paddingRight: Space.md },
  suggestionChip: {
    borderRadius: Radius.full,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  suggestionChipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },

  // Failed-send strip — meta copy + brand text action above the field, the
  // discovery failed-page retry grammar. The footer wrapper's own hairline
  // owns separation from the content and its gutter owns the horizontal
  // inset, so the strip adds no second border and no padding of its own.
  errorStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingBottom: Space.sm },
  errorStripText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  errorStripRetry: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing },

  // Input bar (inside the FlagshipScreen sticky footer — hairline border
  // comes from the footer wrapper)
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Space.sm },
  inputShell: {
    flex: 1,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
    paddingHorizontal: Space.md,
    justifyContent: 'center',
    minHeight: Space.xxl },
  input: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    paddingVertical: Space.sm },
  sendBtn: {
    width: Space.xxl,
    height: Space.xxl,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' } });
