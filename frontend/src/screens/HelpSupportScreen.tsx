import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Linking, ScrollView, ActivityIndicator } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { SettingsSection } from '../components/settings/SettingsSection';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { SettingsRow } from '../components/settings/SettingsRow';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import { AppInput } from '../components/ui/AppInput';
import { ChromeGeometry, Space, Radius, Stroke, Control, FontFamily, PressScale, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import {
  type SupportConversation,
  type SupportCase,
  type SupportKnowledgeSearchResult,
  type SupportEntryContext,
  type CaseOperationalState,
  type ConversationOwnershipState } from '../contracts/support';
import {
  getSupportBootstrap,
  createSupportConversation,
  searchSupportKnowledge,
  requestSupportHandoff } from '../services/supportConversationApi';
import { IconSize } from '../theme/iconTokens';

type Props = NativeStackScreenProps<RootStackParamList, 'HelpSupport'>;

// ── Case operational state → translation key ──
const CASE_STATE_KEY: Record<CaseOperationalState, string> = {
  new: 'state.new',
  triaged: 'state.triaged',
  awaiting_customer: 'state.awaitingCustomerShort',
  queued: 'state.queued',
  in_review: 'state.inReviewShort',
  awaiting_external: 'state.awaitingExternalShort',
  resolved: 'state.resolved',
  closed: 'state.closed' };

// ── Conversation ownership state → translation key ──
const CONVERSATION_STATE_KEY: Record<ConversationOwnershipState, string> = {
  ai_active: 'conversationState.aiActive',
  human_queued: 'conversationState.humanQueued',
  human_active: 'conversationState.humanActive',
  awaiting_customer: 'conversationState.awaitingCustomer',
  resolved: 'conversationState.resolved',
  closed: 'conversationState.closed' };

// ── Category shortcuts ──
// These drive the knowledge-base search, not conversation contexts: the
// API requires a concrete contextId for non-general conversations, so a
// bare { kind: 'listing' } shortcut would be a dead affordance.
interface CategoryShortcut {
  labelKey: string;
  query: string;
}

const CATEGORY_SHORTCUTS: CategoryShortcut[] = [
  { labelKey: 'help.categoryBuying', query: 'buying' },
  { labelKey: 'help.categorySelling', query: 'selling' },
  { labelKey: 'help.categoryPayments', query: 'payments' },
  { labelKey: 'help.categorySafety', query: 'safety' },
  { labelKey: 'help.categoryAccount', query: 'account' },
];

const SEARCH_DEBOUNCE_MS = 300;

export default function HelpSupportScreen({ navigation }: Props) {
  const { show } = useToast();
  const { t } = useAppTranslation('support');
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // ── Search state ──
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SupportKnowledgeSearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [expandedArticleId, setExpandedArticleId] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRequestIdRef = useRef(0);
  const [searchRetryKey, setSearchRetryKey] = useState(0);

  // ── Bootstrap state ──
  const [recentConversations, setRecentConversations] = useState<SupportConversation[]>([]);
  const [recentCases, setRecentCases] = useState<SupportCase[]>([]);
  const [bootstrapLoading, setBootstrapLoading] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  // ── Conversation creation state ──
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [handingOff, setHandingOff] = useState(false);

  const isSearching = query.trim().length > 0;

  // ── Bootstrap on mount / retry ──
  const [bootstrapReloadKey, setBootstrapReloadKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setBootstrapLoading(true);
    setBootstrapError(null);
    getSupportBootstrap()
      .then((data) => {
        if (cancelled) return;
        setRecentConversations(data.recentConversations);
        setRecentCases(data.recentCases);
      })
      .catch(() => {
        if (cancelled) return;
        setBootstrapError(t('help.loadError'));
      })
      .finally(() => {
        if (!cancelled) setBootstrapLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bootstrapReloadKey, t]);

  const handleRetryBootstrap = useCallback(() => {
    setBootstrapReloadKey(k => k + 1);
  }, []);

  // ── Debounced search ──
  useEffect(() => {
    const trimmed = query.trim();
    const requestId = ++searchRequestIdRef.current;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (trimmed.length === 0) {
      setSearchResults([]);
      setSearchLoading(false);
      setSearchError(null);
      setExpandedArticleId(null);
      return;
    }
    setSearchLoading(true);
    setSearchError(null);
    debounceRef.current = setTimeout(() => {
      searchSupportKnowledge(trimmed, 12)
        .then((results) => {
          if (requestId !== searchRequestIdRef.current) return;
          setSearchResults(results);
          setSearchLoading(false);
        })
        .catch(() => {
          if (requestId !== searchRequestIdRef.current) return;
          setSearchError(t('help.searchFailed'));
          setSearchLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      if (searchRequestIdRef.current === requestId) {
        searchRequestIdRef.current += 1;
      }
    };
  }, [query, searchRetryKey, t]);

  // ── Handlers ──
  const handleOpenExternal = useCallback(async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      show(t('help.openLinkError'), 'error');
    }
  }, [show, t]);

  const handleQueryChange = useCallback((nextQuery: string) => {
    // Invalidate in-flight work synchronously, before the next effect runs.
    searchRequestIdRef.current += 1;
    const hasQuery = nextQuery.trim().length > 0;
    setSearchLoading(hasQuery);
    setSearchError(null);
    setSearchResults([]);
    setExpandedArticleId(null);
    setQuery(nextQuery);
  }, []);

  const handleClearSearch = useCallback(() => {
    handleQueryChange('');
    setExpandedArticleId(null);
  }, [handleQueryChange]);

  const handleRetrySearch = useCallback(() => {
    searchRequestIdRef.current += 1;
    setSearchLoading(true);
    setSearchError(null);
    setSearchResults([]);
    setSearchRetryKey((key) => key + 1);
  }, []);

  const handleSearchResultPress = useCallback((result: SupportKnowledgeSearchResult) => {
    // Show the article content inline rather than starting a chat.
    // Tapping a result expands it to reveal the full snippet.
    setExpandedArticleId((prev) => (prev === result.articleId ? null : result.articleId));
  }, []);

  const handleStartConversation = useCallback(
    async (context: SupportEntryContext) => {
      if (creatingConversation) return;
      setCreatingConversation(true);
      try {
        const conversation = await createSupportConversation(context);
        navigation.navigate('SupportConversation', {
          conversationId: conversation.id,
          contextKind: context.kind });
      } catch {
        show(t('help.startError'), 'error');
      } finally {
        setCreatingConversation(false);
      }
    },
    [creatingConversation, navigation, show, t]
  );

  const handleTalkToPerson = useCallback(async () => {
    if (handingOff) return;
    setHandingOff(true);
    try {
      const conversation = await createSupportConversation({ kind: 'general' });
      await requestSupportHandoff(conversation.id, t('help.handoffReason'));
      navigation.navigate('SupportConversation', {
        conversationId: conversation.id,
        contextKind: 'general' });
    } catch {
      show(t('help.agentError'), 'error');
    } finally {
      setHandingOff(false);
    }
  }, [handingOff, navigation, show, t]);

  const handleOpenConversation = useCallback(
    (conversation: SupportConversation) => {
      navigation.navigate('SupportConversation', {
        conversationId: conversation.id,
        contextKind: conversation.contextKind,
        contextId: conversation.contextId ?? undefined });
    },
    [navigation]
  );

  const handleOpenCase = useCallback(
    (caseId: string) => {
      navigation.navigate('SupportCaseDetail', { caseId });
    },
    [navigation]
  );

  // Categories scope the knowledge search — a real affordance. They do
  // not create conversations: non-general contexts require a contextId.
  const handleCategoryPress = useCallback(
    (searchQuery: string) => {
      handleQueryChange(searchQuery);
    },
    [handleQueryChange]
  );

  // DSA notices and moderation appeals with no target open a general
  // support conversation — mirrors the web notice flow, which files the
  // complaint as a support message. A bare 'report' context would fail
  // backend validation (CONTEXT_ID_REQUIRED).
  const handleReportContent = useCallback(() => {
    void handleStartConversation({ kind: 'general' });
  }, [handleStartConversation]);

  const handleAppealModeration = useCallback(() => {
    void handleStartConversation({ kind: 'general' });
  }, [handleStartConversation]);

  const handleContactSupport = useCallback(() => {
    void handleStartConversation({ kind: 'general' });
  }, [handleStartConversation]);

  // ── Header right action: "Talk to a person" ──
  const headerRight = useMemo(
    () => (
      <AnimatedPressable
        onPress={() => void handleTalkToPerson()}
        hitSlop={HitSlop.around(IconSize.md)}
        hapticFeedback="medium"
        accessibilityLabel={t('help.talkToPerson')}
        accessibilityRole="button"
        accessibilityHint={t('help.talkToPersonHint')}
        disabled={handingOff}
      >
        {handingOff ? (
          <ActivityIndicator size="small" color={colors.brand} />
        ) : (
          <Text style={styles.headerRightText}>{t('help.talkToPerson')}</Text>
        )}
      </AnimatedPressable>
    ),
    [handleTalkToPerson, handingOff, colors.brand, styles.headerRightText, t]
  );

  // ── Format conversation subtitle ──
  const formatConversationSubtitle = useCallback((convo: SupportConversation) => {
    const stateLabel = t(CONVERSATION_STATE_KEY[convo.ownershipState]);
    const date = new Date(convo.updatedAt);
    const dateLabel = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return `${stateLabel} · ${dateLabel}`;
  }, [t]);

  // ── Format case subtitle ──
  const formatCaseSubtitle = useCallback((supportCase: SupportCase) => {
    const stateLabel = t(CASE_STATE_KEY[supportCase.operationalState]);
    const date = new Date(supportCase.updatedAt);
    const dateLabel = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return `${supportCase.issueType} · ${stateLabel} · ${dateLabel}`;
  }, [t]);

  const hasRecentActivity = recentConversations.length > 0 || recentCases.length > 0;

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('header.help')}
          onBack={() => navigation.goBack()}
          rightAction={headerRight}
        />
      }
      keyboardAvoiding
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Search bar — primary interaction ── */}
        <View style={styles.searchWrap}>
          <AppInput
            value={query}
            onChangeText={handleQueryChange}
            placeholder={t('help.searchPlaceholder')}
            accessibilityLabel={t('help.searchA11y')}
            prefix={<AppIcon concept="search" size="sm" color="textMuted" decorative />}
            suffix={
              query ? (
                <AnimatedPressable
                  onPress={handleClearSearch}
                  hitSlop={HitSlop.around(IconSize.sm)}
                  accessibilityLabel={t('help.clearSearch')}
                  accessibilityRole="button"
                >
                  <AppIcon name="close-circle" size="sm" color="textMuted" decorative />
                </AnimatedPressable>
              ) : undefined
            }
            inputContainerStyle={styles.searchInputContainer}
          />
        </View>

        {/* ── Search results ── */}
        {isSearching ? (
          <View style={styles.searchResultsWrap}>
            {searchLoading ? (
              <View style={styles.searchLoadingWrap} accessibilityLiveRegion="polite">
                <ActivityIndicator size="small" color={colors.brand} />
                <Text style={styles.searchLoadingText}>{t('help.searching')}</Text>
              </View>
            ) : searchError ? (
              <View style={styles.searchErrorWrap} accessibilityLiveRegion="polite">
                <AppIcon name="alert-circle-outline" size="lg" color="dangerText" decorative />
                <Text style={styles.searchErrorText} accessibilityRole="alert">{searchError}</Text>
                <Text style={styles.searchErrorHint}>{t('help.searchErrorHint')}</Text>
                <View style={styles.searchRecoveryActions}>
                  <AnimatedPressable
                    onPress={handleRetrySearch}
                    hapticFeedback="light"
                    accessibilityRole="button"
                    accessibilityLabel={t('help.retry')}
                  >
                    <Text style={styles.articleContactLink}>{t('help.retry')}</Text>
                  </AnimatedPressable>
                  <AnimatedPressable
                    onPress={handleContactSupport}
                    hapticFeedback="light"
                    accessibilityRole="button"
                    accessibilityLabel={t('help.contactSupport')}
                    disabled={creatingConversation}
                  >
                    <Text style={styles.articleContactLink}>{t('help.contactSupport')}</Text>
                  </AnimatedPressable>
                </View>
              </View>
            ) : searchResults.length === 0 ? (
              <View style={styles.searchEmptyWrap}>
                <Text style={styles.searchEmptyText}>{t('help.searchEmpty', { query: query.trim() })}</Text>
                <Text style={styles.searchEmptyHint}>{t('help.searchEmptyHint')}</Text>
                <AnimatedPressable
                  onPress={handleContactSupport}
                  hapticFeedback="light"
                  accessibilityRole="button"
                  accessibilityLabel={t('help.contactSupport')}
                  disabled={creatingConversation}
                >
                  <Text style={styles.articleContactLink}>{t('help.contactSupport')}</Text>
                </AnimatedPressable>
              </View>
            ) : (
              searchResults.map((result, idx) => {
                const isExpanded = expandedArticleId === result.articleId;
                return (
                  <View key={result.articleId} style={[styles.articleRow, idx < searchResults.length - 1 && styles.rowBorder]}>
                    <AnimatedPressable
                      onPress={() => handleSearchResultPress(result)}
                      hapticFeedback="light"
                      scaleValue={PressScale.tap}
                      accessibilityRole="button"
                      accessibilityLabel={result.title}
                      accessibilityHint={isExpanded ? t('help.collapseArticle') : t('help.expandArticle')}
                    >
                      <View style={styles.articleTitleRow}>
                        <Text style={styles.articleTitle} numberOfLines={isExpanded ? undefined : 2}>
                          {result.title}
                        </Text>
                        <AppIcon
                          decorative
                          name={isExpanded ? 'chevron-up' : 'chevron-down'}
                          size="xs"
                          color="textMuted"
                        />
                      </View>
                      <Text style={styles.articleSnippet} numberOfLines={isExpanded ? undefined : 3}>
                        {result.snippet}
                      </Text>
                      {isExpanded && (
                        <View style={styles.articleExpandedFooter}>
                          <Text style={styles.articleMeta}>
                            {t('help.articleId', { id: result.articleId.slice(-8).toUpperCase() })}
                          </Text>
                          <AnimatedPressable
                            onPress={() => void handleStartConversation({ kind: 'general' })}
                            hapticFeedback="light"
                            scaleValue={PressScale.tap}
                            accessibilityRole="button"
                            accessibilityLabel={t('help.stillNeedHelp')}
                          >
                            <Text style={styles.articleContactLink}>{t('help.stillNeedHelp')}</Text>
                          </AnimatedPressable>
                        </View>
                      )}
                    </AnimatedPressable>
                  </View>
                );
              })
            )}
          </View>
        ) : (
          <>
            {/* ── Category shortcuts ── */}
            <View style={styles.categoryRow}>
              {CATEGORY_SHORTCUTS.map((cat, idx) => (
                <React.Fragment key={cat.labelKey}>
                  <AnimatedPressable
                    onPress={() => handleCategoryPress(cat.query)}
                    hapticFeedback="light"
                    scaleValue={0.97}
                    accessibilityRole="button"
                    accessibilityLabel={t('help.categoryA11y', { category: t(cat.labelKey) })}
                  >
                    <Text style={styles.categoryText}>{t(cat.labelKey)}</Text>
                  </AnimatedPressable>
                  {idx < CATEGORY_SHORTCUTS.length - 1 && <Text style={styles.categoryDot}>·</Text>}
                </React.Fragment>
              ))}
            </View>

            {/* ── Recent conversations & cases ── */}
            {bootstrapLoading ? (
              <View style={styles.bootstrapLoadingWrap}>
                <ActivityIndicator size="small" color={colors.brand} />
              </View>
            ) : bootstrapError ? (
              <View style={styles.bootstrapErrorWrap}>
                <Text style={styles.bootstrapErrorText}>{bootstrapError}</Text>
                <AnimatedPressable
                  onPress={handleRetryBootstrap}
                  hitSlop={HitSlop.around(IconSize.md)}
                  hapticFeedback="light"
                  accessibilityRole="button"
                  accessibilityLabel={t('help.retry')}
                >
                  <Text style={styles.bootstrapRetryText}>{t('help.retry')}</Text>
                </AnimatedPressable>
              </View>
            ) : hasRecentActivity ? (
              <>
                {recentConversations.length > 0 && (
                  <SettingsSection title={t('help.recentConversations')}>
                    {recentConversations.map((convo, idx) => (
                      <SettingsRow
                        key={convo.id}
                        icon="chatbubble-outline"
                        title={convo.title ?? t('conversation.fallbackTitle')}
                        subtitle={formatConversationSubtitle(convo)}
                        onPress={() => handleOpenConversation(convo)}
                        isFirst={idx === 0}
                        isLast={idx === recentConversations.length - 1}
                      />
                    ))}
                  </SettingsSection>
                )}

                {recentCases.length > 0 && (
                  <SettingsSection title={t('help.recentCases')}>
                    {recentCases.map((supportCase, idx) => (
                      <SettingsRow
                        key={supportCase.id}
                        icon="document-text-outline"
                        title={`#${supportCase.id.slice(-8).toUpperCase()}`}
                        subtitle={formatCaseSubtitle(supportCase)}
                        onPress={() => handleOpenCase(supportCase.id)}
                        isFirst={idx === 0}
                        isLast={idx === recentCases.length - 1}
                      />
                    ))}
                  </SettingsSection>
                )}
              </>
            ) : null}

            {/* ── Contact support ── */}
            <View style={styles.contactWrap}>
              <AnimatedPressable
                onPress={handleContactSupport}
                style={styles.contactButton}
                hapticFeedback="medium"
                scaleValue={0.985}
                accessibilityRole="button"
                accessibilityLabel={t('help.contactSupport')}
                accessibilityHint={t('help.contactSupportHint')}
                disabled={creatingConversation}
              >
                {creatingConversation ? (
                  <ActivityIndicator size="small" color={colors.brand} />
                ) : (
                  <>
                    <AppIcon name="chatbubbles-outline" size="md" color="brand" decorative />
                    <Text style={styles.contactButtonText}>{t('help.contactSupport')}</Text>
                  </>
                )}
              </AnimatedPressable>
            </View>

            {/* ── Trust & Safety: DSA reporting and appeals ── */}
            <SettingsSection title={t('help.trustSafety')}>
              <SettingsRow
                icon="flag-outline"
                title={t('help.reportIllegal')}
                subtitle={t('help.reportIllegalSubtitle')}
                onPress={handleReportContent}
                isFirst
              />
              <SettingsRow
                icon="lock-closed-outline"
                title={t('help.appealModeration')}
                subtitle={t('help.appealModerationSubtitle')}
                onPress={handleAppealModeration}
                isLast
              />
            </SettingsSection>

            {/* ── Legal ── */}
            <SettingsSection title={t('help.legal')}>
              <SettingsRow
                icon="document-text-outline"
                title={t('help.terms')}
                onPress={() => void handleOpenExternal('https://thryftverse.com/terms')}
                isFirst
              />
              <SettingsRow
                icon="lock-closed-outline"
                title={t('help.privacy')}
                onPress={() => void handleOpenExternal('https://thryftverse.com/privacy')}
              />
              <SettingsRow
                icon="accessibility-outline"
                title={t('help.accessibilityStatement')}
                onPress={() => void handleOpenExternal('https://thryftverse.com/accessibility')}
              />
              <SettingsRow
                icon="globe-outline"
                title={t('help.blog')}
                onPress={() => void handleOpenExternal('https://thryftverse.com/blog')}
                isLast
              />
            </SettingsSection>
          </>
        )}

        {/* ── Version ── */}
        <Text style={styles.version}>Thryftverse v1.0.0</Text>
      </ScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scroll: {
      flex: 1 },
    scrollContent: {
      paddingBottom: ChromeGeometry.screenBottomInset },
    // ── Search ──
    searchWrap: {
      paddingHorizontal: Space.md,
      paddingTop: Space.md,
      paddingBottom: Space.sm },
    searchInputContainer: {
      backgroundColor: colors.surface,
      borderRadius: Radius.xl },
    // ── Search results ──
    searchResultsWrap: {
      paddingHorizontal: Space.md },
    searchLoadingWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.lg,
      justifyContent: 'center' },
    searchLoadingText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      letterSpacing: TypographyV2.body.letterSpacing },
    searchErrorWrap: {
      paddingVertical: Space.lg,
      alignItems: 'center',
      gap: Space.sm },
    searchErrorText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.medium,
      color: colors.dangerText,
      textAlign: 'center',
      letterSpacing: TypographyV2.body.letterSpacing },
    searchErrorHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      textAlign: 'center',
      letterSpacing: TypographyV2.meta.letterSpacing },
    searchRecoveryActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: Space.md,
      marginTop: Space.xs },
    searchEmptyWrap: {
      paddingVertical: Space.lg,
      alignItems: 'center',
      gap: Space.xs },
    searchEmptyText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.medium,
      color: colors.textSecondary,
      textAlign: 'center',
      letterSpacing: TypographyV2.body.letterSpacing },
    searchEmptyHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      textAlign: 'center',
      letterSpacing: TypographyV2.meta.letterSpacing },
    // ── Article rows ──
    articleRow: {
      paddingVertical: Space.smMd },
    rowBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    articleTitle: {
      flex: 1,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing },
    articleTitleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.xs },
    articleSnippet: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      marginTop: Space.xs },
    articleExpandedFooter: {
      marginTop: Space.sm,
      gap: Space.xs,
      paddingTop: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border },
    articleMeta: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing },
    articleContactLink: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.semibold,
      color: colors.brand,
      letterSpacing: TypographyV2.body.letterSpacing },
    // ── Category shortcuts ──
    categoryRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      gap: Space.xs },
    categoryText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.medium,
      color: colors.brand,
      letterSpacing: TypographyV2.body.letterSpacing },
    categoryDot: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted },
    // ── Bootstrap states ──
    bootstrapLoadingWrap: {
      paddingVertical: Space.lg,
      alignItems: 'center' },
    bootstrapErrorWrap: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.md,
      alignItems: 'center',
      gap: Space.sm },
    bootstrapRetryText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.semibold,
      color: colors.brand,
      letterSpacing: TypographyV2.body.letterSpacing },
    bootstrapErrorText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      textAlign: 'center',
      letterSpacing: TypographyV2.meta.letterSpacing },
    // ── Contact button ──
    contactWrap: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm },
    contactButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.sm,
      paddingVertical: Space.smMd,
      borderRadius: Radius.lg,
      borderWidth: Stroke.standard,
      borderColor: colors.brandBorder,
      backgroundColor: colors.brandSubtle,
      minHeight: Control.row + Space.xs },
    contactButtonText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
      color: colors.brand,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing },
    // ── Header right ──
    headerRightText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.medium,
      color: colors.brand,
      letterSpacing: TypographyV2.body.letterSpacing },
    // ── Version ──
    version: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      textAlign: 'center',
      marginTop: Space.lg,
      marginBottom: Space.md,
      letterSpacing: TypographyV2.meta.letterSpacing } });
}
