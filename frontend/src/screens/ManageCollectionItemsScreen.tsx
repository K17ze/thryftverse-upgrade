import React, { useMemo, useCallback, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppIcon } from '../components/common/AppIcon';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useBackendData } from '../context/BackendDataContext';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, AspectRatio, Stroke, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { CachedImage } from '../components/CachedImage';
import { EmptyState } from '../components/EmptyState';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { BodyEmphasis, Caption } from '../components/ui/Text';
import { openProductDetail } from '../platform/product/openProductDetail';
import {useCollectionMembers} from '../hooks/useCollectionMembers';
import {moveMember} from '../../../packages/domain/collectionOrder';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { isRequestNotSent } from '../lib/requestOutcome';

type Props = NativeStackScreenProps<RootStackParamList, 'ManageCollectionItems'>;

export default function ManageCollectionItemsScreen({ navigation, route }: Props) {
  const { colors } = useAppTheme();
  const { collectionId } = route.params ?? {};
  const haptic = useHaptic();
  const { show } = useToast();
  const { t } = useAppTranslation('collection');
  const { formatFromFiat } = useFormattedPrice();

  const collections = useStore((state) => state.collections);
  const removeFromCollectionOnApi = useStore((state) => state.removeFromCollectionOnApi);
  const addToCollectionOnApi = useStore((state) => state.addToCollectionOnApi);
  const savedProducts = useStore((state) => state.savedProducts);
  const { listings } = useBackendData();

  const collection = useMemo(
    () => collections.find((c) => c.id === collectionId),
    [collections, collectionId]
  );

  const members=useCollectionMembers(collection?.itemIds??[],listings);
  const collectionItems=members.items;
  // Membership writes and reorder both replace the authoritative collection
  // projection. Serialize actions on this screen so a late response cannot
  // overwrite a second action that was started from the same snapshot.
  const mutationLock = useRef(false);
  const [mutationPending, setMutationPending] = useState(false);
  const beginMutation = useCallback(() => {
    if (mutationLock.current) return false;
    mutationLock.current = true;
    setMutationPending(true);
    return true;
  }, []);
  const endMutation = useCallback(() => {
    mutationLock.current = false;
    setMutationPending(false);
  }, []);
  const reorder=async (id:string,offset:number)=>{
    if(!collection||!beginMutation())return;
    try {await useStore.getState().reorderCollectionOnApi(collectionId,moveMember(collection.itemIds,id,offset));}
    catch(error){show(isRequestNotSent(error)?t('manage.orderSaveOffline'):t('manage.orderSaveFailed'),'error');}
    finally{endMutation();}
  };

  // Saved items not yet in this collection — available to add
  const availableToAdd = useMemo(
    () => listings.filter(
      (l) => savedProducts.includes(l.id) && !(collection?.itemIds?.includes(l.id) ?? false)
    ),
    [listings, savedProducts, collection]
  );

  const [removingIds, setRemovingIds] = useState<Set<string>>(new Set());
  const [addingIds, setAddingIds] = useState<Set<string>>(new Set());

  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
    variant: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', confirmLabel: '', cancelLabel: '', onConfirm: () => {}, variant: 'default' });

  const styles = useMemo(() => createStyles(colors), [colors]);

  const handleRemove = useCallback((itemId: string, itemTitle: string) => {
    if (mutationLock.current) return;
    haptic.medium();
    setConfirmSheet({
      visible: true,
      title: t('manage.removeConfirmTitle'),
      message: t('manage.removeConfirmBody', { title: itemTitle }),
      confirmLabel: t('manage.removeCta'),
      cancelLabel: t('common:buttons.cancel'),
      variant: 'danger',
      onConfirm: async () => {
        if (!beginMutation()) return;
        setRemovingIds((prev) => new Set(prev).add(itemId));
        try {
          await removeFromCollectionOnApi(collectionId, itemId);
          show(t('manage.toastRemoved'), 'info');
        } catch (error) {
          show(isRequestNotSent(error) ? t('manage.removeOffline') : t('manage.removeFailed'), 'error');
        } finally {
          setRemovingIds((prev) => {
            const next = new Set(prev);
            next.delete(itemId);
            return next;
          });
          endMutation();
        }
      } });
  }, [beginMutation, collectionId, endMutation, haptic, removeFromCollectionOnApi, show, t]);

  const handleAdd = useCallback(async (itemId: string) => {
    if (!beginMutation()) return;
    haptic.light();
    setAddingIds((prev) => new Set(prev).add(itemId));
    try {
      await addToCollectionOnApi(collectionId, itemId);
      show(t('manage.toastAdded'), 'success');
    } catch (error) {
      show(isRequestNotSent(error) ? t('manage.addOffline') : t('manage.addFailed'), 'error');
    } finally {
      setAddingIds((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
      endMutation();
    }
  }, [beginMutation, haptic, collectionId, addToCollectionOnApi, endMutation, show, t]);

  if (!collection) {
    return (
      <FlagshipScreen
        header={<FlagshipHeader title={t('manage.title')} onBack={() => navigation.goBack()} />}
        scrollEnabled={false}
      >
        <EmptyState
          icon="alert-circle-outline"
          title={t('notFoundTitle')}
          subtitle={t('notFoundBody')}
          ctaLabel={t('common:accessibility.goBack')}
          onCtaPress={() => navigation.goBack()}
        />
      </FlagshipScreen>
    );
  }

  const renderItem = ({ item }: { item: typeof collectionItems[0] }) => {
    const isRemoving = removingIds.has(item.id);
    return (
      <View style={[styles.row, isRemoving && styles.rowRemoving]}>
        <AnimatedPressable
          style={styles.itemInfo}
          onPress={() => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, sourceSurface: 'ManageCollectionItems' })}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={`${item.title}, ${formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}${item.brand ? `, ${item.brand}` : ''}`}
        >
          {item.images?.[0] ? (
            <CachedImage uri={item.images[0]} style={styles.thumb} contentFit="cover" />
          ) : (
            <View style={styles.thumbEmpty}>
              <AppIcon concept="image" size="compact" color="textMuted" decorative />
            </View>
          )}
          <View style={styles.rowBody}>
            <BodyEmphasis numberOfLines={1}>{item.title}</BodyEmphasis>
            <Caption color={colors.textMuted}>{item.brand}</Caption>
          </View>
          <Text style={styles.rowPrice} numberOfLines={1}>
            {formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}
          </Text>
        </AnimatedPressable>
        <View>
          {([-1, 1] as const).map((offset) => {
            const disabled = mutationPending || (offset === -1
              ? collection.itemIds.indexOf(item.id) === 0
              : collection.itemIds.indexOf(item.id) === collection.itemIds.length - 1);
            return (
              <Pressable
                key={offset}
                style={styles.reorderBtn}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={t(offset === -1 ? 'manage.moveEarlierA11y' : 'manage.moveLaterA11y', { title: item.title })}
                accessibilityState={{ disabled }}
                onPress={(event) => { event.stopPropagation(); void reorder(item.id, offset); }}
              >
                <AppIcon concept={offset === -1 ? 'chevron-up' : 'chevron-down'} size="compact" color={disabled ? 'textMuted' : 'brand'} decorative />
              </Pressable>
            );
          })}
        </View>
        <AnimatedPressable
          style={styles.removeBtn}
          onPress={(event) => { event.stopPropagation(); handleRemove(item.id, item.title); }}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          disabled={mutationPending}
          accessibilityLabel={t('manage.itemRemoveA11y', { title: item.title })}
          accessibilityRole="button"
          accessibilityState={{ disabled: mutationPending, busy: isRemoving }}
        >
          <AppIcon concept="delete" size="compact" color="dangerText" decorative />
        </AnimatedPressable>
      </View>
    );
  };

  const renderAvailableItem = ({ item }: { item: typeof availableToAdd[0] }) => {
    const isAdding = addingIds.has(item.id);
    return (
      <View style={styles.row}>
        <Pressable
          style={styles.availableInfo}
          onPress={() => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, sourceSurface: 'ManageCollectionAdd' })}
          accessibilityRole="button"
          accessibilityLabel={`${item.title}, ${formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}`}
        >
          {item.images?.[0] ? (
            <CachedImage uri={item.images[0]} style={styles.thumb} contentFit="cover" />
          ) : (
            <View style={styles.thumbEmpty}>
              <AppIcon concept="image" size="compact" color="textMuted" decorative />
            </View>
          )}
          <View style={styles.rowBody}>
            <BodyEmphasis numberOfLines={1}>{item.title}</BodyEmphasis>
            <Caption color={colors.textMuted}>{item.brand}</Caption>
          </View>
        </Pressable>
        <Text style={styles.rowPrice} numberOfLines={1}>
          {formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}
        </Text>
        <AnimatedPressable
          style={[styles.addBtn, isAdding && styles.addBtnLoading]}
          onPress={() => void handleAdd(item.id)}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          disabled={mutationPending}
          accessibilityLabel={t('manage.itemAddA11y', { title: item.title })}
          accessibilityRole="button"
          accessibilityState={{ disabled: mutationPending, busy: isAdding }}
        >
          <AppIcon name={isAdding ? 'hourglass-outline' : 'add-circle-outline'} size="md" color="brand" decorative />
        </AnimatedPressable>
      </View>
    );
  };

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('manage.title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {(members.loading || members.unavailableIds.length > 0) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common:buttons.retry')}
            onPress={() => void members.refresh()}
          >
            <Text style={styles.partialNotice}>
              {members.loading ? t('detail.loadingItems') : t('unavailableItems', { count: members.unavailableIds.length })}
            </Text>
          </Pressable>
        )}
        {/* Items in collection */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{t('manage.inCollection')}</Text>
          <Text style={styles.sectionCount}>
            {t('count', { count: collectionItems.length })}
          </Text>
        </View>

        {collectionItems.length === 0 ? (
          <EmptyState
            icon="folder-open-outline"
            title={t('manage.emptyTitle')}
            subtitle={t('manage.emptyBody')}
          />
        ) : (
          <View style={styles.listContent}>
            {collectionItems.map((item, idx) => (
              <React.Fragment key={item.id}>
                {renderItem({ item })}
                {idx < collectionItems.length - 1 && <View style={styles.separator} />}
              </React.Fragment>
            ))}
          </View>
        )}

        {/* Available to add from saved items */}
        {availableToAdd.length > 0 && (
          <View style={styles.availableSection}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t('manage.addFromSaved')}</Text>
              <Text style={styles.sectionCount}>
                {t('availableCount', { count: availableToAdd.length })}
              </Text>
            </View>
            <View style={styles.listContent}>
              {availableToAdd.map((item, idx) => (
                <React.Fragment key={item.id}>
                  {renderAvailableItem({ item })}
                  {idx < availableToAdd.length - 1 && <View style={styles.separator} />}
                </React.Fragment>
              ))}
            </View>
          </View>
        )}
      </ScrollView>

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
  // 3:4 portrait thumbnail — media-first scanning matches the closet mosaic
  // geometry so the management surface feels continuous with the collection
  // detail grid (AGENTS.md §4 media storytelling, §14 state completeness).
  const THUMB_W = Space.xxl + Space.sm; // 56pt
  const THUMB_H = Math.round(THUMB_W / AspectRatio.portrait); // ~75pt
  return StyleSheet.create({
    scroll: {
      flex: 1 },
    scrollContent: {
      paddingBottom: Space.xxl },
    // Partial-data row: some saved items could not be resolved, and tapping it
    // re-issues that load. It is a control, so it declares the same 48pt row box
    // every other tappable row on this screen uses rather than a bare text line.
    partialNotice: {
      minHeight: Control.row,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.md,
      paddingTop: Space.md,
      paddingBottom: Space.sm },
    sectionTitle: {
      fontSize: TypographyV2.label.size,
      fontFamily: TypographyV2.label.fontFamily,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: TypographyV2.label.letterSpacing },
    sectionCount: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    listContent: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.lg },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      paddingVertical: Space.smMd,
      minHeight: Control.row },
    rowRemoving: {
      opacity: 0.5 },
    availableInfo: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      flex: 1 },
    itemInfo: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md },
    thumb: {
      width: THUMB_W,
      height: THUMB_H,
      borderRadius: Radius.sm,
      backgroundColor: colors.surfaceAlt,
      overflow: 'hidden' },
    thumbEmpty: {
      width: THUMB_W,
      height: THUMB_H,
      borderRadius: Radius.sm,
      backgroundColor: colors.surfaceAlt,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border },
    rowBody: {
      flex: 1,
      gap: Space.xxs },
    rowPrice: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.body.letterSpacing },
    removeBtn: {
      width: Space.xlXxl,
      height: Space.xlXxl,
      borderRadius: Radius.md,
      backgroundColor: 'transparent',
      justifyContent: 'center',
      alignItems: 'center' },
    reorderBtn: {
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.md,
      backgroundColor: 'transparent',
      justifyContent: 'center',
      alignItems: 'center' },
    addBtn: {
      width: Space.xlXxl,
      height: Space.xlXxl,
      borderRadius: Radius.md,
      backgroundColor: 'transparent',
      justifyContent: 'center',
      alignItems: 'center' },
    addBtnLoading: {
      opacity: 0.5 },
    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginLeft: THUMB_W + Space.md },
    availableSection: {
      paddingTop: Space.lg,
      flex: 1 } });
}
