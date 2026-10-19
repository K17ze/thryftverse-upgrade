import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  TextInput,
  StyleSheet,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Pressable } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore, type QuickReply } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Control, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { useConnectivity } from '../hooks/useConnectivity';
import { useHaptic } from '../hooks/useHaptic';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'ManageQuickReplies'>;

const MAX_TITLE_LEN = 40;
const MAX_MSG_LEN = 200;

export default function ManageQuickRepliesScreen({ navigation, route }: Props) {
  const { role } = route.params;
  const { show } = useToast();
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');

  const replies = useStore((s) => (role === 'seller' ? s.sellerQuickReplies : s.buyerQuickReplies));
  const quickRepliesLoaded = useStore((s) => s.quickRepliesLoaded);
  const quickRepliesLoadFailed = useStore((s) => s.quickRepliesLoadFailed);
  const addReplyOnApi = useStore((s) => s.addQuickReplyOnApi);
  const updateReplyOnApi = useStore((s) => s.updateQuickReplyOnApi);
  const removeReplyOnApi = useStore((s) => s.removeQuickReplyOnApi);
  const loadQuickRepliesFromApi = useStore((s) => s.loadQuickRepliesFromApi);
  const [loading, setLoading] = useState(!quickRepliesLoaded);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    loadQuickRepliesFromApi()
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => { mounted = false; };
  }, [loadQuickRepliesFromApi]);

  const retryLoad = () => {
    haptic.light();
    setLoading(true);
    loadQuickRepliesFromApi()
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  const [modalOpen, setModalOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftMessage, setDraftMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });

  const styles = useMemo(() => createStyles(colors), [colors]);

  const openAdd = () => {
    if (isOffline) return;
    setEditingIndex(null);
    setDraftTitle('');
    setDraftMessage('');
    setModalOpen(true);
  };

  const openEdit = (index: number) => {
    const reply = replies[index];
    if (!reply) return;
    setEditingIndex(index);
    setDraftTitle(reply.title);
    setDraftMessage(reply.message);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setDraftTitle('');
    setDraftMessage('');
    setEditingIndex(null);
  };

  const trimmedTitle = draftTitle.trim();
  const trimmedMessage = draftMessage.trim();
  const validationError =
    trimmedTitle.length === 0
      ? t('quickReplies.validation.titleRequired')
      : trimmedTitle.length > MAX_TITLE_LEN
      ? t('quickReplies.validation.titleTooLong', { max: MAX_TITLE_LEN })
      : trimmedMessage.length === 0
      ? t('quickReplies.validation.messageRequired')
      : trimmedMessage.length > MAX_MSG_LEN
      ? t('quickReplies.validation.messageTooLong', { max: MAX_MSG_LEN })
      : null;

  const handleSave = async () => {
    if (validationError || isOffline) {
      haptic.light();
      return;
    }
    setSubmitting(true);
    try {
      if (editingIndex !== null) {
        await updateReplyOnApi(role, editingIndex, trimmedTitle, trimmedMessage);
        show(t('quickReplies.updated'), 'success');
      } else {
        await addReplyOnApi(role, trimmedTitle, trimmedMessage);
        show(t('quickReplies.added'), 'success');
      }
      haptic.medium();
      closeModal();
    } catch {
      show(t('quickReplies.saveError'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (index: number) => {
    if (isOffline) return;
    setConfirmSheet({
      visible: true,
      title: t('quickReplies.deleteTitle'),
      message: t('quickReplies.deleteMessage'),
      confirmLabel: t('common.delete'),
      variant: 'danger',
      onConfirm: async () => {
        try {
          await removeReplyOnApi(role, index);
          haptic.medium();
          show(t('quickReplies.deleted'), 'info');
        } catch {
          show(t('quickReplies.deleteError'), 'error');
        }
      } });
  };

  const title = role === 'seller' ? t('quickReplies.titleSeller') : t('quickReplies.titleBuyer');
  const subtitle =
    role === 'seller'
      ? t('quickReplies.subtitleSeller')
      : t('quickReplies.subtitleBuyer');

  const modalTitle = editingIndex !== null ? t('quickReplies.editTitle') : t('quickReplies.newTitle');

  const renderReply = ({ item: reply, index }: { item: QuickReply; index: number }) => (
    <View>
      <View style={styles.replyRow}>
        <Pressable
          onPress={() => openEdit(index)}
          style={styles.replyBody}
          accessibilityRole="button"
          accessibilityLabel={t('quickReplies.editA11y', { index: index + 1, title: reply.title })}
        >
          <Text style={styles.replyTitle} numberOfLines={1}>{reply.title}</Text>
          <Text style={styles.replyText} numberOfLines={2}>{reply.message}</Text>
        </Pressable>
        <AnimatedPressable
          onPress={() => openEdit(index)}
          scaleValue={0.9}
          hapticFeedback="light"
          disabled={isOffline}
          accessibilityLabel={t('quickReplies.editIconA11y', { index: index + 1 })}
          accessibilityRole="button"
          style={styles.iconBtn}
        >
          <AppIcon name="create" size="md" color={isOffline ? 'textMuted' : 'textSecondary'} accessible={false} />
        </AnimatedPressable>
        <AnimatedPressable
          onPress={() => handleDelete(index)}
          scaleValue={0.9}
          hapticFeedback="medium"
          disabled={isOffline}
          accessibilityLabel={t('quickReplies.deleteIconA11y', { index: index + 1 })}
          accessibilityRole="button"
          style={styles.iconBtn}
        >
          <AppIcon name="trash" size="md" color="dangerText" accessible={false} />
        </AnimatedPressable>
      </View>
      {index < replies.length - 1 && <View style={styles.divider} />}
    </View>
  );

  return (
    <>
    <FlagshipScreen
      scrollEnabled={false}
      header={
        <FlagshipHeader
          title={title}
          subtitle={subtitle}
          onBack={() => navigation.goBack()}
          rightAction={
            <AnimatedPressable
              onPress={openAdd}
              scaleValue={0.9}
              hapticFeedback="medium"
              disabled={loading || quickRepliesLoadFailed || isOffline}
              accessibilityLabel={t('quickReplies.addA11y')}
              accessibilityRole="button"
              accessibilityState={{ disabled: loading || quickRepliesLoadFailed || isOffline }}
              style={styles.addHeaderBtn}
            >
              <AppIcon name="add" size="md" color={isOffline ? 'textMuted' : 'textPrimary'} accessible={false} />
            </AnimatedPressable>
          }
        />
      }
    >
      {isOffline ? (
        <View style={styles.offlineNotice}>
          <AppIcon name="cloud-offline-outline" size="sm" color="textMuted" accessible={false} />
          <Text style={styles.offlineNoticeText}>
            {t('quickReplies.offlineNotice')}
          </Text>
        </View>
      ) : null}
      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="small" color={colors.textMuted} />
        </View>
      ) : quickRepliesLoadFailed ? (
        <FlagshipState
          variant="error"
          title={t('quickReplies.loadError')}
          subtitle={t('quickReplies.loadErrorSubtitle')}
          actionLabel={t('common.retry')}
          onAction={retryLoad}
        />
      ) : replies.length === 0 ? (
        <FlagshipState
          variant="empty"
          icon="chatbubble-ellipses-outline"
          title={t('quickReplies.emptyTitle')}
          subtitle={t('quickReplies.emptySubtitle')}
          actionLabel={isOffline ? undefined : t('quickReplies.emptyCta')}
          onAction={isOffline ? undefined : openAdd}
        />
      ) : (
        <View style={styles.list}>
          <FlashList
            data={replies}
            keyExtractor={(item) => item.id}
            renderItem={renderReply}
            showsVerticalScrollIndicator={false}
          />
        </View>
      )}
    </FlagshipScreen>

    {/* Add / Edit modal */}

    <Modal
      visible={modalOpen}
      transparent
      animationType="fade"
      onRequestClose={closeModal}
    >
      <Pressable style={styles.modalOverlay} onPress={closeModal} accessibilityRole="button">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalAvoid}
        >
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()} accessibilityRole="button">
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{modalTitle}</Text>
              <AnimatedPressable
                onPress={closeModal}
                scaleValue={0.9}
                hapticFeedback="light"
                accessibilityLabel={t('quickReplies.closeEditorA11y')}
                accessibilityRole="button"
                style={styles.modalCloseBtn}
              >
                <AppIcon name="close" size="md" color="textSecondary" accessible={false} />
              </AnimatedPressable>
            </View>

            <Text style={styles.fieldLabel}>{t('quickReplies.fieldTitle')}</Text>
            <TextInput
              style={[styles.field, styles.fieldSingle, validationError && styles.fieldError]}
              value={draftTitle}
              onChangeText={setDraftTitle}
              placeholder={t('quickReplies.fieldTitlePlaceholder')}
              placeholderTextColor={colors.textMuted}
              autoFocus
              maxLength={MAX_TITLE_LEN}
              accessibilityLabel={t('quickReplies.fieldTitleA11y')}
            />
            <View style={styles.fieldMetaRow}>
              {validationError && trimmedTitle.length === 0 ? (
                <Text style={styles.fieldErrorText}>{validationError}</Text>
              ) : (
                <Text style={styles.fieldHint}>{t('quickReplies.fieldTitleHint')}</Text>
              )}
              <Text style={styles.charCount}>{draftTitle.length}/{MAX_TITLE_LEN}</Text>
            </View>

            <Text style={[styles.fieldLabel, { marginTop: Space.md }]}>{t('quickReplies.fieldMessage')}</Text>
            <TextInput
              style={[styles.field, validationError && styles.fieldError]}
              value={draftMessage}
              onChangeText={setDraftMessage}
              placeholder={t('quickReplies.fieldMessagePlaceholder')}
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={MAX_MSG_LEN}
              textAlignVertical="top"
              accessibilityLabel={t('quickReplies.fieldMessageA11y')}
            />
            <View style={styles.fieldMetaRow}>
              {validationError && trimmedTitle.length > 0 ? (
                <Text style={styles.fieldErrorText}>{validationError}</Text>
              ) : (
                <Text style={styles.fieldHint}>{t('quickReplies.fieldMessageHint')}</Text>
              )}
              <Text style={styles.charCount}>{draftMessage.length}/{MAX_MSG_LEN}</Text>
            </View>

            <View style={styles.modalActions}>
              <AnimatedPressable
                onPress={closeModal}
                scaleValue={0.96}
                hapticFeedback="light"
                accessibilityLabel={t('common.cancel')}
                accessibilityRole="button"
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelText}>{t('common.cancel')}</Text>
              </AnimatedPressable>
              <AnimatedPressable
                onPress={handleSave}
                scaleValue={0.96}
                hapticFeedback="medium"
                disabled={!!validationError || submitting || isOffline}
                accessibilityLabel={editingIndex !== null ? t('quickReplies.saveA11y') : t('quickReplies.addReplyA11y')}
                accessibilityRole="button"
                accessibilityState={{ disabled: !!validationError || submitting || isOffline }}
                style={[styles.modalSaveBtn, (!!validationError || submitting || isOffline) && styles.modalSaveDisabled]}
              >
                <Text style={styles.modalSaveText}>
                  {editingIndex !== null ? t('quickReplies.save') : t('quickReplies.add')}
                </Text>
              </AnimatedPressable>
            </View>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>

    <ConfirmationSheet
      visible={confirmSheet.visible}
      onDismiss={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
      title={confirmSheet.title}
      message={confirmSheet.message}
      confirmLabel={confirmSheet.confirmLabel ?? t('common.confirm')}
      variant={confirmSheet.variant ?? 'default'}
      onConfirm={confirmSheet.onConfirm}
    />
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    addHeaderBtn: {
      width: Control.hit,
      height: Control.hit,
      alignItems: 'center',
      justifyContent: 'center' },
    offlineNotice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs + 2,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    offlineNoticeText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    loadingWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Space.xxl },
    list: {
      flex: 1,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border },
    replyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: Space.sm + 2,
      paddingLeft: Space.md,
      paddingRight: Space.sm,
      minHeight: Control.row + Space.sm,
      gap: Space.xs },
    replyBody: {
      flex: 1 },
    replyTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      marginBottom: Space.xxs },
    replyText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      lineHeight: TypographyV2.meta.lineHeight },
    iconBtn: {
      width: Control.hit,
      height: Control.hit,
      alignItems: 'center',
      justifyContent: 'center' },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginLeft: Space.md },
    // Modal
    modalOverlay: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'flex-end' },
    modalAvoid: {
      flex: 1,
      justifyContent: 'flex-end' },
    modalSheet: {
      backgroundColor: colors.background,
      borderTopLeftRadius: Radius.xl,
      borderTopRightRadius: Radius.xl,
      padding: Space.lg,
      paddingBottom: Space.xxl },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Space.md },
    modalTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing },
    modalCloseBtn: {
      width: Control.hit,
      height: Control.hit,
      alignItems: 'center',
      justifyContent: 'center' },
    fieldLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: 0.5,
      marginBottom: Space.xs + 2 },
    field: {
      minHeight: Space.xxl * 2,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      borderRadius: Radius.md,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm + 2,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      backgroundColor: colors.surface },
    fieldSingle: {
      minHeight: Control.row },
    fieldError: {
      borderColor: colors.danger },
    fieldMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: Space.xs,
      gap: Space.sm },
    fieldHint: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    fieldErrorText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.dangerText },
    charCount: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    modalActions: {
      flexDirection: 'row',
      gap: Space.sm,
      marginTop: Space.lg },
    modalCancelBtn: {
      flex: 1,
      minHeight: Control.row,
      borderRadius: Radius.full,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center' },
    modalCancelText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },
    modalSaveBtn: {
      flex: 1,
      minHeight: Control.row,
      borderRadius: Radius.full,
      backgroundColor: colors.textPrimary,
      alignItems: 'center',
      justifyContent: 'center' },
    modalSaveDisabled: {
      opacity: 0.4 },
    modalSaveText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textInverse } });
}
