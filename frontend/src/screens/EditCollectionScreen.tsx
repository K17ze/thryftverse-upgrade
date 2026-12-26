import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppIcon } from '../components/common/AppIcon';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useAppTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/ThemeContext';
import { Control, Elevation, HitSlop, Radius, Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppButton } from '../components/ui/AppButton';
import { AppInput } from '../components/ui/AppInput';
import { EmptyState } from '../components/EmptyState';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { useHaptic } from '../hooks/useHaptic';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { parseApiError } from '../lib/apiClient';

type Props = NativeStackScreenProps<RootStackParamList, 'EditCollection'>;

export default function EditCollectionScreen({ navigation, route }: Props) {
  const { collectionId } = route.params ?? {};
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { show } = useToast();
  const { t } = useAppTranslation('collection');
  const haptic = useHaptic();

  const collections = useStore((state) => state.collections);
  // Migration 434 — archived collections live in their own list; the edit
  // screen resolves either so an archived collection is still editable and
  // restorable from here.
  const archivedCollections = useStore((state) => state.archivedCollections);
  const archiveCollectionOnApi = useStore((state) => state.archiveCollectionOnApi);
  const unarchiveCollectionOnApi = useStore((state) => state.unarchiveCollectionOnApi);
  const updateCollectionOnApi = useStore((state) => state.updateCollectionOnApi);
  const deleteCollectionOnApi = useStore((state) => state.deleteCollectionOnApi);

  const collection = useMemo(
    // Migration 434 — an archived collection resolves from the archive list
    // too, so its edit screen (and restore action) is reachable from the grid.
    () => collections.find((c) => c.id === collectionId)
      ?? archivedCollections.find((c) => c.id === collectionId),
    [collections, archivedCollections, collectionId]
  );

  const isArchived = useMemo(
    () => archivedCollections.some((c) => c.id === collectionId),
    [archivedCollections, collectionId]
  );

  const itemCount = useMemo(
    () => collection?.itemIds?.length ?? 0,
    [collection]
  );

  const [name, setName] = useState(collection?.name ?? '');
  const [description, setDescription] = useState(collection?.description ?? '');
  const [isPrivate, setIsPrivate] = useState(collection?.isPrivate ?? false);
  const [isSaving, setIsSaving] = useState(false);

  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
    variant: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', confirmLabel: '', cancelLabel: '', onConfirm: () => {}, variant: 'default' });

  const hasChanges =
    name.trim() !== (collection?.name ?? '').trim() ||
    description.trim() !== (collection?.description ?? '').trim() ||
    isPrivate !== (collection?.isPrivate ?? false);

  const canSave = name.trim().length > 0 && hasChanges && !isSaving;

  const handleSave = useCallback(async () => {
    if (!canSave || !collectionId) return;
    haptic.medium();
    setIsSaving(true);

    try {
      await updateCollectionOnApi(collectionId, {
        name: name.trim(),
        description: description.trim() || null,
        isPrivate });
      show(t('edit.toastUpdated'), 'success');
      setIsSaving(false);
      navigation.goBack();
    } catch (error) {
      setIsSaving(false);
      // The server's name-uniqueness rule (eBay
      // bc_watch_common_list_rename_name_not_unique grammar) gets its own
      // honest line on a rename collision.
      show(
        parseApiError(error).code === 'COLLECTION_NAME_IN_USE'
          ? t('edit.toastNameInUse')
          : t('edit.updateFailed'),
        'error',
      );
    }
  }, [canSave, collectionId, haptic, name, description, isPrivate, updateCollectionOnApi, show, t, navigation]);

  const handleDelete = useCallback(() => {
    haptic.heavy();
    setConfirmSheet({
      visible: true,
      title: t('deleteConfirmTitle'),
      message: t('deleteConfirmBody', { name: collection?.name ?? '' }),
      confirmLabel: t('common:buttons.delete'),
      cancelLabel: t('common:buttons.cancel'),
      variant: 'danger',
      onConfirm: async () => {
        if (collectionId) {
          try {
            await deleteCollectionOnApi(collectionId);
            show(t('toastDeleted'), 'info');
            navigation.navigate('Closet');
          } catch {
            show(t('deleteFailed'), 'error');
          }
        }
      } });
  }, [collection, collectionId, deleteCollectionOnApi, haptic, show, t, navigation]);

  // Unsaved-changes guard — same discard-confirm pattern as EditGroupScreen:
  // edits in flight get a danger-variant sheet before navigation drops them.
  // Migration 434 — archive is reversible, so it gets no confirmation sheet:
  // one tap archives (or restores) with a toast, the same S1 grammar as the
  // delete sheet's cancel path. The row moves between the two store lists.
  const [isArchiving, setIsArchiving] = useState(false);
  const handleToggleArchive = useCallback(async () => {
    if (!collectionId || isArchiving) return;
    haptic.medium();
    setIsArchiving(true);
    try {
      if (isArchived) {
        await unarchiveCollectionOnApi(collectionId);
        show(t('edit.toastUnarchived'), 'success');
      } else {
        await archiveCollectionOnApi(collectionId);
        show(t('edit.toastArchived'), 'success');
      }
      setIsArchiving(false);
      navigation.navigate('Closet');
    } catch {
      setIsArchiving(false);
      show(t('edit.archiveFailed'), 'error');
    }
  }, [collectionId, isArchiving, isArchived, haptic, unarchiveCollectionOnApi, archiveCollectionOnApi, show, t, navigation]);

  const handleBack = useCallback(() => {
    if (hasChanges) {
      setConfirmSheet({
        visible: true,
        title: t('edit.discardTitle'),
        message: t('edit.discardBody'),
        confirmLabel: t('edit.discardCta'),
        cancelLabel: t('edit.keepEditing'),
        variant: 'danger',
        onConfirm: () => navigation.goBack() });
      return;
    }
    navigation.goBack();
  }, [hasChanges, navigation, t]);

  if (!collection) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('edit.title')}
            onBack={() => navigation.goBack()}
          />
        }
      >
        <EmptyState
          icon="folder-open-outline"
          title={t('notFoundTitle')}
          subtitle={t('notFoundBody')}
          ctaLabel={t('common:accessibility.goBack')}
          onCtaPress={() => navigation.goBack()}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('edit.title')}
          onBack={handleBack}
          rightAction={
            <AnimatedPressable
              onPress={handleSave}
              disabled={!canSave}
              activeOpacity={0.7}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityLabel={t('edit.saveA11y')}
              accessibilityRole="button"
            >
              <Text style={[styles.headerAction, !canSave && styles.headerActionDisabled]}>
                {t('common:buttons.save')}
              </Text>
            </AnimatedPressable>
          }
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
          <View style={styles.flatSection}>
            <Text style={styles.label}>{t('form.nameLabel')}</Text>
            <AppInput
              value={name}
              onChangeText={setName}
              placeholder={t('form.namePlaceholder')}
              autoFocus
              maxLength={40}
              accessibilityLabel={t('form.nameA11y')}
            />
            <Text style={styles.charCount}>{name.length}/40</Text>
          </View>

          <View style={styles.flatSection}>
            <Text style={styles.label}>{t('form.descriptionLabel')}</Text>
            <AppInput
              value={description}
              onChangeText={setDescription}
              placeholder={t('form.descriptionPlaceholder')}
              multiline
              maxLength={200}
              minRows={3}
              accessibilityLabel={t('form.descriptionA11y')}
            />
            <Text style={styles.charCount}>{description.length}/200</Text>
          </View>

          <View style={styles.flatSection}>
            <View style={styles.toggleRow}>
              <AppIcon
                name={isPrivate ? 'lock' : 'lockOpen'}
                size="md"
                color="textSecondary"
                decorative
              />
              <View style={styles.toggleText}>
                <Text style={styles.toggleLabel}>{t('form.privateLabel')}</Text>
              </View>
              <AnimatedPressable
                onPress={() => {
                  haptic.light();
                  setIsPrivate((v) => !v);
                }}
                activeOpacity={0.7}
                scaleValue={0.97}
                accessibilityLabel={t('form.privateA11y')}
                accessibilityRole="switch"
                accessibilityState={{ checked: isPrivate }}
                hitSlop={HitSlop.around(IconSize.compact)}
              >
                <View style={[styles.togglePill, isPrivate && styles.togglePillActive]}>
                  <View style={[styles.toggleKnob, isPrivate && styles.toggleKnobActive]} />
                </View>
              </AnimatedPressable>
            </View>
          </View>

          {/* Manage items link — navigates to ManageCollectionItemsScreen */}
            <AnimatedPressable
              style={styles.manageItemsRow}
              onPress={() => { haptic.light(); navigation.navigate('ManageCollectionItems', { collectionId }); }}
              activeOpacity={0.85}
              hapticFeedback="light"
              accessibilityLabel={t('edit.manageItemsA11y', { count: itemCount })}
              accessibilityRole="button"
            >
              <AppIcon name="list-outline" size="compact" color="textSecondary" decorative />
              <View style={styles.manageItemsText}>
                <Text style={styles.manageItemsLabel}>{t('manageItems')}</Text>
              </View>
              <AppIcon concept="chevron-right" size="compact" color="textMuted" decorative />
            </AnimatedPressable>

          {/* Migration 434 — archive/restore row. Archive is the honest
              alternative to delete for a collection no longer browsed:
              reversible, one tap, toast-confirmed (S1). */}
          <View style={styles.flatSection}>
            <AppButton
              title={isArchived ? t('edit.unarchiveLabel') : t('edit.archiveLabel')}
              variant="secondary"
              size="lg"
              icon={<AppIcon name={isArchived ? 'archive-outline' : 'archive'} size="compact" color="textSecondary" decorative />}
              style={styles.archiveBtn}
              onPress={() => void handleToggleArchive()}
              loading={isArchiving}
              accessibilityLabel={isArchived ? t('edit.unarchiveA11y') : t('edit.archiveA11y')}
            />
          </View>

          <View style={styles.dangerSection}>
            <AppButton
              title={t('edit.deleteLabel')}
              variant="secondary"
              size="lg"
              icon={<AppIcon concept="delete" size="compact" color="dangerText" decorative />}
              titleStyle={{ color: colors.dangerText }}
              style={styles.deleteBtn}
              onPress={handleDelete}
              hapticFeedback="heavy"
              accessibilityLabel={t('edit.deleteA11y')}
            />
          </View>
      </KeyboardAwareScrollView>

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((s) => ({ ...s, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel}
        cancelLabel={confirmSheet.cancelLabel}
        onConfirm={() => { confirmSheet.onConfirm(); setConfirmSheet((s) => ({ ...s, visible: false })); }}
        variant={confirmSheet.variant}
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  content: {
    flex: 1 },
  scrollContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    paddingBottom: Space.xl,
    gap: Space.md },
  headerAction: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing },
  headerActionDisabled: {
    color: colors.textMuted },
  flatSection: {
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  label: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginBottom: Space.sm },
  charCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    textAlign: 'right',
    marginTop: Space.xs },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smMd },
  toggleText: {
    flex: 1 },
  toggleLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing },
  togglePill: {
    width: Space.xxl,
    height: Space.lg + Space.xs,
    borderRadius: Radius.xl,
    backgroundColor: colors.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    justifyContent: 'center',
    paddingHorizontal: Space.xxsXs },
  togglePillActive: {
    backgroundColor: colors.textPrimary,
    borderColor: colors.textPrimary },
  toggleKnob: {
    width: Control.iconCompact + 2,
    height: Control.iconCompact + 2,
    borderRadius: Radius.lg,
    backgroundColor: colors.background,
    ...Elevation.card },
  toggleKnobActive: {
    alignSelf: 'flex-end' },
  manageItemsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md,
    minHeight: Control.row },
  manageItemsText: {
    flex: 1 },
  manageItemsLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing },
  dangerSection: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg },
  // Migration 434 — the archive row keeps the standard field outline; only
  // the delete below it carries the danger border.
  archiveBtn: {
    borderColor: colors.border },
  deleteBtn: {
    borderColor: colors.danger } });
}
