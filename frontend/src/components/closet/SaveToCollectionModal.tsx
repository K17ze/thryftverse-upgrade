import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  FlatList,
  Keyboard,
  Pressable, ActivityIndicator, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Control, Space, Radius, HitSlop } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppInput } from '../ui/AppInput';
import { AppButton } from '../ui/AppButton';
import { useHaptic } from '../../hooks/useHaptic';
import { useStore, Collection } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
import { CachedImage } from '../CachedImage';
import { useBackendData } from '../../context/BackendDataContext';
import { KeyboardStickyView } from '../../platform/keyboard/KeyboardProvider';
import { CollectionSaveTile } from './CollectionSaveTile';
import { useProductSave } from '../../hooks/useProductSave';

interface Props {
  visible: boolean;
  itemId: string;
  onClose: () => void;
  itemPreview?: { title: string; imageUri?: string; brand?: string };
}

export function SaveToCollectionModal({ visible, itemId, onClose, itemPreview }: Props) {
  const { colors } = useAppTheme();
  const [newCollectionName, setNewCollectionName] = useState('');
  const [showCreateInput, setShowCreateInput] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingCollection, setPendingCollection] = useState<string | null>(null);
  const collectionLock = useRef(false);
  const [collectionLoad, setCollectionLoad] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const { width } = useWindowDimensions();
  const tileWidth = (width - Space.xxl) / 2;
  const haptic = useHaptic();
  const insets = useSafeAreaInsets();
  const { show } = useToast();

  const { listings } = useBackendData();
  const collections = useStore((state) => state.collections);
  const loadCollections = useStore((state) => state.loadCollectionsFromApi);
  const addToCollectionOnApi = useStore((state) => state.addToCollectionOnApi);
  const removeFromCollectionOnApi = useStore((state) => state.removeFromCollectionOnApi);
  const addToCollection = useStore((state) => state.addToCollection);
  const removeFromCollection = useStore((state) => state.removeFromCollection);
  const isInCollection = useStore((state) => state.isInCollection);
  const createCollectionOnApi = useStore((state) => state.createCollectionOnApi);
  const { saved, pending: saving, toggle: toggleSaved } = useProductSave(itemId);
  const listingCovers = useMemo(() => new Map(listings.map((listing) => [listing.id, listing.images?.[0]])), [listings]);

  const item = useMemo(() => listings.find((l) => l.id === itemId), [listings, itemId]);
  const preview = item ? { title: item.title, imageUri: item.images?.[0], brand: item.brand } : itemPreview;

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setCollectionLoad('loading');
    void loadCollections().then(
      () => { if (active) setCollectionLoad('ready'); },
      () => { if (active) setCollectionLoad('error'); },
    );
    return () => { active = false; };
  }, [visible, loadAttempt, loadCollections]);

  // Always read fresh state when toggling to avoid stale closure
  const handleToggleSaved = useCallback(() => {
    void toggleSaved();
  }, [toggleSaved]);

  const handleToggleCollection = useCallback(async (collection: Collection) => {
    if (collectionLock.current || collectionLoad === 'loading') return;
    collectionLock.current = true;
    setPendingCollection(collection.id);
    haptic.light();
    const currentlyIn = isInCollection(collection.id, itemId);

    // Optimistic local update
    if (currentlyIn) {
      removeFromCollection(collection.id, itemId);
    } else {
      addToCollection(collection.id, itemId);
    }

    try {
      if (currentlyIn) {
        await removeFromCollectionOnApi(collection.id, itemId);
        show(`Removed from ${collection.name}`, 'info');
      } else {
        await addToCollectionOnApi(collection.id, itemId);
        haptic.success();
        show(`Added to ${collection.name}`, 'success');
      }
    } catch {
      // Rollback optimistic change
      if (currentlyIn) {
        addToCollection(collection.id, itemId);
      } else {
        removeFromCollection(collection.id, itemId);
      }
      show("Couldn't confirm the change. Try again.", 'error');
    } finally {
      collectionLock.current = false;
      setPendingCollection(null);
    }
  }, [addToCollection, addToCollectionOnApi, collectionLoad, haptic, isInCollection, itemId, removeFromCollection, removeFromCollectionOnApi, show]);

  const handleCreateCollection = useCallback(async () => {
    const trimmed = newCollectionName.trim();
    if (!trimmed || collectionLock.current || collectionLoad === 'loading') return;
    collectionLock.current = true;
    haptic.light();
    setIsSubmitting(true);

    try {
      const newId = await createCollectionOnApi(trimmed);
      // Also add the current item to the new collection via API
      try {
        await addToCollectionOnApi(newId, itemId);
        addToCollection(newId, itemId);
      } catch {
        // Collection created but item add failed; user can retry manually
        show('Collection created. Couldn\'t add item.', 'info');
        setNewCollectionName('');
        setShowCreateInput(false);
        Keyboard.dismiss();
        return;
      }
      setNewCollectionName('');
      setShowCreateInput(false);
      Keyboard.dismiss();
      haptic.success();
      show('Added to new collection', 'success');
    } catch {
      show('Couldn\'t create collection.', 'error');
    } finally {
      collectionLock.current = false;
      setIsSubmitting(false);
    }
  }, [addToCollection, addToCollectionOnApi, collectionLoad, createCollectionOnApi, haptic, itemId, newCollectionName, show]);

  const handleClose = useCallback(() => {
    setNewCollectionName('');
    setShowCreateInput(false);
    Keyboard.dismiss();
    onClose();
  }, [onClose]);

  return (
    <Modal
      animationType="slide"
      transparent
      visible={visible}
      onRequestClose={handleClose}
    >
      <KeyboardStickyView
        style={[styles.overlay, { backgroundColor: colors.overlay }]}
      >
        <View style={[styles.card, { backgroundColor: colors.background, paddingBottom: Space.md + insets.bottom }]}>
          {/* Header — flat, no border. Title + close. */}
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Save to</Text>
            <Pressable
              onPress={handleClose}
              hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 12, right: 12 }}
              accessibilityLabel="Close save modal"
              accessibilityRole="button"
              style={({ pressed }) => pressed && { opacity: 0.5 }}
            >
              <AppIcon name="close" size={IconSize.lg} color="textPrimary" accessible={false} />
            </Pressable>
          </View>

          {/* Item context — flat, no card border. Per AGENTS.md surface budget. */}
          {preview && (
            <View style={styles.itemContext}>
              {preview.imageUri ? (
                <CachedImage uri={preview.imageUri} style={styles.itemThumb} contentFit="contain" />
              ) : (
                <View style={[styles.itemThumbEmpty, { backgroundColor: colors.surfaceAlt }]}>
                  <AppIcon name="image-outline" size={IconSize.md} color="textMuted" accessible={false} />
                </View>
              )}
              <View style={styles.itemInfo}>
                <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={2}>{preview.title}</Text>
                {preview.brand ? <Text style={[styles.itemBrand, { color: colors.textSecondary }]}>{preview.brand}</Text> : null}
              </View>
            </View>
          )}

          {/* Saved Toggle — flat row with hairline separator, not a bordered card.
              Selection state communicated by icon fill, not border color. */}
          <Pressable
            style={({ pressed }) => [styles.savedRow, { borderBottomColor: colors.borderSubtle }, pressed && { opacity: 0.6 }]}
            onPress={handleToggleSaved}
            disabled={saving}
            accessibilityRole="button"
            accessibilityState={{ selected: saved, busy: saving, disabled: saving }}
            accessibilityLabel={saved ? 'Remove from saved items' : 'Save for later'}
          
            hitSlop={Control.glyphHitSlop}>
            <View style={styles.savedRowLeft}>
              <AppIcon
                name="bookmark"
                focused={saved}
                size={IconSize.md}
                color={saved ? 'successText' : 'textPrimary'}
                accessible={false}
              />
              <View>
                <Text style={[styles.savedRowTitle, { color: colors.textPrimary }]}>
                  {saved ? 'Saved' : 'Save for later'}
                </Text>
                <Text style={[styles.savedRowSub, { color: colors.textMuted }]}>
                  {saved ? 'In your saved items' : 'Add to your saved items'}
                </Text>
              </View>
            </View>
            {saving ? <ActivityIndicator size="small" color={colors.textPrimary} /> : <AppIcon
              name={saved ? 'checkmark-circle' : 'ellipse-outline'}
              size={IconSize.lg}
              color={saved ? 'successText' : 'border'}
              accessible={false}
            />}
          </Pressable>

          {/* Media covers identify collections; selection is the only added chrome. */}
          <FlatList
            data={collections}
            numColumns={2}
            columnWrapperStyle={{ gap: Space.md }}
            keyExtractor={(col) => col.id}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={collectionLoad === 'error' ? (
              <View style={styles.loadStatus}>
                <Text accessibilityRole="alert" style={[styles.emptyText, { color: colors.textSecondary }]}>
                  {collections.length ? "Couldn't refresh collections." : "Couldn't load collections."}
                </Text>
                <Pressable onPress={() => setLoadAttempt((attempt) => attempt + 1)}
                  accessibilityRole="button" accessibilityLabel="Retry loading collections" style={styles.retry}>
                  <Text style={[styles.savedRowTitle, { color: colors.brand }]}>Retry</Text>
                </Pressable>
              </View>
            ) : null}
            ListEmptyComponent={collectionLoad === 'loading' ? (
              <View style={styles.emptyWrap} accessibilityLabel="Loading collections" accessibilityState={{ busy: true }}>
                <ActivityIndicator color={colors.textPrimary} />
              </View>
            ) : collectionLoad === 'ready' ? (
              <View style={styles.emptyWrap}>
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  No collections yet.
                </Text>
              </View>
            ) : null}
            renderItem={({ item: collection }) => <CollectionSaveTile
              name={collection.name} count={collection.itemIds.length}
              images={[...new Set([...(collection.coverImages ?? []), collection.coverImage, ...collection.itemIds.map((id) => listingCovers.get(id))].filter((uri): uri is string => !!uri))].slice(0, 3)}
              selected={isInCollection(collection.id, itemId)}
              busy={pendingCollection === collection.id} disabled={!!pendingCollection || isSubmitting || collectionLoad === 'loading'}
              width={tileWidth} onPress={() => { void handleToggleCollection(collection); }}
            />}
            contentContainerStyle={styles.listContent}
          />

          {/* Create Collection — flat action with hairline separator */}
          {showCreateInput ? (
            <View style={[styles.createWrap, { borderTopColor: colors.borderSubtle }]}>
              <AppInput
                value={newCollectionName}
                onChangeText={setNewCollectionName}
                placeholder="Collection name"
                containerStyle={{ flex: 1 }}
                returnKeyType="done"
                onSubmitEditing={handleCreateCollection}
                autoFocus
              />
              <AppButton
                title="Create"
                size="sm"
                onPress={handleCreateCollection}
                disabled={!newCollectionName.trim() || isSubmitting || collectionLoad === 'loading'}
                loading={isSubmitting}
                style={{ marginLeft: Space.sm }}
              />
            </View>
          ) : (
            <Pressable
              style={({ pressed }) => [styles.createTrigger, { borderTopColor: colors.borderSubtle }, pressed && { opacity: 0.6 }]}
              onPress={() => setShowCreateInput(true)}
              disabled={collectionLoad === 'loading'}
              accessibilityState={{ disabled: collectionLoad === 'loading' }}
              accessibilityRole="button"
              accessibilityLabel="Create new collection"
            >
              <AppIcon name="add-circle-outline" size={IconSize.md} color="brand" accessible={false} />
              <Text style={[styles.createTriggerText, { color: colors.brand }]}>
                New collection
              </Text>
            </Pressable>
          )}
        </View>
      </KeyboardStickyView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end' },
  // ── Card (sheet container) — the one dominant panel ──
  card: {
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    padding: Space.md,
    maxHeight: '88%',
    borderBottomLeftRadius: Radius.none,
    borderBottomRightRadius: Radius.none },
  // ── Header ──
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Space.md,
    minHeight: Control.hit },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  // ── Item context — flat, no card ──
  itemContext: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.sm,
    marginBottom: Space.sm },
  itemThumb: {
    width: 48,
    height: 48,
    borderRadius: Radius.md,
    overflow: 'hidden' },
  itemThumbEmpty: {
    width: 48,
    height: 48,
    borderRadius: Radius.md,
    justifyContent: 'center',
    alignItems: 'center' },
  itemInfo: {
    flex: 1,
    gap: Space.xxs },
  itemTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  itemBrand: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  // ── Saved toggle — flat row with hairline separator ──
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  savedRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    flex: 1 },
  savedRowTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  savedRowSub: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xxs },
  loadStatus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.sm },
  retry: { minHeight: Control.row, justifyContent: 'center', paddingHorizontal: Space.sm },
  // ── Collections list ──
  listContent: {
    paddingBottom: Space.sm },
  // ── Empty state ──
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: Space.xl },
  emptyText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  // ── Create collection ──
  createWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Space.md },
  createTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xsSm,
    paddingVertical: Space.md,
    marginTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  createTriggerText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily } });
