import React, { useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator } from 'react-native';
import { FlashList, type ListRenderItem, type FlashListRef } from '@shopify/flash-list';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space, Control, FontFamily } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { FlagshipState } from '../flagship';
import { AnimatedPressable } from '../AnimatedPressable';
import { SupportMessageRow } from './SupportMessageRow';
import {
  listKeyExtractor,
  listItemType,
  type ListItem } from './supportConversationViewModels';

export interface SupportMessageListProps {
  isEmpty: boolean;
  listData: ListItem[];
  listRef: React.RefObject<FlashListRef<ListItem> | null>;
  isLoadingMore: boolean;
  pageError: boolean;
  onLoadMore: () => void;
  onRetryPage: () => void;
  onRetryMessage: (messageId: string) => void;
}

export function SupportMessageList({
  isEmpty,
  listData,
  listRef,
  isLoadingMore,
  pageError,
  onLoadMore,
  onRetryPage,
  onRetryMessage }: SupportMessageListProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('support');
  const styles = useMemo(() => createStyles(colors), [colors]);

  // A thread is read in order, so this surface's continuation is a row inside
  // the list rather than a footer beneath it. When a page failed, the failure
  // stays attached to that row: the messages already read are still there, the
  // row is still there, and the only thing that changed is that the reader can
  // see the page is owed and ask for it again.
  const loadMoreRow = useCallback(() => (
    <View style={styles.loadMoreWrap}>
      {pageError ? (
        <>
          <Text
            accessibilityLiveRegion="polite"
            style={styles.loadMoreError}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
          >
            {t('conversation.loadMoreError')}
          </Text>
          <AnimatedPressable
            onPress={onRetryPage}
            style={styles.loadMoreBtn}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('conversation.loadMoreRetry')}
            disabled={isLoadingMore}
          >
            <Text style={styles.loadMoreText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('conversation.loadMoreRetry')}
            </Text>
          </AnimatedPressable>
        </>
      ) : (
        <AnimatedPressable
          onPress={onLoadMore}
          style={styles.loadMoreBtn}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('conversation.loadMore')}
          disabled={isLoadingMore}
        >
          {isLoadingMore ? (
            <ActivityIndicator size="small" color={colors.textMuted} />
          ) : (
            <Text style={styles.loadMoreText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('conversation.loadMore')}
            </Text>
          )}
        </AnimatedPressable>
      )}
    </View>
  ), [styles, pageError, onLoadMore, onRetryPage, isLoadingMore, colors.textMuted, t]);

  // ── Render item ──
  const renderItem = useCallback<ListRenderItem<ListItem>>(
    ({ item }) => {
      if (item.kind === 'loadMore') {
        return loadMoreRow();
      }
      return <SupportMessageRow message={item.message} onRetry={onRetryMessage} />;
    },
    [loadMoreRow, onRetryMessage]
  );

  if (isEmpty) {
    return (
      <FlagshipState
        variant="empty"
        title={t('conversation.emptyTitle')}
        subtitle={t('conversation.emptySubtitle')}
        icon="chatbubble-outline"
        style={{ flex: 1 }}
      />
    );
  }

  return (
    <FlashList
      ref={listRef}
      data={listData}
      renderItem={renderItem}
      keyExtractor={listKeyExtractor}
      getItemType={listItemType}
      contentContainerStyle={styles.listContent}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    />
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── List ──
    listContent: {
      paddingVertical: Space.sm },

    // ── Load more ──
    loadMoreWrap: {
      alignItems: 'center',
      gap: Space.xs,
      paddingVertical: Space.sm },
    loadMoreError: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing,
      textAlign: 'center' },
    loadMoreBtn: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      minHeight: Control.row,
      justifyContent: 'center',
      alignItems: 'center' },
    loadMoreText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      color: colors.textSecondary,
      letterSpacing: TypographyV2.meta.letterSpacing } });
}
