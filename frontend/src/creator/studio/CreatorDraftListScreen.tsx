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
import { Control, IconGrammar, HitSlop, Space } from '../../theme/designTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { CreatorDraftService, DRAFT_UNDO_WINDOW_MS, type DraftMeta } from '../core/projectStore/drafts';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useHaptic } from '../../hooks/useHaptic';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { Motion } from '../../theme/motionTokens';
import { CreatorFolderOrganizeSheet } from './CreatorFolderOrganizeSheet';
import { useDraftLibrary } from './draftList/useDraftLibrary';
import { useDuplicateDraft } from './draftList/useDuplicateDraft';
import { createStyles } from './draftList/draftListStyles';
import { DraftListSkeleton } from './draftList/DraftListSkeleton';
import { FilterTab } from './draftList/FilterTab';
import { DraftCard } from './draftList/DraftCard';
import { EmptyDraftsState } from './draftList/EmptyDraftsState';
import { UndoToast, DeleteConfirmSheet, DraftActionSheet, FolderPickSheet } from './draftList/DraftListOverlays';
import { filterDraftsByTitleAndFolder } from './draftList/draftSearch';

type FolderFilter = 'all' | 'unfiled' | { folderId: string };
type SortBy = 'recent' | 'name' | 'type';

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
  // Two-column grid. FlashList v2 has no columnWrapperStyle, so the
  // gutter lives on the card (marginHorizontal: Space.xs) and the list
  // edge padding is Space.xs — media wells land on the same 16px edge
  // as the folder tabs with a 16px gap between columns.
  const cardWidth = Math.max(140, Math.floor((windowWidth - Space.xs * 2) / 2 - Space.md));
  const { drafts, setDrafts, draftDocs, folders, loading, refreshing, error, loadDrafts } = useDraftLibrary();
  const [sortBy, setSortBy] = useState<SortBy>('recent');
  const [undoDraft, setUndoDraft] = useState<{ items: { meta: DraftMeta; token: string }[] } | null>(null);
  const [deleteConfirmDraft, setDeleteConfirmDraft] = useState<DraftMeta | null>(null);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [folderPickVisible, setFolderPickVisible] = useState(false);
  const [actionDraft, setActionDraft] = useState<DraftMeta | null>(null);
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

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

  const filteredDrafts = useMemo(() => {
    return filterDraftsByTitleAndFolder(sortedDrafts, searchQuery, folderFilter);
  }, [sortedDrafts, folderFilter, searchQuery]);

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
    haptic.light();
    setOrganizeVisible(true);
  }, [haptic]);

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

  const handleOpenDraft = useCallback((draft: DraftMeta) => {
    haptic.light();
    navigation.navigate('CreatorStudio', {
      type: draft.type,
      draftId: draft.id });
  }, [navigation, haptic]);

  const handleDeleteDraft = useCallback((draft: DraftMeta) => {
    haptic.selection();
    setDeleteConfirmDraft(draft);
  }, [haptic]);

  const armUndoToast = useCallback((items: { meta: DraftMeta; token: string }[]) => {
    setUndoDraft({ items });
    haptic.success();
    showToast();
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      hideToast();
      setUndoDraft(null);
    }, DRAFT_UNDO_WINDOW_MS);
  }, [haptic, showToast, hideToast]);

  const removeDraft = useCallback(async (draft: DraftMeta) => {
    if (removalBusy.current) return;
    removalBusy.current = true;
    try {
      const token = await CreatorDraftService.removeDraftWithUndo(draft.id);
      armUndoToast([{ meta: draft, token }]);
      setDrafts(previous => previous.filter(item => item.id !== draft.id));
      void loadDrafts();
    } catch {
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

  const handleCardPress = useCallback((draft: DraftMeta) => {
    if (selectionMode) {
      haptic.selection();
      setSelectedIds(previous => {
        const next = new Set(previous);
        if (next.has(draft.id)) next.delete(draft.id); else next.add(draft.id);
        return next;
      });
      return;
    }
    handleOpenDraft(draft);
  }, [selectionMode, haptic, handleOpenDraft]);

  const handleCardLongPress = useCallback((draft: DraftMeta) => {
    haptic.medium();
    setSelectionMode(true);
    setSelectedIds(new Set([draft.id]));
  }, [haptic]);

  const handleBulkDelete = useCallback(async () => {
    setBulkDeleteConfirm(false);
    const ids = [...selectedIds];
    if (ids.length === 0 || removalBusy.current) return;
    removalBusy.current = true;
    exitSelectionMode();
    try {
      const removed: { meta: DraftMeta; token: string }[] = [];
      for (const id of ids) {
        const meta = drafts.find(item => item.id === id);
        if (!meta) continue;
        try {
          const token = await CreatorDraftService.removeDraftWithUndo(id);
          removed.push({ meta, token });
        } catch {
          // Per-item failure is non-fatal — keep going so one corrupt
          // index entry cannot wedge the whole bulk action.
        }
      }
      if (removed.length > 0) {
        armUndoToast(removed);
        const removedIds = new Set(removed.map(entry => entry.meta.id));
        setDrafts(previous => previous.filter(item => !removedIds.has(item.id)));
        void loadDrafts();
      }
    } finally {
      removalBusy.current = false;
    }
  }, [selectedIds, drafts, armUndoToast, setDrafts, loadDrafts, exitSelectionMode]);

  const handleBulkMove = useCallback(async (folderId: string | null) => {
    setFolderPickVisible(false);
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    exitSelectionMode();
    const moved = new Set<string>();
    for (const id of ids) {
      try {
        await CreatorDraftService.moveDraftToFolder(id, folderId);
        moved.add(id);
      } catch {
        // Same per-item tolerance as bulk delete.
      }
    }
    if (moved.size > 0) {
      setDrafts(previous => previous.map(item =>
        moved.has(item.id) ? { ...item, folderId: folderId ?? undefined } : item));
      void loadDrafts();
      haptic.success();
    }
  }, [selectedIds, setDrafts, loadDrafts, exitSelectionMode, haptic]);

  const handleConfirmDelete = useCallback(() => {
    if (!deleteConfirmDraft) return;
    const draft = deleteConfirmDraft;
    setDeleteConfirmDraft(null);
    void removeDraft(draft);
  }, [deleteConfirmDraft, removeDraft]);

  const handleUndoDelete = useCallback(async () => {
    if (!undoDraft || undoBusy.current || removalBusy.current) return;
    undoBusy.current = true;
    removalBusy.current = true;
    try {
      const restored: DraftMeta[] = [];
      for (const entry of undoDraft.items) {
        try {
          const ok = await CreatorDraftService.undoDraftRemoval(entry.meta.id, entry.token);
          if (ok) restored.push(entry.meta);
        } catch {
          // A single expired token must not block restoring the rest.
        }
      }
      if (restored.length === 0) {
        Alert.alert(t('draftList.undoExpiredTitle'), t('draftList.undoExpiredBody'));
      } else {
        const restoredIds = new Set(restored.map(meta => meta.id));
        setDrafts(previous => [
          ...restored,
          ...previous.filter(item => !restoredIds.has(item.id)),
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

  const handleDuplicateDraft = useCallback(async (draft: DraftMeta) => {
    if (await duplicateDraft(draft)) {
      setActionDraft(null);
      await loadDrafts();
    }
  }, [duplicateDraft, loadDrafts]);

  const handleStartCreating = useCallback(() => {
    navigation.navigate('CreatorStudio', { type: 'look' });
  }, [navigation]);

  const renderItem = useCallback(({ item }: { item: DraftMeta }) => {
    const doc = draftDocs[item.id];
    return (
      <DraftCard
        item={item}
        doc={doc}
        colors={colors}
        styles={styles}
        cardWidth={cardWidth}
        selected={selectedIds.has(item.id)}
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
              disabled={selectedIds.size === 0}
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
              <AppIcon name="folder-open-outline" size="standard" color="textPrimary" decorative />
            </AnimatedPressable>
          </>
        )}
      </View>

      {/* Folder filter tabs — with project counts from ProjectFolderStore */}
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        style={{ flexGrow: 0 }}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.folderTabBar}
      >
        <FilterTab
          label={t('draftList.allProjects', { count: drafts.length })}
          isActive={folderFilter === 'all'}
          onPress={() => handleFolderFilterPress('all')}
          colors={colors}
          accessibilityLabel={t('draftList.showAllProjectsA11y')}
          accessibilityHint={t('draftList.showAllProjectsHint')}
        />
        <FilterTab
          label={t('draftList.unfiled', { count: drafts.filter(draft => !draft.folderId).length })}
          isActive={folderFilter === 'unfiled'}
          onPress={() => handleFolderFilterPress('unfiled')}
          colors={colors}
          accessibilityLabel={t('draftList.showUnfiledA11y')}
          accessibilityHint={t('draftList.showUnfiledHint')}
        />
        {folders.map((folder) => {
          const isActive =
            typeof folderFilter !== 'string' && folderFilter.folderId === folder.id;
          const count = drafts.filter(draft => draft.folderId === folder.id).length;
          return (
            <FilterTab
              key={folder.id}
              label={`${folder.name} (${count})`}
              isActive={isActive}
              onPress={() => handleFolderFilterPress({ folderId: folder.id })}
              colors={colors}
              accessibilityLabel={t('draftList.folderFilterA11y', { name: folder.name, count })}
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
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        numColumns={2}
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
        folders={folders}
        colors={colors}
        onDismiss={() => setFolderPickVisible(false)}
        onPick={(folderId) => { void handleBulkMove(folderId); }}
      />

      <CreatorFolderOrganizeSheet
        visible={organizeVisible}
        onClose={handleCloseOrganize}
        drafts={drafts}
        folders={folders}
        onFoldersChanged={loadDrafts}
        onDraftsChanged={loadDrafts}
      />
    </View>
  );
}
