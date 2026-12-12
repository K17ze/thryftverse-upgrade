import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Alert,
  Text,
  TextInput,
  ScrollView,
  useWindowDimensions } from 'react-native';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { AppRefreshControl } from '../../components/AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { AppIcon } from '../../components/common/AppIcon';
import { FlagshipState } from '../../components/flagship/FlagshipState';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, RootStackParamList } from '../../navigation/types';
import {
  useSharedValue,
  withTiming,
  withSpring } from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Control, FeedLayout, IconGrammar, HitSlop, Space } from '../../theme/designTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { DRAFT_UNDO_WINDOW_MS } from '../core/projectStore/drafts';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useHaptic } from '../../hooks/useHaptic';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { Motion } from '../../theme/motionTokens';
import { CreatorFolderOrganizeSheet } from './CreatorFolderOrganizeSheet';
import { creatorDraftOriginKey, type DraftLibraryItem, useDraftLibrary } from './draftList/useDraftLibrary';
import { useDuplicateDraft } from './draftList/useDuplicateDraft';
import { createStyles } from './draftList/draftListStyles';
import { DraftListSkeleton } from './draftList/DraftListSkeleton';
import { FilterTab } from './draftList/FilterTab';
import { DraftCard } from './draftList/DraftCard';
import { EmptyDraftsState } from './draftList/EmptyDraftsState';
import { UndoToast, DeleteConfirmSheet, DraftActionSheet, FolderPickSheet } from './draftList/DraftListOverlays';
import { filterDraftsByTitleAndFolder } from './draftList/draftSearch';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope } from '../../lib/accountScope';

type FolderFilter = 'all' | 'unfiled' | { folderId: string; originKey: string };
type SortBy = 'recent' | 'name' | 'type';
type SourceFilter = 'all' | 'legacy-device' | 'scoped';

const SORT_OPTIONS: SortBy[] = ['recent', 'name', 'type'];

export function CreatorDraftListScreen() {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { spring } = useMotionConfig();
  const reduceMotion = useReducedMotion();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { width: windowWidth } = useWindowDimensions();
  /* Columns come from the published ladder, and the card width from the published
     gutter model. FlashList v2 has no columnWrapperStyle, so the gutter lives on the
     card as `marginHorizontal: Space.xs` — two adjacent cards therefore sit 8pt apart,
     which is exactly FeedLayout.gridGap, and the list's edge padding is the grid's own
     edge margin. The arithmetic was previously derived by hand here in a third way that
     matched neither; now it is the same calculation every other grid uses. The floor
     keeps a narrow window from producing cards too small to show a title and a price
     legibly. */
  const draftColumns = FeedLayout.columnsFor(windowWidth);
  const cardWidth = Math.max(140, FeedLayout.tileWidth(windowWidth, draftColumns));
  const { drafts, setDrafts, draftDocs, folders, storages, loading, refreshing, error, loadDrafts } = useDraftLibrary();
  const scopedStorage = storages.find(storage => storage.origin.kind !== 'legacy-device');
  const scopedSourceLabel = scopedStorage?.origin.kind === 'guest' ? t('draftList.sourceGuest') : t('draftList.sourceScoped');
  const [sortBy, setSortBy] = useState<SortBy>('recent');
  const [undoDraft, setUndoDraft] = useState<{ items: { meta: DraftLibraryItem; token: string }[] } | null>(null);
  const [deleteConfirmDraft, setDeleteConfirmDraft] = useState<DraftLibraryItem | null>(null);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [folderPickVisible, setFolderPickVisible] = useState(false);
  const [actionDraft, setActionDraft] = useState<DraftLibraryItem | null>(null);
  // Grid selection mode — long-press a tile to enter; bulk delete/move
  // while selecting. Mirrors the Pinterest/Snapchat drafts convention.
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const { duplicating, duplicateDraft } = useDuplicateDraft();
  const removalBusy = useRef(false);
  const undoBusy = useRef(false);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [folderFilter, setFolderFilter] = useState<FolderFilter>('all');
  const [organizeVisible, setOrganizeVisible] = useState(false);
  const [organizeOriginKey, setOrganizeOriginKey] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');

  const toastTranslateY = useSharedValue(100);
  const toastOpacity = useSharedValue(0);

  const showToast = useCallback(() => {
    toastTranslateY.value = withSpring(0, spring.entrance);
    toastOpacity.value = withTiming(1, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
  }, [toastTranslateY, toastOpacity, spring.entrance]);

  const hideToast = useCallback(() => {
    toastTranslateY.value = withTiming(100, { duration: Motion.duration.normal, easing: Motion.easing.exit });
    toastOpacity.value = withTiming(0, { duration: Motion.duration.normal });
  }, [toastTranslateY, toastOpacity]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const sortedDrafts = useMemo(() => {
    const copy = [...drafts];
    if (sortBy === 'recent') {
      copy.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    } else if (sortBy === 'name') {
      copy.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === 'type') {
      copy.sort((a, b) => {
        if (a.type === b.type) {
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        }
        return a.type.localeCompare(b.type);
      });
    }
    return copy;
  }, [drafts, sortBy]);

  const sourceDrafts = useMemo(() => sortedDrafts.filter(item => sourceFilter === 'all'
    || (sourceFilter === 'legacy-device' ? item.origin.kind === 'legacy-device' : item.origin.kind !== 'legacy-device')),
  [sortedDrafts, sourceFilter]);
  const filteredDrafts = useMemo(() => {
    return filterDraftsByTitleAndFolder(sourceDrafts, searchQuery, folderFilter);
  }, [sourceDrafts, folderFilter, searchQuery]);
  const selectedEntries = useMemo(() => drafts.filter(item => selectedIds.has(item.identity)), [drafts, selectedIds]);
  const selectedOriginKeys = useMemo(() => new Set(selectedEntries.map(item => item.originKey)), [selectedEntries]);
  const selectedOriginKey = selectedOriginKeys.size === 1 ? [...selectedOriginKeys][0] : null;

  const toggleSearch = useCallback(() => {
    haptic.light();
    if (searchOpen) {
      setSearchQuery('');
      setSearchOpen(false);
    } else {
      setSearchOpen(true);
    }
  }, [haptic, searchOpen]);

  const handleOpenOrganize = useCallback(() => {
    if (sourceFilter === 'all') {
      Alert.alert(t(scopedStorage?.origin.kind === 'guest' ? 'draftList.chooseSourceToOrganizeGuest' : 'draftList.chooseSourceToOrganize'));
      return;
    }
    const storage = storages.find(item => sourceFilter === 'legacy-device'
      ? item.origin.kind === 'legacy-device'
      : item.origin.kind !== 'legacy-device');
    if (!storage) return;
    haptic.light();
    setOrganizeOriginKey(creatorDraftOriginKey(storage.origin));
    setOrganizeVisible(true);
  }, [haptic, sourceFilter, storages, scopedStorage, t]);

  const handleCloseOrganize = useCallback(() => {
    haptic.light();
    setOrganizeVisible(false);
  }, [haptic]);

  const handleFolderFilterPress = useCallback(
    (filter: FolderFilter) => {
      haptic.selection();
      setFolderFilter(filter);
    },
    [haptic],
  );

  const handleOpenDraft = useCallback((draft: DraftLibraryItem) => {
    try {
      draft.storage.assertCurrent();
    } catch {
      Alert.alert(t('draftList.scopeChanged'));
      void loadDrafts();
      return;
    }
    haptic.light();
    navigation.navigate('CreatorStudio', {
      type: draft.type,
      draftId: draft.id,
      draftOrigin: draft.origin });
  }, [navigation, haptic, t, loadDrafts]);

  const handleDeleteDraft = useCallback((draft: DraftLibraryItem) => {
    haptic.selection();
    setDeleteConfirmDraft(draft);
  }, [haptic]);

  const armUndoToast = useCallback((items: { meta: DraftLibraryItem; token: string }[]) => {
    setUndoDraft({ items });
    haptic.success();
    showToast();
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      hideToast();
      setUndoDraft(null);
    }, DRAFT_UNDO_WINDOW_MS);
  }, [haptic, showToast, hideToast]);

  const removeDraft = useCallback(async (draft: DraftLibraryItem) => {
    if (removalBusy.current) return;
    const actionScope = getAccountScope();
    const isCurrent = () => isAccountScopeCurrent(actionScope);
    removalBusy.current = true;
    try {
      const token = await draft.storage.removeDraftWithUndo(draft.id);
      if (!isCurrent()) return;
      armUndoToast([{ meta: draft, token }]);
      setDrafts(previous => previous.filter(item => item.identity !== draft.identity));
      void loadDrafts();
    } catch {
      if (!isCurrent()) return;
      Alert.alert(t('draftList.removeErrorTitle'), t('draftList.removeErrorBody'));
    } finally {
      removalBusy.current = false;
    }
  }, [armUndoToast, setDrafts, loadDrafts, t]);

  // ── Selection mode ──────────────────────────────────────────────
  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, []);

  useEffect(() => subscribeAccountScope(() => {
    exitSelectionMode();
    setDeleteConfirmDraft(null);
    setBulkDeleteConfirm(false);
    setFolderPickVisible(false);
    setActionDraft(null);
    setUndoDraft(null);
    setOrganizeVisible(false);
    setOrganizeOriginKey(null);
  }), [exitSelectionMode]);

  const handleCardPress = useCallback((draft: DraftLibraryItem) => {
    if (selectionMode) {
      haptic.selection();
      if (selectedIds.has(draft.identity)) {
        setSelectedIds(previous => { const next = new Set(previous); next.delete(draft.identity); return next; });
      } else if (selectedOriginKeys.size && !selectedOriginKeys.has(draft.originKey)) {
        Alert.alert(t('draftList.oneOriginAtATime'));
      } else setSelectedIds(previous => new Set([...previous, draft.identity]));
      return;
    }
    handleOpenDraft(draft);
  }, [selectionMode, haptic, handleOpenDraft, selectedIds, selectedOriginKeys, t]);

  const handleCardLongPress = useCallback((draft: DraftLibraryItem) => {
    haptic.medium();
    setSelectionMode(true);
    setSelectedIds(new Set([draft.identity]));
  }, [haptic]);

  const handleBulkDelete = useCallback(async () => {
    const actionScope = getAccountScope();
    const isCurrent = () => isAccountScopeCurrent(actionScope);
    setBulkDeleteConfirm(false);
    const ids = [...selectedIds];
    if (ids.length === 0 || removalBusy.current) return;
    removalBusy.current = true;
    exitSelectionMode();
    try {
      const removed: { meta: DraftLibraryItem; token: string }[] = [];
      for (const id of ids) {
        const meta = drafts.find(item => item.identity === id);
        if (!meta) continue;
        try {
          const token = await meta.storage.removeDraftWithUndo(meta.id);
          if (!isCurrent()) break;
          removed.push({ meta, token });
        } catch {
          if (!isCurrent()) break;
          // Per-item failure is non-fatal — keep going so one corrupt
          // index entry cannot wedge the whole bulk action.
        }
      }
      if (isCurrent() && removed.length > 0) {
        armUndoToast(removed);
        const removedIds = new Set(removed.map(entry => entry.meta.identity));
        setDrafts(previous => previous.filter(item => !removedIds.has(item.identity)));
        void loadDrafts();
      }
    } finally {
      removalBusy.current = false;
    }
  }, [selectedIds, drafts, armUndoToast, setDrafts, loadDrafts, exitSelectionMode]);

  const handleBulkMove = useCallback(async (folderId: string | null) => {
    const actionScope = getAccountScope();
    const isCurrent = () => isAccountScopeCurrent(actionScope);
    setFolderPickVisible(false);
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    const targets = drafts.filter(item => ids.includes(item.identity));
    const originKey = targets[0]?.originKey;
    if (targets.some(item => item.originKey !== originKey)) {
      Alert.alert(t('draftList.oneOriginAtATime'));
      return;
    }
    exitSelectionMode();
    const moved = new Set<string>();
    for (const item of targets) {
      try {
        await item.storage.moveDraftToFolder(item.id, folderId);
        if (!isCurrent()) break;
        moved.add(item.identity);
      } catch {
        if (!isCurrent()) break;
        // Same per-item tolerance as bulk delete.
      }
    }
    if (isCurrent() && moved.size > 0) {
      setDrafts(previous => previous.map(item =>
        moved.has(item.identity) ? { ...item, folderId: folderId ?? undefined } : item));
      void loadDrafts();
      haptic.success();
    }
  }, [selectedIds, drafts, setDrafts, loadDrafts, exitSelectionMode, haptic, t]);

  const handleConfirmDelete = useCallback(() => {
    if (!deleteConfirmDraft) return;
    const draft = deleteConfirmDraft;
    setDeleteConfirmDraft(null);
    void removeDraft(draft);
  }, [deleteConfirmDraft, removeDraft]);

  const handleUndoDelete = useCallback(async () => {
    if (!undoDraft || undoBusy.current || removalBusy.current) return;
    const actionScope = getAccountScope();
    const isCurrent = () => isAccountScopeCurrent(actionScope);
    undoBusy.current = true;
    removalBusy.current = true;
    try {
      const restored: DraftLibraryItem[] = [];
      for (const entry of undoDraft.items) {
        try {
          const ok = await entry.meta.storage.undoDraftRemoval(entry.meta.id, entry.token);
          if (!isCurrent()) return;
          if (ok) restored.push(entry.meta);
        } catch {
          if (!isCurrent()) return;
          // A single expired token must not block restoring the rest.
        }
      }
      if (!isCurrent()) return;
      if (restored.length === 0) {
        Alert.alert(t('draftList.undoExpiredTitle'), t('draftList.undoExpiredBody'));
      } else {
        const restoredIds = new Set(restored.map(meta => meta.identity));
        setDrafts(previous => [
          ...restored,
          ...previous.filter(item => !restoredIds.has(item.identity)),
        ]);
        void loadDrafts();
        haptic.light();
      }
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setUndoDraft(null);
      hideToast();
    } finally {
      undoBusy.current = false;
      removalBusy.current = false;
    }
  }, [undoDraft, haptic, hideToast, setDrafts, loadDrafts, t]);

  const handleDuplicateDraft = useCallback(async (draft: DraftLibraryItem) => {
    const actionScope = getAccountScope();
    if (await duplicateDraft(draft) && isAccountScopeCurrent(actionScope)) {
      setActionDraft(null);
      await loadDrafts();
    }
  }, [duplicateDraft, loadDrafts]);

  const handleStartCreating = useCallback(() => {
    navigation.navigate('CreatorStudio', { type: 'look' });
  }, [navigation]);

  const renderItem = useCallback(({ item }: { item: DraftLibraryItem }) => {
    const doc = draftDocs[item.identity];
    return (
      <DraftCard
        item={item}
        doc={doc}
        colors={colors}
        styles={styles}
        cardWidth={cardWidth}
        selected={selectedIds.has(item.identity)}
        selectionMode={selectionMode}
        onPress={() => handleCardPress(item)}
        onLongPress={() => handleCardLongPress(item)}
        onMore={() => setActionDraft(item)}
      />
    );
  }, [handleCardPress, handleCardLongPress, draftDocs, styles, colors, cardWidth, selectedIds, selectionMode]);

  if (loading) {
    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <AnimatedPressable
            onPress={() => navigation.goBack()}
            style={styles.backBtn}
            accessibilityLabel={t('draftList.back')}
            accessibilityHint={t('draftList.backHint')}
            accessibilityRole="button"
          >
            <AppIcon concept="back" size="standard" color="textPrimary" decorative />
          </AnimatedPressable>
          <Text style={styles.headerTitle}>{t('draftList.title')}</Text>
          <View style={styles.organizeBtn} />
        </View>
        {/* Wave-38b: route the draft-list skeleton through FlagshipState's
            `skeleton` slot — same geometry (the skeleton owns its layout),
            plus the shared live-region announcement the bare skeleton
            lacked. */}
        <FlagshipState variant="loading" skeleton={<DraftListSkeleton />} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        {selectionMode ? (
          <>
            <AnimatedPressable
              onPress={exitSelectionMode}
              style={styles.backBtn}
              accessibilityLabel={t('draftList.cancelSelectionA11y')}
              accessibilityHint={t('draftList.cancelSelectionHint')}
              accessibilityRole="button"
            >
              <AppIcon name="close-outline" size="standard" color="textPrimary" decorative />
            </AnimatedPressable>
            <Text style={styles.headerTitle}>{t('draftList.selectedCount', { count: selectedIds.size })}</Text>
            <AnimatedPressable
              onPress={() => { haptic.light(); setFolderPickVisible(true); }}
              style={styles.headerActionBtn}
              accessibilityLabel={t('draftList.moveSelectedA11y')}
              accessibilityHint={t('draftList.moveSelectedHint')}
              accessibilityRole="button"
              disabled={selectedIds.size === 0 || selectedOriginKeys.size > 1}
            >
              <AppIcon name="folder-outline" size="standard" color="textPrimary" decorative />
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => { haptic.light(); setBulkDeleteConfirm(true); }}
              style={styles.organizeBtn}
              accessibilityLabel={t('draftList.deleteSelectedA11y', { count: selectedIds.size })}
              accessibilityHint={t('draftList.deleteSelectedHint')}
              accessibilityRole="button"
              disabled={selectedIds.size === 0}
            >
              <AppIcon name="trash-outline" size="standard" color="dangerText" decorative />
            </AnimatedPressable>
          </>
        ) : (
          <>
            <AnimatedPressable
              onPress={() => navigation.goBack()}
              style={styles.backBtn}
              accessibilityLabel={t('draftList.back')}
              accessibilityHint={t('draftList.backHint')}
              accessibilityRole="button"
            >
              <AppIcon concept="back" size="standard" color="textPrimary" decorative />
            </AnimatedPressable>
            {searchOpen ? (
              <TextInput
                autoFocus
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder={t('draftList.searchPlaceholder')}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={t('draftList.searchA11y')}
                returnKeyType="search"
                style={styles.searchInput}
              />
            ) : <Text style={styles.headerTitle}>{t('draftList.title')}</Text>}
            {searchOpen && searchQuery.length > 0 && (
              <AnimatedPressable
                onPress={() => setSearchQuery('')}
                style={styles.headerActionBtn}
                accessibilityLabel={t('draftList.clearSearchA11y')}
                accessibilityRole="button"
              >
                <AppIcon name="close-outline" size="standard" color="textSecondary" decorative />
              </AnimatedPressable>
            )}
            <AnimatedPressable
              onPress={toggleSearch}
              style={styles.headerActionBtn}
              accessibilityLabel={searchOpen ? t('draftList.searchCloseA11y') : t('draftList.searchToggleA11y')}
              accessibilityRole="button"
            >
              <AppIcon name={searchOpen ? 'close-outline' : 'search-outline'} size="standard" color="textPrimary" decorative />
            </AnimatedPressable>
            <AnimatedPressable
              onPress={handleOpenOrganize}
              style={styles.organizeBtn}
              accessibilityLabel={t('draftList.organizeA11y')}
              accessibilityHint={t('draftList.organizeHint')}
              accessibilityRole="button"
              hitSlop={HitSlop.around(IconGrammar.standard)}
            >
              <AppIcon concept="folder" size="standard" color="textPrimary" decorative />
            </AnimatedPressable>
          </>
        )}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.folderTabBar}>
        {([
          ['all', t('draftList.sourceAll')],
          ['legacy-device', t('draftList.sourceDevice')],
          ['scoped', scopedSourceLabel],
        ] as const).map(([source, label]) => (
          <FilterTab key={source} label={label} isActive={sourceFilter === source} onPress={() => {
            setSourceFilter(source);
            setFolderFilter('all');
            exitSelectionMode();
          }} colors={colors} accessibilityLabel={label} />
        ))}
      </ScrollView>

      {/* Folder filter tabs — with project counts from ProjectFolderStore */}
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        style={{ flexGrow: 0 }}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.folderTabBar}
      >
        <FilterTab
          label={t('draftList.allProjects', { count: sourceDrafts.length })}
          isActive={folderFilter === 'all'}
          onPress={() => handleFolderFilterPress('all')}
          colors={colors}
          accessibilityLabel={t('draftList.showAllProjectsA11y')}
          accessibilityHint={t('draftList.showAllProjectsHint')}
        />
        <FilterTab
          label={t('draftList.unfiled', { count: sourceDrafts.filter(draft => !draft.folderId).length })}
          isActive={folderFilter === 'unfiled'}
          onPress={() => handleFolderFilterPress('unfiled')}
          colors={colors}
          accessibilityLabel={t('draftList.showUnfiledA11y')}
          accessibilityHint={t('draftList.showUnfiledHint')}
        />
        {folders.filter(folder => sourceDrafts.some(draft => draft.originKey === folder.originKey && draft.folderId === folder.id)).map((folder) => {
          const isActive =
            typeof folderFilter !== 'string' && folderFilter.folderId === folder.id && folderFilter.originKey === folder.originKey;
          const count = sourceDrafts.filter(draft => draft.folderId === folder.id && draft.originKey === folder.originKey).length;
          const sourceName = folder.origin.kind === 'legacy-device'
            ? t('draftList.sourceDevice')
            : folder.origin.kind === 'guest' ? t('draftList.sourceGuest') : t('draftList.sourceScoped');
          const label = t('draftList.folderOriginFilter', { name: folder.name, source: sourceName, count });
          return (
            <FilterTab
              key={folder.identity}
              label={label}
              isActive={isActive}
              onPress={() => handleFolderFilterPress({ folderId: folder.id, originKey: folder.originKey })}
              colors={colors}
              accessibilityLabel={label}
              accessibilityHint={t('draftList.folderFilterHint')}
            />
          );
        })}
      </ScrollView>

      {/* Sort tabs */}
      <View style={styles.sortBar}>
        {SORT_OPTIONS.map((opt) => (
          <FilterTab
            key={opt}
            label={t(`draftList.sort.${opt}`)}
            isActive={sortBy === opt}
            onPress={() => setSortBy(opt)}
            colors={colors}
            accessibilityLabel={t('draftList.sortA11y', { label: t(`draftList.sort.${opt}`) })}
            accessibilityHint={t('draftList.sortHint')}
          />
        ))}
      </View>

      {error && (
        <View style={{ padding: Space.md }} accessibilityLiveRegion="polite">
          <Text style={{ color: colors.textSecondary }}>{error}</Text>
          <AnimatedPressable onPress={() => { void loadDrafts(); }} accessibilityRole="button" accessibilityLabel={t('draftList.retryA11y')}
            style={{ minHeight: Control.hit, justifyContent: 'center' }}>
            <Text style={{ color: colors.textPrimary }}>{t('draftList.retry')}</Text>
          </AnimatedPressable>
        </View>
      )}
      <FlashList
        data={filteredDrafts}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) => item.identity}
        renderItem={renderItem}
        numColumns={draftColumns}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <AppRefreshControl refreshing={refreshing} onRefresh={() => { void loadDrafts(); }} />
        }
        ListEmptyComponent={error ? null : searchQuery.trim() ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>{t('draftList.noMatchTitle', { query: searchQuery.trim() })}</Text>
            <AnimatedPressable onPress={() => setSearchQuery('')} accessibilityRole="button" accessibilityLabel={t('draftList.clearSearchA11y')}
              style={{ minHeight: Control.hit, justifyContent: 'center' }}>
              <Text style={styles.emptyCtaText}>{t('draftList.clearSearch')}</Text>
            </AnimatedPressable>
            {folderFilter !== 'all' && (
              <AnimatedPressable onPress={() => handleFolderFilterPress('all')} accessibilityRole="button" accessibilityLabel={t('draftList.showAllA11y')}
                style={{ minHeight: Control.hit, justifyContent: 'center' }}>
                <Text style={styles.emptyCtaText}>{t('draftList.showAll')}</Text>
              </AnimatedPressable>
            )}
          </View>
        ) : folderFilter !== 'all' ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>{t('draftList.emptyFolderTitle')}</Text>
            <AnimatedPressable onPress={() => setFolderFilter('all')} accessibilityRole="button" accessibilityLabel={t('draftList.showAllA11y')}
              style={{ minHeight: Control.hit, justifyContent: 'center' }}>
              <Text style={styles.emptyCtaText}>{t('draftList.showAll')}</Text>
            </AnimatedPressable>
          </View>
        ) : sourceFilter !== 'all' && sourceDrafts.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>{t('draftList.emptySourceTitle')}</Text>
            <Text style={styles.emptySubtitle}>{t('draftList.emptySourceBody')}</Text>
          </View>
        ) : <EmptyDraftsState
            styles={styles}
            reduceMotion={reduceMotion}
            onCreate={handleStartCreating}
          />
        }
      />

      <UndoToast
        visible={!!undoDraft}
        title={undoDraft && undoDraft.items.length === 1
          ? undoDraft.items[0].meta.title
          : t('draftList.draftsCount', { count: undoDraft?.items.length ?? 0 })}
        count={undoDraft?.items.length ?? 0}
        colors={colors}
        toastTranslateY={toastTranslateY}
        toastOpacity={toastOpacity}
        onUndo={handleUndoDelete}
        onDismiss={hideToast}
      />

      <DraftActionSheet
        draft={actionDraft}
        colors={colors}
        duplicating={duplicating}
        onDismiss={() => { if (!duplicating) setActionDraft(null); }}
        onOpen={() => { if (actionDraft) handleOpenDraft(actionDraft); setActionDraft(null); }}
        onDuplicate={() => { if (actionDraft) void handleDuplicateDraft(actionDraft); }}
        onDelete={() => { if (actionDraft) handleDeleteDraft(actionDraft); setActionDraft(null); }}
      />

      <DeleteConfirmSheet
        count={deleteConfirmDraft ? 1 : selectedIds.size}
        visible={!!deleteConfirmDraft || bulkDeleteConfirm}
        colors={colors}
        reduceMotion={reduceMotion}
        onCancel={() => { setDeleteConfirmDraft(null); setBulkDeleteConfirm(false); }}
        onConfirm={() => {
          if (bulkDeleteConfirm) {
            void handleBulkDelete();
          } else {
            handleConfirmDelete();
          }
        }}
      />

        <FolderPickSheet
        visible={folderPickVisible}
          folders={folders.filter(folder => selectedOriginKey !== null && folder.originKey === selectedOriginKey)}
        colors={colors}
        onDismiss={() => setFolderPickVisible(false)}
        onPick={(folderId) => { void handleBulkMove(folderId); }}
      />

      <CreatorFolderOrganizeSheet
        visible={organizeVisible}
        onClose={handleCloseOrganize}
        drafts={drafts}
        folders={folders}
        storages={storages}
        originKey={organizeOriginKey ?? ''}
        onFoldersChanged={loadDrafts}
        onDraftsChanged={loadDrafts}
      />
    </View>
  );
}
