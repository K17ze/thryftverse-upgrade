import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme } from '../theme/ThemeContext';
import { Space, Radius, Stroke } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { ListPrefetch } from '../constants/listPrefetch';
import { formatRelativeTime } from '../utils/dateFormat';
import {
  fetchSavedMessages,
  type SavedMessageRow,
} from '../services/chatApi';
import type { RootStackParamList } from '../navigation/types';

type NavT = NativeStackNavigationProp<RootStackParamList>;

const PAGE_SIZE = 50;

/**
 * SavedMessagesScreen — the discovery surface for per-message saves.
 *
 * The save toggle lives on every message (ChatSheets / long-press), and the
 * in-thread marker shows who saved what — but a save you cannot find again is
 * half a feature. This screen is the collection: the viewer's own saved
 * messages across every conversation, newest save first, keyset-paginated so
 * a page boundary never repeats or drops a row. Tapping a row opens its
 * conversation — the collection is a pointer back to the thread, not a
 * second copy of the message surface.
 *
 * Truthful UI (AGENTS.md §11): delete-for-everyone tombstones leave the
 * collection server-side, so a row here is always a message that still
 * exists. No counts, no "N saved" badges — the list IS the state.
 */
export default function SavedMessagesScreen() {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const navigation = useNavigation<NavT>();

  const [rows, setRows] = useState<SavedMessageRow[]>([]);
  const [cursor, setCursor] = useState<{ before: string; beforeId: string } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingMoreRef = useRef(false);

  const load = useCallback(async (isMore: boolean) => {
    if (isMore) {
      if (loadingMoreRef.current || !cursor) return;
      loadingMoreRef.current = true;
      setIsLoadingMore(true);
    } else {
      setIsLoading(true);
    }
    setError(null);
    try {
      const page = await fetchSavedMessages({
        limit: PAGE_SIZE,
        ...(isMore && cursor ? { before: cursor.before, beforeId: cursor.beforeId } : {}),
      });
      if (isMore) {
        setRows((prev) => {
          const seen = new Set(prev.map((r) => r.id));
          return [...prev, ...page.messages.filter((m) => !seen.has(m.id))];
        });
      } else {
        setRows(page.messages);
      }
      setCursor(page.nextCursor);
    } catch {
      // The retry affordance is the honest failure surface — a blank list
      // would read as "nothing saved".
      setError(t('savedMessages.loadFailed'));
    } finally {
      loadingMoreRef.current = false;
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  }, [cursor, t]);

  useEffect(() => {
    void load(false);
    // Initial load only — the cursor-dependent callback identity would
    // refetch on every page append.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onEndReached = useCallback(() => {
    void load(true);
  }, [load]);

  const openConversation = useCallback((row: SavedMessageRow) => {
    navigation.navigate('Chat', { conversationId: row.conversationId });
  }, [navigation]);

  const renderItem = useCallback(({ item }: { item: SavedMessageRow }) => {
    const contextLabel = item.conversationTitle?.trim()
      || item.senderUsername?.trim()
      || item.senderDisplayName?.trim()
      || t('savedMessages.conversationFallback');
    const senderLabel = item.conversationType === 'group' || item.conversationType === 'dm'
      ? (item.senderDisplayName?.trim() || item.senderUsername?.trim() || null)
      : null;
    return (
      <AnimatedPressable
        style={[styles.row, { borderBottomColor: colors.borderSubtle }]}
        onPress={() => openConversation(item)}
        accessibilityRole="button"
        accessibilityLabel={`${contextLabel}. ${senderLabel ? `${senderLabel}: ` : ''}${item.body}. ${t('savedMessages.savedAt', { when: formatRelativeTime(item.savedAt) })}`}
        accessibilityHint={t('savedMessages.openHint')}
      >
        <View style={styles.rowHeader}>
          <Text
            style={[styles.contextLabel, { color: colors.textPrimary }]}
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
          >
            {contextLabel}
          </Text>
          <Text style={[styles.savedAt, { color: colors.textMuted }]} numberOfLines={1}>
            {t('savedMessages.savedAt', { when: formatRelativeTime(item.savedAt) })}
          </Text>
        </View>
        {senderLabel ? (
          <Text style={[styles.senderLabel, { color: colors.textSecondary }]} numberOfLines={1}>
            {senderLabel}
          </Text>
        ) : null}
        <Text
          style={[styles.body, { color: colors.textSecondary }]}
          numberOfLines={2}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {item.body}
        </Text>
      </AnimatedPressable>
    );
  }, [colors, t, openConversation]);

  const body = useMemo(() => {
    if (isLoading) {
      return (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.brand} />
        </View>
      );
    }
    if (error) {
      return (
        <View style={styles.centered}>
          <Text style={[styles.errorText, { color: colors.textSecondary }]}>{error}</Text>
          <AnimatedPressable
            style={[styles.retry, { borderColor: colors.border }]}
            onPress={() => void load(false)}
            accessibilityRole="button"
            accessibilityLabel={t('savedMessages.retry')}
          >
            <Text style={[styles.retryText, { color: colors.textPrimary }]}>{t('savedMessages.retry')}</Text>
          </AnimatedPressable>
        </View>
      );
    }
    if (rows.length === 0) {
      return (
        <View style={styles.centered}>
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>{t('savedMessages.empty')}</Text>
          <Text style={[styles.emptyHint, { color: colors.textMuted }]}>{t('savedMessages.emptyHint')}</Text>
        </View>
      );
    }
    return (
      <FlashList
        data={rows}
        renderItem={renderItem}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        onEndReached={onEndReached}
        // The named rung for the measured 0.4 trigger distance — the ladder
        // (constants/listPrefetch.ts) owns the number, the call site names it.
        onEndReachedThreshold={ListPrefetch.roster}
        ListFooterComponent={isLoadingMore ? (
          <View style={styles.footer}>
            <ActivityIndicator color={colors.brand} />
          </View>
        ) : null}
        contentContainerStyle={rows.length === 0 ? styles.emptyList : styles.list}
      />
    );
  }, [isLoading, error, rows, renderItem, onEndReached, isLoadingMore, colors, t, load]);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      <ScreenHeader title={t('savedMessages.title')} onBack={() => navigation.goBack()} />
      {body}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  list: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xl,
  },
  emptyList: {
    flexGrow: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xl,
    gap: Space.sm,
  },
  row: {
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Space.xxs,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  contextLabel: {
    flexShrink: 1,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  savedAt: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  senderLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  body: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
  emptyTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    textAlign: 'center',
  },
  emptyHint: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center',
  },
  errorText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center',
  },
  retry: {
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm,
  },
  retryText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  footer: {
    paddingVertical: Space.md,
    alignItems: 'center',
  },
});