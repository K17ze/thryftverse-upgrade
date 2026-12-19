/**
 * MoodboardSourcePicker — bottom-panel source surface for the moodboard
 * editor.
 *
 * Three sources share one rail surface behind a minimal segmented control
 * (text labels + a selection underline — not pills):
 *   Listings — marketplace picker items (existing PickerTile)
 *   Looks    — the user's published looks: real covers, a small play glyph
 *              on video, tile width derived from the look's own aspect.
 *              The tab carries two lanes behind a quiet sub-switcher:
 *              "Yours" (the author's own catalogue) and "Saved" (the looks
 *              the user saved from other creators — GET /looks?saved=true,
 *              the same lane the saved-looks surface reads). A curator can
 *              save anyone's visible look to their board from here.
 *   Photos   — a single honest "Import" tile that mounts MediaBrowserSheet
 *              (allowVideos, maxSelections 10, camera tile); confirmed
 *              assets enter the import job tray above the tabs
 *
 * Data ownership stays where it already lives: listing items arrive via
 * props from the screen's board hook; looks are fetched lazily on first
 * visit to the tab (never eagerly); photo imports run through
 * useMoodboardImport, which the screen composes.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator } from 'react-native';
import type { ImageContentFit } from 'expo-image';
import { useAppTheme } from '../../theme/ThemeContext';
import {
  Space,
  Stroke,
  Elevation,
  GlyphShadow,
  HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { HorizontalRail } from '../HorizontalRail';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { PremiumSkeletonTile } from '../flagship/skeleton/PremiumSkeletonTile';
import { useHaptic } from '../../hooks/useHaptic';
import { useConnectivity } from '../../hooks/useConnectivity';
import { useStore } from '../../store/useStore';
import {
  fetchLooksFromApi,
  type LookApiItem } from '../../services/looksApi';
import {
  addItemToMoodboard,
  type MoodboardItem } from '../../services/moodboardApi';
import {
  MediaBrowserSheet } from '../../creator/tools/MediaBrowser';
import {
  PickerTile,
  PICKER_TILE_SIZE,
  PICKER_TILE_GAP,
  PICKER_TILE_RADIUS } from './MoodboardPickerTile';
import { MoodboardImportTray } from './MoodboardImportTray';
import type { MoodboardImportController } from './useMoodboardImport';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Tabs ──
type SourceTab = 'listings' | 'looks' | 'photos';
const SOURCE_TABS: ReadonlyArray<{ key: SourceTab; labelKey: string }> = [
  { key: 'listings', labelKey: 'source.tabListings' },
  { key: 'looks', labelKey: 'source.tabLooks' },
  { key: 'photos', labelKey: 'source.tabPhotos' },
];

// ── Look tile geometry ──
const LOOK_TILE_HEIGHT = 88;
const LOOK_TILE_MIN_W = 56;
const LOOK_TILE_MAX_W = 150;
const LOOKS_PAGE_SIZE = 30;
const PHOTOS_MAX_SELECTIONS = 10;
const COVER_FIT: ImageContentFit = 'cover';
const SPINNER_SIZE = 'small' as const;
const POINTER_NONE = 'none' as const;

// ---------------------------------------------------------------------------
// useMyLooks — published looks for the current user, fetched once per
// creator id on first visit to the Looks tab.
// ---------------------------------------------------------------------------
type MyLooksState =
  | { status: 'idle' | 'loading' }
  | { status: 'error' }
  | { status: 'ready'; items: LookApiItem[] };

function useMyLooks(enabled: boolean) {
  const creatorId = useStore((state) => state.currentUser?.id ?? '');
  const [state, setState] = useState<MyLooksState>({ status: 'idle' });
  // The creator id the last fetch was issued for — a later sign-in re-fetches.
  const fetchedForRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!creatorId) {
      // No signed-in user — nothing to fetch; the empty state is honest.
      setState({ status: 'ready', items: [] });
      return;
    }
    setState({ status: 'loading' });
    try {
      // The author's own published looks, newest first: a picker over a
      // person's catalogue follows the catalogue's order, not the discovery
      // rank (sort=recent names it; the default would rank by engagement).
      const response = await fetchLooksFromApi({
        creatorId,
        status: 'published',
        sort: 'recent',
        limit: LOOKS_PAGE_SIZE,
      });
      setState({ status: 'ready', items: response.items });
    } catch {
      setState({ status: 'error' });
    }
  }, [creatorId]);

  useEffect(() => {
    if (!enabled || fetchedForRef.current === creatorId) return;
    fetchedForRef.current = creatorId;
    void load();
  }, [enabled, creatorId, load]);

  const retry = useCallback(() => {
    void load();
  }, [load]);

  return { state, retry };
}

// ---------------------------------------------------------------------------
// useSavedLooks — the caller's saved looks (the ?saved=true lane), fetched
// on first visit to the Saved sub-lane. Same lazy, per-identity shape as
// useMyLooks: a sign-in/out re-fetches, and the empty state is honest.
// ---------------------------------------------------------------------------
function useSavedLooks(enabled: boolean) {
  const userId = useStore((state) => state.currentUser?.id ?? '');
  const [state, setState] = useState<MyLooksState>({ status: 'idle' });
  const fetchedForRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) {
      setState({ status: 'ready', items: [] });
      return;
    }
    setState({ status: 'loading' });
    try {
      // The saved lane is inherently personal and already ordered (newest
      // save first) — neither sort nor status applies to it server-side.
      const response = await fetchLooksFromApi({
        saved: true,
        limit: LOOKS_PAGE_SIZE,
      });
      setState({ status: 'ready', items: response.items });
    } catch {
      setState({ status: 'error' });
    }
  }, [userId]);

  useEffect(() => {
    if (!enabled || fetchedForRef.current === userId) return;
    fetchedForRef.current = userId;
    void load();
  }, [enabled, userId, load]);

  const retry = useCallback(() => {
    void load();
  }, [load]);

  return { state, retry };
}

function lookCoverUri(look: LookApiItem): string {
  // Video looks serve m3u8 in mediaUrl — the JPEG poster is the cover.
  return look.posterUrl ?? look.mediaUrl;
}

function lookAspect(look: LookApiItem): number {
  if (look.coverAspectRatio != null && look.coverAspectRatio > 0) {
    return look.coverAspectRatio;
  }
  if (look.mediaWidth != null && look.mediaHeight != null && look.mediaHeight > 0) {
    return look.mediaWidth / look.mediaHeight;
  }
  return 1;
}

// ---------------------------------------------------------------------------
// Panes
// ---------------------------------------------------------------------------
function ListingsPane({
  items,
  onAddListing,
}: {
  items: MoodboardItem[];
  onAddListing: (item: MoodboardItem) => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  if (items.length === 0) {
    return (
      <View style={styles.paneEmpty}>
        <AppIcon
          name="images"
          size={IconSize.lg}
          color={colors.textMuted}
          accessible={false}
        />
        <Text style={[styles.paneEmptyText, { color: colors.textMuted }]}>
          {t('source.listingsEmpty')}
        </Text>
      </View>
    );
  }
  return (
    <HorizontalRail
      contentContainerStyle={styles.railContent}
      showsHorizontalScrollIndicator={false}
    >
      {items.map((item) => (
        <PickerTile key={item.id} item={item} onPress={() => onAddListing(item)} />
      ))}
    </HorizontalRail>
  );
}

function LookTile({
  look,
  pending,
  onPress,
}: {
  look: LookApiItem;
  pending: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  const width = Math.round(
    Math.min(LOOK_TILE_MAX_W, Math.max(LOOK_TILE_MIN_W, LOOK_TILE_HEIGHT * lookAspect(look))),
  );
  return (
    <AnimatedPressable
      style={[
        styles.lookTile,
        { width, backgroundColor: colors.surfaceAlt, borderColor: colors.borderSubtle },
      ]}
      onPress={onPress}
      disabled={pending}
      activeOpacity={0.85}
      scaleValue={0.97}
      accessibilityRole="button"
      accessibilityLabel={t('source.addLookA11y', { title: look.title || t('import.media') })}
      accessibilityHint={t('source.addLook')}
      // The narrowest tile is LOOK_TILE_MIN_W wide by LOOK_TILE_HEIGHT tall —
      // already past the 48pt target, so the derivation is 0 today and grows
      // on its own if the floor ever drops below it.
      hitSlop={HitSlop.around(LOOK_TILE_MIN_W)}
    >
      <CachedImage
        uri={lookCoverUri(look)}
        style={styles.lookCover}
        contentFit={COVER_FIT}
        accessible={false}
      />
      {look.mediaType === 'video' && (
        <View style={styles.playGlyph} pointerEvents={POINTER_NONE}>
          <AppIcon
            name="play"
            size={IconSize.sm}
            color={colors.scrimTextPrimary}
            glyphStyle={GlyphShadow.glyph}
            accessible={false}
          />
        </View>
      )}
      {pending && (
        <View
          style={[styles.lookPending, { backgroundColor: colors.mediaOverlayScrim }]}
          pointerEvents={POINTER_NONE}
        >
          <ActivityIndicator size={SPINNER_SIZE} color={colors.scrimTextPrimary} />
        </View>
      )}
    </AnimatedPressable>
  );
}

// ── Looks sub-lanes ──
// The Looks tab curates from two pools: the author's own catalogue and the
// looks they saved from other creators. One quiet sub-switcher (the tab
// grammar at caption scale — not pills) chooses the rail; each lane keeps
// its own loading / error / empty states so a failure in one never masquerades
// as the other's content.
type LooksLane = 'yours' | 'saved';
const LOOKS_LANES: ReadonlyArray<{ key: LooksLane; labelKey: string }> = [
  { key: 'yours', labelKey: 'source.laneYours' },
  { key: 'saved', labelKey: 'source.laneSaved' },
];

function LooksLaneError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  return (
    <View style={styles.paneEmpty}>
      <AppIcon
        name="alert"
        size={IconSize.lg}
        color={colors.textMuted}
        accessible={false}
      />
      <Text style={[styles.paneEmptyText, { color: colors.textMuted }]}>
        {message}
      </Text>
      <AnimatedPressable
        onPress={onRetry}
        activeOpacity={0.7}
        scaleValue={0.97}
        accessibilityRole="button"
        accessibilityLabel={t('source.retryLooks')}
        accessibilityHint={t('source.retryLooksHint')}
        // A caption-height text box (~18pt) plus the default slop lands
        // under the floor vertically — derive the remainder up to 48.
        hitSlop={HitSlop.around(IconSize.compact)}
      >
        <Text style={[styles.retryText, { color: colors.textPrimary }]}>
          {t('source.retry')}
        </Text>
      </AnimatedPressable>
    </View>
  );
}

function LooksPane({
  lane,
  onSelectLane,
  yoursState,
  savedState,
  pendingLookId,
  onSelectLook,
  onRetryYours,
  onRetrySaved,
  notice,
}: {
  lane: LooksLane;
  onSelectLane: (lane: LooksLane) => void;
  yoursState: MyLooksState;
  savedState: MyLooksState;
  pendingLookId: string | null;
  onSelectLook: (look: LookApiItem) => void;
  onRetryYours: () => void;
  onRetrySaved: () => void;
  notice: string | null;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  const state = lane === 'saved' ? savedState : yoursState;
  const onRetry = lane === 'saved' ? onRetrySaved : onRetryYours;

  let body: React.ReactNode;
  if (state.status === 'error') {
    body = (
      <LooksLaneError
        message={lane === 'saved' ? t('source.savedError') : t('source.looksError')}
        onRetry={onRetry}
      />
    );
  } else if (state.status !== 'ready') {
    body = (
      <View style={styles.skeletonRail}>
        {Array.from({ length: 4 }).map((_, index) => (
          <PremiumSkeletonTile
            key={index}
            width={PICKER_TILE_SIZE}
            height={LOOK_TILE_HEIGHT}
            borderRadius={PICKER_TILE_RADIUS}
          />
        ))}
      </View>
    );
  } else if (state.items.length === 0) {
    body = (
      <View style={styles.paneEmpty}>
        <AppIcon
          name="layers"
          size={IconSize.lg}
          color={colors.textMuted}
          accessible={false}
        />
        <Text style={[styles.paneEmptyText, { color: colors.textMuted }]}>
          {lane === 'saved' ? t('source.savedEmpty') : t('source.looksEmpty')}
        </Text>
      </View>
    );
  } else {
    body = (
      <HorizontalRail
        contentContainerStyle={styles.railContent}
        showsHorizontalScrollIndicator={false}
      >
        {state.items.map((look) => (
          <LookTile
            key={look.id}
            look={look}
            pending={pendingLookId === look.id}
            onPress={() => onSelectLook(look)}
          />
        ))}
      </HorizontalRail>
    );
  }

  return (
    <View>
      {/* Lane sub-switcher — the tab grammar at caption scale. */}
      <View style={styles.laneBar}>
        {LOOKS_LANES.map((laneOption) => {
          const active = lane === laneOption.key;
          const label = t(laneOption.labelKey);
          return (
            <AnimatedPressable
              key={laneOption.key}
              style={styles.laneButton}
              onPress={() => onSelectLane(laneOption.key)}
              activeOpacity={0.7}
              scaleValue={0.97}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: active }}
            >
              <Text
                style={[
                  styles.laneLabel,
                  { color: active ? colors.textPrimary : colors.textMuted },
                ]}
              >
                {label}
              </Text>
              <View
                style={[
                  styles.laneIndicator,
                  { backgroundColor: active ? colors.textPrimary : 'transparent' },
                ]}
              />
            </AnimatedPressable>
          );
        })}
      </View>
      {body}
      {notice && (
        <Text style={[styles.noticeText, { color: colors.dangerText }]}>{notice}</Text>
      )}
    </View>
  );
}

function PhotosPane({
  isOffline,
  onOpenBrowser,
}: {
  isOffline: boolean;
  onOpenBrowser: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  return (
    <View style={styles.photosPane}>
      <AnimatedPressable
        style={styles.importTile}
        onPress={onOpenBrowser}
        activeOpacity={0.85}
        scaleValue={0.97}
        accessibilityRole="button"
        accessibilityLabel={t('source.importMedia')}
        accessibilityHint={t('source.importMediaHint')}
      >
        <View
          style={[
            styles.importTileInner,
            { borderColor: colors.border, backgroundColor: colors.surfaceAlt },
          ]}
        >
          <AppIcon
            name="images-outline"
            size={IconSize.lg}
            color={colors.textPrimary}
            accessible={false}
          />
        </View>
        <Text style={[styles.importLabel, { color: colors.textPrimary }]}>
          {t('source.importLabel')}
        </Text>
      </AnimatedPressable>
      {isOffline && (
        <Text style={[styles.offlineNote, { color: colors.textMuted }]}>
          {t('source.offlineNote')}
        </Text>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
export interface MoodboardSourcePickerProps {
  moodboardId: string;
  pickerItems: MoodboardItem[];
  onAddListing: (item: MoodboardItem) => void;
  /**
   * Optional override for the look-add mutation. Receives the tapped look
   * (the picker already holds its server-resolved display fields). When
   * omitted, the picker adds the look itself via the verified REST path.
   */
  onAddLook?: (look: LookApiItem) => void | Promise<void>;
  importHook: MoodboardImportController;
  /** Board refresh callback — fired after an item lands on the board. The
   *  return is ignored — `Promise<unknown>` so `board.reconcileBoard`
   *  (which reports whether the re-fetch succeeded) can be passed directly. */
  onItemAdded: () => void | Promise<unknown>;
}

export function MoodboardSourcePicker({
  moodboardId,
  pickerItems,
  onAddListing,
  onAddLook,
  importHook,
  onItemAdded,
}: MoodboardSourcePickerProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const [tab, setTab] = useState<SourceTab>('listings');
  const [looksLane, setLooksLane] = useState<LooksLane>('yours');
  const [browserVisible, setBrowserVisible] = useState(false);
  const [pendingLookId, setPendingLookId] = useState<string | null>(null);
  const [looksNotice, setLooksNotice] = useState<string | null>(null);
  // Both lanes fetch lazily — each on first visit to its rail, so opening
  // the Looks tab never pays for the Saved lane (and vice versa).
  const { state: yoursState, retry: retryYours } = useMyLooks(tab === 'looks');
  const { state: savedState, retry: retrySaved } = useSavedLooks(
    tab === 'looks' && looksLane === 'saved',
  );

  const handleSelectTab = useCallback(
    (next: SourceTab) => {
      if (next === tab) return;
      haptic.selection();
      setTab(next);
    },
    [tab, haptic],
  );

  const handleSelectLooksLane = useCallback(
    (next: LooksLane) => {
      if (next === looksLane) return;
      haptic.selection();
      setLooksNotice(null);
      setLooksLane(next);
    },
    [looksLane, haptic],
  );

  const handleSelectLook = useCallback(
    async (look: LookApiItem) => {
      if (pendingLookId) return;
      haptic.selection();
      setPendingLookId(look.id);
      setLooksNotice(null);
      try {
        if (onAddLook) {
          await onAddLook(look);
        } else {
          await addItemToMoodboard(moodboardId, { source: 'look', lookId: look.id });
        }
        await onItemAdded();
      } catch {
        haptic.error();
        setLooksNotice(t('source.looksAddError'));
      } finally {
        setPendingLookId(null);
      }
    },
    [pendingLookId, haptic, onAddLook, moodboardId, onItemAdded, t],
  );

  return (
    <View style={styles.picker}>
      {/* Import job tray — visible only while upload jobs exist */}
      <MoodboardImportTray
        jobs={importHook.jobs}
        isOffline={isOffline}
        onRetry={importHook.retry}
        onDismiss={importHook.dismiss}
      />

      {/* Source tabs — text labels + selection underline */}
      <View style={[styles.tabBar, { borderBottomColor: colors.borderSubtle }]}>
        {SOURCE_TABS.map((sourceTab) => {
          const active = tab === sourceTab.key;
          const label = t(sourceTab.labelKey);
          return (
            <AnimatedPressable
              key={sourceTab.key}
              style={styles.tabButton}
              onPress={() => handleSelectTab(sourceTab.key)}
              activeOpacity={0.7}
              scaleValue={0.97}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityHint={t('source.tabHint', { tab: label.toLowerCase() })}
              accessibilityState={{ selected: active }}
            >
              <Text
                style={[
                  styles.tabLabel,
                  { color: active ? colors.textPrimary : colors.textMuted },
                ]}
              >
                {label}
              </Text>
              <View
                style={[
                  styles.tabIndicator,
                  { backgroundColor: active ? colors.textPrimary : 'transparent' },
                ]}
              />
            </AnimatedPressable>
          );
        })}
      </View>

      {/* Active source pane */}
      {tab === 'listings' && (
        <ListingsPane items={pickerItems} onAddListing={onAddListing} />
      )}
      {tab === 'looks' && (
        <LooksPane
          lane={looksLane}
          onSelectLane={handleSelectLooksLane}
          yoursState={yoursState}
          savedState={savedState}
          pendingLookId={pendingLookId}
          onSelectLook={(lookId) => void handleSelectLook(lookId)}
          onRetryYours={retryYours}
          onRetrySaved={retrySaved}
          notice={looksNotice}
        />
      )}
      {tab === 'photos' && (
        <PhotosPane isOffline={isOffline} onOpenBrowser={() => setBrowserVisible(true)} />
      )}

      {/* Camera-roll browser — real gallery, real assets only */}
      <MediaBrowserSheet
        visible={browserVisible}
        onClose={() => setBrowserVisible(false)}
        onConfirm={(assets) => importHook.enqueue(assets)}
        maxSelections={PHOTOS_MAX_SELECTIONS}
        showCameraTile
        allowVideos
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Static styles — theme colors are applied inline at the call site
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  picker: {
    gap: Space.xs },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Space.lg,
    paddingHorizontal: Space.md,
    borderBottomWidth: Stroke.hairline },
  tabButton: {
    alignItems: 'center',
    paddingTop: Space.xs },
  tabLabel: {
    fontSize: TypographyV2.captionElevated.size,
    fontFamily: TypographyV2.captionElevated.fontFamily,
    paddingBottom: Space.sm },
  tabIndicator: {
    height: Stroke.emphasis,
    alignSelf: 'stretch' },
  // Lane sub-switcher — the tab grammar at caption scale inside the Looks
  // pane. No bottom hairline of its own: the tab bar above already draws the
  // pane's top edge, and a second rule would stack lines.
  laneBar: {
    flexDirection: 'row',
    gap: Space.md,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs },
  laneButton: {
    alignItems: 'center' },
  laneLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    paddingBottom: Space.xxs },
  laneIndicator: {
    height: Stroke.emphasis,
    alignSelf: 'stretch' },
  railContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    paddingBottom: Space.sm,
    gap: PICKER_TILE_GAP },
  skeletonRail: {
    flexDirection: 'row',
    gap: PICKER_TILE_GAP,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    paddingBottom: Space.sm },
  paneEmpty: {
    minHeight: LOOK_TILE_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  paneEmptyText: {
    fontSize: TypographyV2.caption.size,
    fontFamily: TypographyV2.caption.fontFamily },
  retryText: {
    fontSize: TypographyV2.captionElevated.size,
    fontFamily: TypographyV2.captionElevated.fontFamily },
  noticeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    paddingHorizontal: Space.md,
    paddingBottom: Space.xs },
  // Shadow host — carries the rail-tile elevation + hairline ring; the cover
  // inside clips itself, so the host stays unclipped and the iOS shadow lives.
  lookTile: {
    position: 'relative',
    height: LOOK_TILE_HEIGHT,
    borderRadius: PICKER_TILE_RADIUS,
    borderWidth: Stroke.hairline,
    ...Elevation.subtle },
  lookCover: {
    width: '100%',
    height: '100%',
    borderRadius: PICKER_TILE_RADIUS },
  playGlyph: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center' },
  lookPending: {
    ...StyleSheet.absoluteFill,
    borderRadius: PICKER_TILE_RADIUS,
    alignItems: 'center',
    justifyContent: 'center' },
  photosPane: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    paddingBottom: Space.sm },
  importTile: {
    alignItems: 'flex-start',
    gap: Space.xxs },
  importTileInner: {
    width: PICKER_TILE_SIZE,
    height: PICKER_TILE_SIZE,
    borderRadius: PICKER_TILE_RADIUS,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center' },
  importLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  offlineNote: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    flexShrink: 1 } });
