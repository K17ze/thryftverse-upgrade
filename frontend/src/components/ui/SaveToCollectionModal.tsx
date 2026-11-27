import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform,
  Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../common/AppIcon';
import { AppSwitch } from '../primitives/AppSwitch';
import { AppInput } from './AppInput';
import { AppButton } from './AppButton';
import { CollectionSaveRow } from './CollectionSaveRow';
import { CachedImage } from '../CachedImage';
import { Control, HitSlop, Radius, Space } from '../../theme/designTokens';
import { SheetChrome, sheetFrameFor } from '../../theme/sheetChrome';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useBackendData } from '../../context/BackendDataContext';
import { useToast } from '../../context/ToastContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useProductSave } from '../../hooks/useProductSave';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { getAccountScope, isAccountScopeCurrent } from '../../lib/accountScope';
import { isDeviceCollectionId, useStore, type Collection } from '../../store/useStore';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  visible: boolean;
  itemId: string;
  onClose: () => void;
  itemPreview?: { title: string; imageUri?: string; brand?: string };
}

type PendingCheck =
  | { kind: 'membership'; name: string; collectionId: string; selected: boolean; created?: boolean }
  | { kind: 'creation'; name: string; previousIds: Set<string> };

export function SaveToCollectionModal({ visible, onClose, itemId, itemPreview }: Props) {
  const reduceMotion = useReducedMotion();
  const ownerId = useStore(state => state.currentUser?.id);
  const handleClose = useCallback(() => {
    Keyboard.dismiss();
    onClose();
  }, [onClose]);

  return (
    <Modal
      animationType={reduceMotion ? 'none' : 'fade'}
      transparent
      visible={visible && !!itemId}
      onRequestClose={handleClose}
      statusBarTranslucent
    >
      {visible && !!itemId && (
        <CollectionPicker
          key={JSON.stringify([ownerId, itemId])}
          itemId={itemId}
          itemPreview={itemPreview}
          onClose={handleClose}
        />
      )}
    </Modal>
  );
}

function CollectionPicker({ itemId, itemPreview, onClose }: Omit<Props, 'visible'>) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const { bottom, top } = useSafeAreaInsets();
  const frame = sheetFrameFor(width);
  const haptic = useHaptic();
  const { show } = useToast();
  const { t } = useAppTranslation('collection');
  const { listings } = useBackendData();
  const collections = useStore(state => state.collections);
  const loadCollections = useStore(state => state.loadCollectionsFromApi);
  const addToCollectionOnApi = useStore(state => state.addToCollectionOnApi);
  const removeFromCollectionOnApi = useStore(state => state.removeFromCollectionOnApi);
  const createCollectionOnApi = useStore(state => state.createCollectionOnApi);
  const { saved, pending: saving, toggle: toggleSaved } = useProductSave(itemId);

  const [query, setQuery] = useState('');
  const [newName, setNewName] = useState<string | null>(null);
  const [privateCollection, setPrivateCollection] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingCollection, setPendingCollection] = useState<string | null>(null);
  const [collectionLoad, setCollectionLoad] = useState<'loading' | 'ready' | 'error'>('loading');
  const [pendingCheck, setPendingCheck] = useState<PendingCheck | null>(null);
  const checking = useRef(false);
  const writing = useRef(false);
  const active = useRef(false);
  const account = useRef(getAccountScope()).current;

  const isCurrent = useCallback(() => active.current && isAccountScopeCurrent(account), [account]);
  const refresh = useCallback(async (fresh = false) => {
    if (checking.current || !isCurrent()) return false;
    checking.current = true;
    setCollectionLoad('loading');
    try {
      await loadCollections(fresh ? { fresh: true } : undefined);
      if (!isCurrent()) return false;
      setCollectionLoad('ready');
      return true;
    } catch {
      if (isCurrent()) setCollectionLoad('error');
      return false;
    } finally {
      checking.current = false;
    }
  }, [isCurrent, loadCollections]);

  useEffect(() => {
    active.current = true;
    void refresh();
    return () => { active.current = false; };
  }, [refresh]);

  const listingsById = useMemo(() => new Map(listings.map(listing => [listing.id, listing])), [listings]);
  const listing = listingsById.get(itemId);
  const preview = itemPreview ?? (listing && { title: listing.title, imageUri: listing.images?.[0], brand: listing.brand });
  const filter = query.trim().toLocaleLowerCase();
  const visibleCollections = useMemo(
    () => filter ? collections.filter(collection => collection.name.toLocaleLowerCase().includes(filter)) : collections,
    [collections, filter],
  );

  const handleToggleCollection = async (collection: Collection) => {
    const local = isDeviceCollectionId(collection.id);
    if (writing.current || !isCurrent() || (!local && (collectionLoad !== 'ready' || pendingCheck))) return;

    const store = useStore.getState();
    const selected = !store.isInCollection(collection.id, itemId);
    if (local) {
      const applyLocal = selected ? store.addToCollection : store.removeFromCollection;
      applyLocal(collection.id, itemId);
      haptic.light();
      return;
    }

    haptic.light();
    writing.current = true;
    setPendingCollection(collection.id);
    try {
      const write = selected ? addToCollectionOnApi : removeFromCollectionOnApi;
      await write(collection.id, itemId);
      if (!isCurrent()) return;
      if (selected) haptic.success();
      show(selected ? t('save.addedTo', { name: collection.name }) : t('save.removedFrom', { name: collection.name }), selected ? 'success' : 'info');
    } catch {
      if (isCurrent()) setPendingCheck({ kind: 'membership', name: collection.name, collectionId: collection.id, selected });
    } finally {
      writing.current = false;
      if (isCurrent()) setPendingCollection(null);
    }
  };

  const checkResult = async () => {
    if (!pendingCheck || writing.current || !await refresh(true) || !isCurrent()) return;
    setPendingCheck(null);
    if (pendingCheck.kind === 'creation') {
      const found = useStore.getState().collections.some(collection =>
        collection.name === pendingCheck.name && !pendingCheck.previousIds.has(collection.id));
      if (found) {
        dismissCreate();
        setQuery(pendingCheck.name);
        show(t('save.foundCreated', { name: pendingCheck.name }), 'info');
      }
      return;
    }

    const collection = useStore.getState().collections.find(candidate => candidate.id === pendingCheck.collectionId);
    if (!collection) {
      show(t('save.unavailable'), 'info');
      return;
    }
    const selected = collection.itemIds.includes(itemId);
    if (selected === pendingCheck.selected) {
      show(selected ? t('save.inCollection', { name: collection.name }) : t('save.removedFrom', { name: collection.name }), 'success');
    } else {
      show(selected ? t('save.stillIn', { name: collection.name }) : t('save.tryAgain', { name: collection.name }), 'info');
    }
  };

  const dismissCreate = () => {
    setNewName(null);
    setPrivateCollection(false);
    Keyboard.dismiss();
  };

  const handleCreate = async () => {
    const name = newName?.trim();
    if (!name || writing.current || pendingCheck || collectionLoad !== 'ready' || !isCurrent()) return;
    writing.current = true;
    setIsSubmitting(true);
    const previousIds = new Set(useStore.getState().collections.map(collection => collection.id));
    let collectionId: string | null = null;
    try {
      collectionId = await createCollectionOnApi(name, undefined, privateCollection);
      if (!isCurrent()) return;
      await addToCollectionOnApi(collectionId, itemId);
      if (!isCurrent()) return;
      haptic.success();
      show(t('save.addedTo', { name }), 'success');
    } catch {
      if (!isCurrent()) return;
      setPendingCheck(collectionId
        ? { kind: 'membership', collectionId, name, selected: true, created: true }
        : { kind: 'creation', name, previousIds });
    } finally {
      writing.current = false;
      if (isCurrent()) {
        setIsSubmitting(false);
        if (collectionId) {
          setQuery('');
          dismissCreate();
        }
      }
    }
  };

  const busy = isSubmitting || pendingCollection !== null;
  const blocked = busy || collectionLoad !== 'ready' || pendingCheck !== null;
  const showSearch = collections.length > 5 || query.length > 0;
  let statusText = collections.length ? t('save.refreshFailed') : t('save.loadFailed');
  if (pendingCheck) {
    if (collectionLoad === 'error') statusText = t('save.checkFailed', { name: pendingCheck.name });
    else if (pendingCheck.kind === 'creation') statusText = t('save.creationUnknown', { name: pendingCheck.name });
    else if (pendingCheck.created) statusText = t('save.createdAddUnknown', { name: pendingCheck.name });
    else statusText = t('save.membershipUnknown', { name: pendingCheck.name });
  }
  const showStatus = pendingCheck !== null || collectionLoad === 'error';
  const status = showStatus ? (
    <View style={styles.status}>
      <Text accessibilityRole="alert" style={[styles.statusText, { color: colors.textSecondary }]}>
        {statusText}
      </Text>
      <Pressable
        onPress={() => { void (pendingCheck ? checkResult() : refresh()); }}
        disabled={collectionLoad === 'loading' || busy}
        accessibilityRole="button"
        accessibilityLabel={pendingCheck ? t('save.checkResultA11y') : t('save.retryA11y')}
        accessibilityState={{ busy: collectionLoad === 'loading', disabled: collectionLoad === 'loading' || busy }}
        style={styles.statusAction}
      >
        <Text style={[styles.actionText, { color: colors.brand }]}>
          {collectionLoad === 'loading' ? t('save.checking') : pendingCheck ? t('save.checkResult') : t('common:buttons.retry')}
        </Text>
      </Pressable>
    </View>
  ) : null;

  return (
    <View style={styles.overlay}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]}
        onPress={onClose} accessible={false} importantForAccessibility="no-hide-descendants" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        pointerEvents="box-none"
        style={[styles.keyboardFrame, { paddingTop: top }]}
      >
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={[styles.sheet, {
            width: frame.width,
            backgroundColor: colors.surfaceElevated, paddingBottom: Math.max(bottom, Space.md),
          }]}
        >
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
              {newName === null ? t('save.title') : t('save.newTitle')}
            </Text>
            <Pressable onPress={onClose} accessibilityLabel={t('save.closeA11y')} accessibilityRole="button"
              style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
              <Text style={[styles.actionText, { color: colors.brand }]}>{t('common:buttons.done')}</Text>
            </Pressable>
          </View>

          <View style={[styles.subject, { borderBottomColor: colors.borderSubtle }]}>
            {preview && <View style={styles.subjectIdentity}>
              {preview.imageUri ? (
                <CachedImage uri={preview.imageUri} style={styles.itemThumb} contentFit="cover" />
              ) : (
                <View style={[styles.itemThumb, styles.center, { backgroundColor: colors.surfaceAlt }]}>
                  <AppIcon concept="image" size="compact" color="textSecondary" decorative />
                </View>
              )}
              <View style={styles.grow}>
                <Text style={[styles.subjectName, { color: colors.textPrimary }]} numberOfLines={2}>{preview.title}</Text>
                {!!preview.brand && <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>{preview.brand}</Text>}
              </View>
            </View>}
            <Pressable onPress={() => { void toggleSaved(); }} disabled={saving}
              accessibilityRole="checkbox" accessibilityState={{ checked: saved, busy: saving, disabled: saving }}
              accessibilityLabel={t('save.savedToggleA11y')} hitSlop={HitSlop.around(14)}
              style={({ pressed }) => [styles.saved, !preview && styles.savedStandalone, pressed && styles.pressed]}>
              {saving ? <ActivityIndicator size="small" color={colors.textPrimary} /> : (
                <AppIcon concept="save" focused={saved} size="standard" color={saved ? 'brand' : 'textPrimary'} decorative />
              )}
              <Text style={[styles.meta, { color: colors.textPrimary }]}>{saved ? t('save.savedLabel') : t('common:buttons.save')}</Text>
            </Pressable>
          </View>

          {newName === null ? (
            <>
              {showSearch && (
                <AppInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder={t('save.searchField')}
                  accessibilityLabel={t('save.searchField')}
                  autoCorrect={false}
                  autoCapitalize="none"
                  maxLength={80}
                  returnKeyType="search"
                  prefix={<AppIcon concept="search" size="compact" color="textSecondary" decorative />}
                  suffix={query ? (
                    <Pressable onPress={() => setQuery('')} accessibilityRole="button"
                      accessibilityLabel={t('save.clearSearchA11y')} hitSlop={HitSlop.chromeCompact}
                      style={styles.clearSearch}>
                      <AppIcon name="close-circle-outline" size="compact" color="textSecondary" decorative />
                    </Pressable>
                  ) : undefined}
                  containerStyle={styles.search}
                />
              )}

              <FlatList
                data={visibleCollections}
                keyExtractor={collection => collection.id}
                keyboardShouldPersistTaps="handled"
                style={styles.list}
                contentContainerStyle={styles.listContent}
                ListHeaderComponent={status}
                ListEmptyComponent={collectionLoad === 'loading' && !pendingCheck ? (
                  <View style={styles.empty} accessibilityLabel={t('save.loadingA11y')} accessibilityState={{ busy: true }}>
                    <ActivityIndicator color={colors.textPrimary} />
                  </View>
                ) : collectionLoad === 'ready' ? (
                  <Text style={[styles.empty, styles.meta, { color: colors.textSecondary }]}>
                    {filter ? t('save.emptyFiltered') : t('save.empty')}
                  </Text>
                ) : null}
                renderItem={({ item: collection }) => {
                  const local = isDeviceCollectionId(collection.id);
                  let cover = collection.coverImages?.[0] || collection.coverImage;
                  if (!cover) {
                    const coveredItem = collection.itemIds.find(id => listingsById.get(id)?.images?.[0]);
                    if (coveredItem) cover = listingsById.get(coveredItem)?.images?.[0];
                  }
                  return (
                    <CollectionSaveRow
                      name={collection.name}
                      count={collection.itemIds.length}
                      imageUri={cover}
                      isPrivate={collection.isPrivate ?? false}
                      local={local}
                      selected={collection.itemIds.includes(itemId)}
                      busy={pendingCollection === collection.id}
                      disabled={local ? busy : blocked}
                      onPress={() => { void handleToggleCollection(collection); }}
                    />
                  );
                }}
              />
              <Pressable
                onPress={() => setNewName(query.trim())}
                disabled={blocked}
                accessibilityRole="button"
                accessibilityLabel={t('save.createNewA11y')}
                accessibilityState={{ disabled: blocked }}
                style={({ pressed }) => [styles.createAction, { borderTopColor: colors.borderSubtle }, pressed && styles.pressed]}
              >
                <AppIcon concept="add" size="standard" color={blocked ? 'textMuted' : 'brand'} decorative />
                <Text style={[styles.actionText, { color: blocked ? colors.textMuted : colors.brand }]}>{t('save.createNewLabel')}</Text>
              </Pressable>
            </>
          ) : (
            <ScrollView style={styles.list} contentContainerStyle={styles.createPanel} keyboardShouldPersistTaps="handled">
              {status}
              <AppInput
                value={newName}
                onChangeText={setNewName}
                placeholder={t('save.nameField')}
                accessibilityLabel={t('save.nameField')}
                maxLength={80}
                editable={!isSubmitting}
                returnKeyType="done"
                onSubmitEditing={handleCreate}
                autoFocus
              />
              <View style={styles.createHeading}>
                <Text style={[styles.subjectName, { color: colors.textPrimary }]}>{t('form.privateLabel')}</Text>
                <AppSwitch value={privateCollection} onValueChange={setPrivateCollection} disabled={isSubmitting} label={t('form.privateLabel')} />
              </View>
              <View style={styles.createHeading}>
                <Pressable onPress={dismissCreate} disabled={isSubmitting} accessibilityRole="button"
                  accessibilityState={{ disabled: isSubmitting }} style={styles.done}>
                  <Text style={[styles.actionText, { color: colors.textSecondary }]}>{t('common:buttons.cancel')}</Text>
                </Pressable>
                <AppButton title={t('save.createAndAdd')} onPress={handleCreate} disabled={!newName.trim() || blocked} loading={isSubmitting} />
              </View>
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1 },
  keyboardFrame: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    alignSelf: 'center',
    borderTopLeftRadius: SheetChrome.radius,
    borderTopRightRadius: SheetChrome.radius,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  header: {
    minHeight: SheetChrome.header.minHeight,
    paddingStart: Space.lg,
    paddingEnd: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  title: {
    flex: 1,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
  },
  actionText: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  done: { minHeight: SheetChrome.done.minHeight, minWidth: SheetChrome.done.minWidth, justifyContent: 'center', alignItems: 'center' },
  pressed: { opacity: 0.65 },
  center: { alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
  subject: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.lg,
    paddingBottom: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  subjectIdentity: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  subjectName: { flexShrink: 1, fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight },
  itemThumb: { width: Control.row, height: Control.row, borderRadius: Radius.sm, overflow: 'hidden' },
  meta: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight },
  saved: { minWidth: Control.row, minHeight: Control.row, alignItems: 'center', justifyContent: 'center', gap: Space.xxs },
  savedStandalone: { flexDirection: 'row', gap: Space.sm },
  search: { marginHorizontal: Space.lg, marginTop: Space.sm },
  clearSearch: { width: Control.row, height: Control.row, alignItems: 'center', justifyContent: 'center' },
  list: { flexGrow: 0, flexShrink: 1 },
  listContent: { paddingHorizontal: Space.lg, paddingVertical: Space.xs },
  status: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingVertical: Space.xs },
  statusText: { flex: 1, fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight },
  statusAction: { minHeight: Control.row, paddingHorizontal: Space.xs, justifyContent: 'center', flexShrink: 1 },
  empty: { paddingVertical: Space.lg, textAlign: 'center' },
  createPanel: { paddingHorizontal: Space.lg, paddingVertical: Space.sm, gap: Space.sm },
  createHeading: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: Space.sm, minHeight: Control.row },
  createAction: {
    flexDirection: 'row', alignItems: 'center', gap: Space.sm,
    minHeight: SheetChrome.refineRow.minHeight, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: Space.lg,
  },
});
