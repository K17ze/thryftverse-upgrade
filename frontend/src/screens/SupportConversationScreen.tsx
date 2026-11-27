import React from 'react';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { useConnectivity } from '../hooks/useConnectivity';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { OfflineBanner } from '../components/OfflineBanner';
import { KeyboardStickyView } from '../platform/keyboard/KeyboardProvider';
import type { SupportContextKind } from '../contracts/support';
import {
  useSupportConversationData,
  useSupportMessageList,
  useSupportComposer,
  useSupportConversationActions,
  useSupportConversationDerived } from '../hooks/supportconversation';
import { SupportContextBar } from '../components/supportconversation/SupportContextBar';
import { SupportMessageList } from '../components/supportconversation/SupportMessageList';
import { SupportStateBanner } from '../components/supportconversation/SupportStateBanner';
import { SupportComposer } from '../components/supportconversation/SupportComposer';
import { SupportHandoffAction } from '../components/supportconversation/SupportHandoffAction';
import { SupportActionList } from '../components/supportconversation/SupportActionApproval';

type Props = NativeStackScreenProps<RootStackParamList, 'SupportConversation'>;

// ─── Main component ──────────────────────────────────────────────────────────
export default function SupportConversationScreen({ navigation, route }: Props) {
  const { conversationId, contextKind, contextId } = route.params ?? {};
  const { colors } = useAppTheme();
  const { show } = useToast();
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const { t } = useAppTranslation('support');

  // ── Data: conversation + message list, pagination, reload ──
  const {
    conversation,
    setConversation,
    messages,
    setMessages,
    isLoading,
    loadError,
    hasMore,
    isLoadingMore,
    pageError,
    handleLoadMore,
    retryLoadMore,
    handleRetryLoad } = useSupportConversationData({ conversationId });

  // ── List plumbing: ref, initial scroll-to-bottom, derived listData ──
  const { listRef, listData, scrollToBottom } = useSupportMessageList({
    messages,
    hasMore,
    isLoading });

  // ── Derived state: ownership, handoff eligibility, header, context ──
  const {
    ownershipState,
    canRequestHandoff,
    title,
    headerSubtitle,
    context } = useSupportConversationDerived({
    conversation,
    routeContextKind: contextKind as SupportContextKind | undefined,
    routeContextId: contextId });

  // ── Composer: input, optimistic send, failed-message retry ──
  const {
    input,
    setInput,
    isSending,
    composerEnabled,
    canSend,
    handleSend,
    handleRetry } = useSupportComposer({
    conversationId,
    ownershipState,
    messages,
    setMessages,
    scrollToBottom,
    show,
    haptic });

  // ── Actions: handoff, resolution confirm, feedback ──
  const {
    isHandingOff,
    handleHandoff,
    showFeedback,
    resolutionAnswered,
    isConfirming,
    handleConfirmResolution,
    handleFeedback } = useSupportConversationActions({
    conversationId,
    conversation,
    setConversation,
    show,
    haptic });

  // ── Loading state ──
  if (isLoading) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={t('conversation.screenTitle')} onBack={() => navigation.goBack()} />}
      >
        <FlagshipState
          variant="loading"
          title={t('conversation.loadingTitle')}
          style={{ flex: 1 }}
        />
      </FlagshipScreen>
    );
  }

  // ── Error state ──
  if (loadError) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={t('conversation.screenTitle')} onBack={() => navigation.goBack()} />}
      >
        <FlagshipState
          variant="error"
          title={t('conversation.loadErrorTitle')}
          subtitle={loadError}
          actionLabel={t('conversation.tryAgain')}
          onAction={handleRetryLoad}
          style={{ flex: 1 }}
        />
      </FlagshipScreen>
    );
  }

  // ── Main render ──
  return (
    <FlagshipScreen
      scrollEnabled={false}
      keyboardAvoiding={false}
      header={
        <FlagshipHeader
          title={title}
          subtitle={headerSubtitle}
          onBack={() => navigation.goBack()}
          rightAction={
            canRequestHandoff ? (
              <SupportHandoffAction
                isHandingOff={isHandingOff}
                onPress={handleHandoff}
              />
            ) : undefined
          }
        />
      }
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      stickyFooter={
        <KeyboardStickyView style={{ backgroundColor: colors.background }}>
          <SupportStateBanner
            ownershipState={ownershipState}
            showFeedback={showFeedback}
            resolutionAnswered={resolutionAnswered}
            isConfirming={isConfirming}
            onFeedback={handleFeedback}
            onConfirmResolution={handleConfirmResolution}
          />
          <SupportComposer
            input={input}
            onChangeInput={setInput}
            composerEnabled={composerEnabled}
            canSend={canSend}
            isSending={isSending}
            onSend={handleSend}
          />
        </KeyboardStickyView>
      }
    >
      {/* Offline banner — does not block interaction */}
      {isOffline && (
        <OfflineBanner message={t('conversation.offlineBanner')} />
      )}

      {/* Context bar — flat row, no card */}
      {context.hasContext && (
        <SupportContextBar context={context} />
      )}

      {conversationId ? <SupportActionList conversationId={conversationId} /> : null}

      {/* Message list or empty state */}
      <SupportMessageList
        isEmpty={messages.length === 0}
        listData={listData}
        listRef={listRef}
        isLoadingMore={isLoadingMore}
        pageError={pageError}
        onLoadMore={handleLoadMore}
        onRetryPage={() => void retryLoadMore()}
        onRetryMessage={handleRetry}
      />
    </FlagshipScreen>
  );
}
