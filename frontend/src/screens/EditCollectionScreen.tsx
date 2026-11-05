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

type Props = NativeStackScreenProps<RootStackParamList, 'EditCollection'>;

export default function EditCollectionScreen({ navigation, route }: Props) {
  const { collectionId } = route.params ?? {};
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { show } = useToast();
  const haptic = useHaptic();

  const collections = useStore((state) => state.collections);
  const updateCollectionOnApi = useStore((state) => state.updateCollectionOnApi);
  const deleteCollectionOnApi = useStore((state) => state.deleteCollectionOnApi);

  const collection = useMemo(
    () => collections.find((c) => c.id === collectionId),
    [collections, collectionId]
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
  }>({ visible: false, title: '', message: '', confirmLabel: 'Confirm', cancelLabel: 'Cancel', onConfirm: () => {}, variant: 'default' });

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
      show('Collection updated', 'success');
      setIsSaving(false);
      navigation.goBack();
    } catch {
      setIsSaving(false);
      show('Unable to update collection. Check your connection.', 'error');
    }
  }, [canSave, collectionId, haptic, name, description, isPrivate, updateCollectionOnApi, show, navigation]);

  const handleDelete = useCallback(() => {
    haptic.heavy();
    setConfirmSheet({
      visible: true,
      title: 'Delete collection?',
      message: `This will permanently delete "${collection?.name}". Items in your Saved will not be affected.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      variant: 'danger',
      onConfirm: async () => {
        if (collectionId) {
          try {
            await deleteCollectionOnApi(collectionId);
            show('Collection deleted', 'info');
            navigation.navigate('Closet');
          } catch {
            show('Unable to delete collection. Try again.', 'error');
          }
        }
      } });
  }, [collection, collectionId, deleteCollectionOnApi, haptic, show, navigation]);

  // Unsaved-changes guard — same discard-confirm pattern as EditGroupScreen:
  // edits in flight get a danger-variant sheet before navigation drops them.
  const handleBack = useCallback(() => {
    if (hasChanges) {
      setConfirmSheet({
        visible: true,
        title: 'Discard changes?',
        message: 'Your collection edits have not been saved.',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        variant: 'danger',
        onConfirm: () => navigation.goBack() });
      return;
    }
    navigation.goBack();
  }, [hasChanges, navigation]);

  if (!collection) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title="Edit collection"
            onBack={() => navigation.goBack()}
          />
        }
      >
        <EmptyState
          icon="folder-open-outline"
          title="Collection not found"
          ctaLabel="Go back"
          onCtaPress={() => navigation.goBack()}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title="Edit collection"
          onBack={handleBack}
          rightAction={
            <AnimatedPressable
              onPress={handleSave}
              disabled={!canSave}
              activeOpacity={0.7}
              scaleValue={0.95}
              hapticFeedback="light"
              accessibilityLabel="Save changes"
              accessibilityRole="button"
            >
              <Text style={[styles.headerAction, !canSave && styles.headerActionDisabled]}>
                Save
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
            <Text style={styles.label}>Name</Text>
            <AppInput
              value={name}
              onChangeText={setName}
              placeholder="Collection name"
              autoFocus
              maxLength={40}
              accessibilityLabel="Collection name input"
            />
            <Text style={styles.charCount}>{name.length}/40</Text>
          </View>

          <View style={styles.flatSection}>
            <Text style={styles.label}>Description</Text>
            <AppInput
              value={description}
              onChangeText={setDescription}
              placeholder="Describe your collection"
              multiline
              maxLength={200}
              inputContainerStyle={styles.textArea}
              accessibilityLabel="Collection description input"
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
                <Text style={styles.toggleLabel}>Private collection</Text>
              </View>
              <AnimatedPressable
                onPress={() => {
                  haptic.light();
                  setIsPrivate((v) => !v);
                }}
                activeOpacity={0.7}
                scaleValue={0.92}
                accessibilityLabel="Toggle private collection"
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
              accessibilityLabel={`Manage items, ${itemCount} item${itemCount !== 1 ? 's' : ''} in collection`}
              accessibilityRole="button"
            >
              <AppIcon name="list-outline" size="compact" color="textSecondary" decorative />
              <View style={styles.manageItemsText}>
                <Text style={styles.manageItemsLabel}>Manage items</Text>
              </View>
              <AppIcon concept="chevron-right" size="compact" color="textMuted" decorative />
            </AnimatedPressable>

          <View style={styles.dangerSection}>
            <AppButton
              title="Delete collection"
              variant="secondary"
              size="lg"
              icon={<AppIcon concept="delete" size="compact" color="dangerText" decorative />}
              titleStyle={{ color: colors.dangerText }}
              style={styles.deleteBtn}
              onPress={handleDelete}
              hapticFeedback="heavy"
              accessibilityLabel="Delete collection"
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
  textArea: {
    minHeight: Space.xl + Space.xxl,
    textAlignVertical: 'top' },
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
    paddingHorizontal: Space.xs - 1 },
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
  deleteBtn: {
    borderColor: colors.danger } });
}