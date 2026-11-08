import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Alert,
  Text,
  Pressable,
  ScrollView } from 'react-native';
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
import { useHaptic } from '../../hooks/useHaptic';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { Motion } from '../../theme/motionTokens';
import { CreatorFolderOrganizeSheet } from '../surfaces/CreatorFolderOrganizeSheet';
import { useDraftLibrary } from './draftList/useDraftLibrary';
import { useDuplicateDraft } from './draftList/useDuplicateDraft';
import { createStyles } from './draftList/draftListStyles';
import { DraftListSkeleton } from './draftList/DraftListSkeleton';
import { FilterTab } from './draftList/FilterTab';
import { DraftCard } from './draftList/DraftCard';
import { EmptyDraftsState } from './draftList/EmptyDraftsState';
import { UndoToast, DeleteConfirmSheet, DraftActionSheet } from './draftList/DraftListOverlays';

type FolderFilter = 'all' | 'unfiled' | { folderId: string };
type SortBy = 'recent' | 'name' | 'type';

const SORT_OPTIONS: { key: SortBy; label: string }[] = [
  { key: 'recent', label: 'Recent' },
  { key: 'name', label: 'Name' },
  { key: 'type', label: 'Type' },
];

export function CreatorDraftListScreen() {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { spring } = useMotionConfig();
  const reduceMotion = useReducedMotion();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { drafts, setDrafts, draftDocs, folders, loading, refreshing, error, loadDrafts } = useDraftLibrary();
  const [sortBy, setSortBy] = useState<SortBy>('recent');
  const [undoDraft, setUndoDraft] = useState<{ meta: DraftMeta; token: string } | null>(null);
  const [deleteConfirmDraft, setDeleteConfirmDraft] = useState<DraftMeta | null>(null);
  const [actionDraft, setActionDraft] = useState<DraftMeta | null>(null);
  const { duplicating, duplicateDraft } = useDuplicateDraft();
  const removalBusy = useRef(false);
  const undoBusy = useRef(false);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [folderFilter, setFolderFilter] = useState<FolderFilter>('all');
  const [organizeVisible, setOrganizeVisible] = useState(false);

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
    if (folderFilter === 'all') return sortedDrafts;
    if (folderFilter === 'unfiled') {
      return sortedDrafts.filter((d) => !d.folderId);
    }
    return sortedDrafts.filter((d) => d.folderId === folderFilter.folderId);
  }, [sortedDrafts, folderFilter]);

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

  const removeDraft = useCallback(async (draft: DraftMeta) => {
    if (removalBusy.current) return;
    removalBusy.current = true;
    try {
      const token = await CreatorDraftService.removeDraftWithUndo(draft.id);
      setUndoDraft({ meta: draft, token });
      setDrafts(previous => previous.filter(item => item.id !== draft.id));
      void loadDrafts();
      haptic.success();
      showToast();
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      undoTimerRef.current = setTimeout(() => {
        hideToast();
        setUndoDraft(null);
      }, DRAFT_UNDO_WINDOW_MS);
    } catch {
      Alert.alert('Could not remove draft', 'Your draft has been kept. Try again.');
    } finally {
      removalBusy.current = false;
    }
  }, [haptic, showToast, hideToast, setDrafts, loadDrafts]);

  const handleConfirmDelete = useCallback(() => {
    if (!deleteConfirmDraft) return;
    const draft = deleteConfirmDraft;
    setDeleteConfirmDraft(null);
    void removeDraft(draft);
  }, [deleteConfirmDraft, removeDraft]);

  const handleCancelDelete = useCallback(() => {
    haptic.light();
    setDeleteConfirmDraft(null);
  }, [haptic]);

  const handleSwipeDelete = removeDraft;

  const handleUndoDelete = useCallback(async () => {
    if (!undoDraft || undoBusy.current || removalBusy.current) return;
    undoBusy.current = true;
    removalBusy.current = true;
    try {
      const restored = await CreatorDraftService.undoDraftRemoval(undoDraft.meta.id, undoDraft.token);
      if (!restored) {
        Alert.alert('Undo expired', 'The draft could not be restored.');
      } else {
        setDrafts(previous => [undoDraft.meta, ...previous.filter(item => item.id !== undoDraft.meta.id)]);
        void loadDrafts();
        haptic.light();
      }
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setUndoDraft(null);
      hideToast();
    } catch {
      Alert.alert('Could not restore draft', 'Try Undo again before the undo window closes.');
    } finally {
      undoBusy.current = false;
      removalBusy.current = false;
    }
  }, [undoDraft, haptic, hideToast, setDrafts, loadDrafts]);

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
        reduceMotion={reduceMotion}
        onPress={() => handleOpenDraft(item)}
        onMore={() => setActionDraft(item)}
        onSwipeDelete={() => handleSwipeDelete(item)}
      />
    );
  }, [handleOpenDraft, handleSwipeDelete, draftDocs, styles, colors, reduceMotion]);

  if (loading) {
    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <Pressable
            onPress={() => navigation.goBack()}
            style={styles.backBtn}
            accessibilityLabel="Back"
            accessibilityHint="Returns to the previous screen"
            accessibilityRole="button"
          >
            <AppIcon concept="back" size="standard" color="textPrimary" decorative />
          </Pressable>
          <Text style={styles.headerTitle}>Drafts</Text>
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
        <Pressable
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          accessibilityLabel="Back"
          accessibilityHint="Returns to the previous screen"
          accessibilityRole="button"
        >
          <AppIcon concept="back" size="standard" color="textPrimary" decorative />
        </Pressable>
        <Text style={styles.headerTitle}>Drafts</Text>
        <Pressable
          onPress={handleOpenOrganize}
          style={({ pressed }) => [styles.organizeBtn, pressed && { opacity: 0.6 }]}
          accessibilityLabel="Organize folders"
          accessibilityHint="Opens the folder organizer"
          accessibilityRole="button"
          hitSlop={HitSlop.around(IconGrammar.standard)}
        >
          <AppIcon name="folder-open-outline" size="standard" color="textPrimary" decorative />
        </Pressable>
      </View>

      {/* Folder filter tabs — with project counts from ProjectFolderStore */}
      <ScrollView
        horizontal
        style={{ flexGrow: 0 }}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.folderTabBar}
      >
        <FilterTab
          label={`All Projects (${drafts.length})`}
          isActive={folderFilter === 'all'}
          onPress={() => handleFolderFilterPress('all')}
          colors={colors}
          accessibilityLabel="Show all projects"
          accessibilityHint="Filters the list to all projects"
        />
        <FilterTab
          label={`Unfiled (${drafts.filter(draft => !draft.folderId).length})`}
          isActive={folderFilter === 'unfiled'}
          onPress={() => handleFolderFilterPress('unfiled')}
          colors={colors}
          accessibilityLabel="Show unfiled drafts"
          accessibilityHint="Filters the list to unfiled drafts"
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
              accessibilityLabel={`Filter by folder ${folder.name}, ${count} projects`}
              accessibilityHint="Filters the list to this folder"
            />
          );
        })}
      </ScrollView>

      {/* Sort tabs */}
      <View style={styles.sortBar}>
        {SORT_OPTIONS.map((opt) => (
          <FilterTab
            key={opt.key}
            label={opt.label}
            isActive={sortBy === opt.key}
            onPress={() => setSortBy(opt.key)}
            colors={colors}
            accessibilityLabel={`Sort by ${opt.label}`}
            accessibilityHint="Sorts the draft list"
          />
        ))}
      </View>

      {error && (
        <View style={{ padding: Space.md }} accessibilityLiveRegion="polite">
          <Text style={{ color: colors.textSecondary }}>{error}</Text>
          <Pressable onPress={() => { void loadDrafts(); }} accessibilityRole="button" accessibilityLabel="Retry loading drafts"
            style={({ pressed }) => ({ minHeight: Control.hit, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <Text style={{ color: colors.textPrimary }}>Retry</Text>
          </Pressable>
        </View>
      )}
      <FlashList
        data={filteredDrafts}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <AppRefreshControl refreshing={refreshing} onRefresh={() => { void loadDrafts(); }} />
        }
        ListEmptyComponent={error ? null : folderFilter !== 'all' ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>No drafts in this folder</Text>
            <Pressable onPress={() => setFolderFilter('all')} accessibilityRole="button" accessibilityLabel="Show all drafts"
              style={{ minHeight: Control.hit, justifyContent: 'center' }}>
              <Text style={styles.emptyCtaText}>Show all drafts</Text>
            </Pressable>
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
        title={undoDraft?.meta.title ?? ''}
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
        draft={deleteConfirmDraft}
        colors={colors}
        reduceMotion={reduceMotion}
        onCancel={handleCancelDelete}
        onConfirm={handleConfirmDelete}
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
