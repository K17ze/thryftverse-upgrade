import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
  ImageStyle,
  Pressable } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { ChromeGeometry, Space, Radius, Stroke, Control, LetterSpacing, PressScale, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { RootStackParamList } from '../navigation/types';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { CachedImage } from '../components/CachedImage';
import { HorizontalRail } from '../components/HorizontalRail';
import { OfflineBanner } from '../components/OfflineBanner';
import { MoodboardTrashSheet } from '../components/MoodboardTrashSheet';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { AppInput } from '../components/ui/AppInput';
import { PremiumSkeletonTile } from '../components/flagship/skeleton/PremiumSkeletonTile';
import {
  FlagshipScreen,
  FlagshipHeader,
  FlagshipState } from '../components/flagship';
import { useHaptic } from '../hooks/useHaptic';
import { useConnectivity } from '../hooks/useConnectivity';
import { useReducedMotion } from '../hooks/useReducedMotion';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import {
  fetchMoodboards,
  fetchPublicMoodboards,
  type Moodboard } from '../services/moodboardApi';
import { collageSlots } from '../components/moodboard/collageSlots';
import { formatRelativeTime } from '../components/moodboard/relativeTime';
import { useFeatureFlag } from '../analytics';
import { useAppTranslation } from '../i18n/useAppTranslation';

type NavT = NativeStackNavigationProp<RootStackParamList>;

// ── Helpers ──
// Relative-time metadata formatting lives in components/moodboard/relativeTime
// (copy-catalogue units, tested against the English bundle).

// ── Layout constants ──
const USER_CARD_WIDTH = 200;
const USER_CARD_HEIGHT = 240;
const MASONRY_GAP = Space.sm;
const MASONRY_COLUMN_COUNT = 2;
const MASONRY_PADDING = Space.md;

// Seam between cover-collage tiles (the inset between composed slots) —
// Pinterest's own board covers use a 2dp seam (board_section_inter_item_margin).
const COLLAGE_GAP = Space.xxs;

// Deterministic masonry heights for public moodboard cards
const MASONRY_ASPECT_RATIOS = [1.2, 1.0, 1.35, 0.95] as const;

// ---------------------------------------------------------------------------
// Moodboard cover collage — the board cover composed as a real object
// ---------------------------------------------------------------------------
/* REA grounding (Pinterest 14.43.0 via rea 6.3.0 / JADX 0.7.1, DEX string
 * pool; evidence ev_3da80d9c9ba1add6…): the board cover is a purpose-built
 * rendered object, not a stamped grid — `OneBoardGridExpandedView`,
 * `MiniBoardGridExpandedView`, `board_cover_image`, `board.has_custom_cover`
 * (the board models cover composition explicitly). A 2x2 grid padded with
 * empty cells for a 2- or 3-item board read as missing content; the
 * composition ladder in `collageSlots` (1 full bleed / 2 stacked halves /
 * 3 L-arrangement / 4 quadrants) tiles the cover exactly so every board
 * reads as an authored cover. */
const CoverCollage = React.memo(function CoverCollage({
  moodboard,
  width,
  height }: {
  moodboard: Moodboard;
  width: number;
  height: number;
}) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const items = moodboard.items.slice(0, 4);
  const coverUri = moodboard.coverImage || items[0]?.imageUri;

  if (items.length === 0 && !coverUri) {
    // Empty moodboard — a quiet placeholder surface with a muted glyph, not
    // a blank hole in the grid.
    return (
      <View
        style={[styles.coverPlaceholder, { width, height, backgroundColor: colors.surfaceAlt }]}
      >
        <AppIcon name="images" size={IconSize.lg} color={colors.textMuted} accessible={false} />
      </View>
    );
  }

  if (items.length <= 1) {
    // Single item or cover image — full bleed. The board's cover placeholder
    // fields come from the asset that produced coverImage; a single item's
    // own fields stand in when the cover URL IS that item's image.
    const single = items[0];
    const coverFromItem = !moodboard.coverImage && single;
    return (
      <CachedImage
        uri={coverUri ?? single?.imageUri}
        style={{ width, height } as ImageStyle}
        contentFit="cover"
        priority="normal"
        blurhash={coverFromItem ? (single.blurhash ?? undefined) : (moodboard.coverBlurhash ?? undefined)}
        previewUri={coverFromItem ? (single.lqip ?? undefined) : (moodboard.coverLqip ?? undefined)}
        focalPoint={coverFromItem ? (single.focalPoint ?? undefined) : (moodboard.coverFocalPoint ?? undefined)}
        downscaleWidth={width}
        accessible={false}
      />
    );
  }

  // 2-4 items: composed slots (stacked halves / L / quadrants) — the cover
  // tiles exactly, with COLLAGE_GAP seams reading as deliberate grid lines
  // over the surfaceAlt behind them.
  const slots = collageSlots(items.length, width, height, COLLAGE_GAP);

  return (
    <View style={{ width, height }} accessible={false}>
      {slots.map((slot) => {
        const img = items[slot.index];
        if (!img) return null;
        return (
          <View
            key={img.id}
            style={{
              position: 'absolute',
              left: slot.left,
              top: slot.top,
              width: slot.width,
              height: slot.height,
              overflow: 'hidden' }}
          >
            <CachedImage
              uri={img.imageUri}
              style={{ width: '100%', height: '100%' } as ImageStyle}
              contentFit="cover"
              priority="normal"
              blurhash={img.blurhash ?? undefined}
              previewUri={img.lqip ?? undefined}
              focalPoint={img.focalPoint ?? undefined}
              downscaleWidth={Math.ceil(Math.max(slot.width, slot.height))}
              accessible={false}
            />
          </View>
        );
      })}
    </View>
  );
});

// ---------------------------------------------------------------------------
// User moodboard rail card — 200pt wide, cover collage + title + item count
// ---------------------------------------------------------------------------
const UserMoodboardCard = React.memo(function UserMoodboardCard({
  moodboard,
  onPress }: {
  moodboard: Moodboard;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { t } = useAppTranslation('moodboard');

  return (
    <AnimatedPressable
      style={[styles.userCard, { width: USER_CARD_WIDTH }]}
      onPress={onPress}
      activeOpacity={0.92}
      scaleValue={0.98}
      accessibilityRole="button"
      accessibilityLabel={t('home.cardA11y', { title: moodboard.title, count: moodboard.items.length })}
      accessibilityHint={t('home.openEditorHint')}
    >
      {/* Media frame gets the hairline + radius; meta sits below it, unboxed —
          the Pinterest board-card grammar (rounded media, open metadata). */}
      <View style={styles.userCardImageWrap}>
        <CoverCollage moodboard={moodboard} width={USER_CARD_WIDTH} height={USER_CARD_HEIGHT - 56} />
      </View>
      <View style={styles.userCardMeta} pointerEvents="none">
        <Text style={styles.userCardTitle} numberOfLines={1}>
          {moodboard.title}
        </Text>
        <View style={styles.userCardMetaRow}>
          <Text style={styles.userCardCount} numberOfLines={1}>
            {t('home.itemCount', { count: moodboard.items.length })}
          </Text>
          {moodboard.updatedAt ? (
            <>
              <Text style={styles.userCardMetaDot}>·</Text>
              <Text style={styles.userCardUpdated} numberOfLines={1}>
                {formatRelativeTime(moodboard.updatedAt, t)}
              </Text>
            </>
          ) : null}
        </View>
      </View>
    </AnimatedPressable>
  );
});

// ---------------------------------------------------------------------------
// Public moodboard masonry card — cover collage + title + curator
// ---------------------------------------------------------------------------
const PublicMoodboardCard = React.memo(function PublicMoodboardCard({
  moodboard,
  onPress,
  cardHeight }: {
  moodboard: Moodboard;
  onPress: () => void;
  cardHeight: number;
}) {
  const styles = useStyles();
  const { t } = useAppTranslation('moodboard');
  const { width: SCREEN_W } = useWindowDimensions();
  const MASONRY_COL_WIDTH =
    (SCREEN_W - MASONRY_PADDING * 2 - MASONRY_GAP * (MASONRY_COLUMN_COUNT - 1)) /
    MASONRY_COLUMN_COUNT;

  return (
    <AnimatedPressable
      style={[styles.publicCard, { width: MASONRY_COL_WIDTH }]}
      onPress={onPress}
      activeOpacity={0.92}
      scaleValue={0.98}
      accessibilityRole="button"
      accessibilityLabel={t('home.cardA11yBy', { title: moodboard.title, curator: moodboard.curator, count: moodboard.items.length })}
      accessibilityHint={t('home.openEditorHint')}
    >
      <View style={[styles.publicCardImageWrap, { height: cardHeight }]}>
        <CoverCollage moodboard={moodboard} width={MASONRY_COL_WIDTH} height={cardHeight} />
      </View>
      <View style={styles.publicCardMeta}>
        <Text style={styles.publicCardTitle} numberOfLines={2}>
          {moodboard.title}
        </Text>
        <View style={styles.publicCardCuratorRow}>
          <CachedImage
            uri={moodboard.curatorAvatar}
            style={styles.publicCardAvatar}
            contentFit="cover"
            accessible={false}
          />
          <Text style={styles.publicCardCurator} numberOfLines={1}>
            {moodboard.curator}
          </Text>
        </View>
      </View>
    </AnimatedPressable>
  );
});

// ---------------------------------------------------------------------------
// Skeletons
// ---------------------------------------------------------------------------
function UserRailSkeleton() {
  const styles = useStyles();
  const { t } = useAppTranslation('moodboard');
  return (
    <HorizontalRail
      contentContainerStyle={styles.railContent}
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={t('home.loading')}
    >
      {Array.from({ length: 3 }).map((_, i) => (
        <View key={i} style={[styles.userCard, { width: USER_CARD_WIDTH }]}>
          <PremiumSkeletonTile width="100%" height={USER_CARD_HEIGHT - 56} borderRadius={Radius.lg} />
          <View style={styles.userCardMeta}>
            <PremiumSkeletonTile width="80%" height={14} borderRadius={Radius.sm} />
            <PremiumSkeletonTile width={50} height={11} borderRadius={Radius.sm} />
          </View>
        </View>
      ))}
    </HorizontalRail>
  );
}

function DiscoverMasonrySkeleton() {
  const styles = useStyles();
  const { width: SCREEN_W } = useWindowDimensions();
  const MASONRY_COL_WIDTH =
    (SCREEN_W - MASONRY_PADDING * 2 - MASONRY_GAP * (MASONRY_COLUMN_COUNT - 1)) /
    MASONRY_COLUMN_COUNT;
  return (
    <View style={styles.masonryGrid}>
      {Array.from({ length: MASONRY_COLUMN_COUNT }).map((_, colIdx) => (
        <View key={colIdx} style={[styles.masonryColumn, { width: MASONRY_COL_WIDTH }]}>
          {Array.from({ length: 2 }).map((_, i) => {
            const ratio = MASONRY_ASPECT_RATIOS[(colIdx * 2 + i) % MASONRY_ASPECT_RATIOS.length];
            const imgHeight = Math.round(MASONRY_COL_WIDTH * ratio);
            return (
              <View key={i} style={styles.publicCard}>
                <PremiumSkeletonTile width="100%" height={imgHeight} borderRadius={Radius.lg} />
                <View style={styles.publicCardMeta}>
                  <PremiumSkeletonTile width="90%" height={14} borderRadius={Radius.sm} />
                  <PremiumSkeletonTile width={60} height={11} borderRadius={Radius.sm} />
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Section header — single title, no decorative eyebrow
// ---------------------------------------------------------------------------
function SectionHeader({ title }: { title: string }) {
  const styles = useStyles();
  return (
    <View style={styles.sectionHeaderWrap}>
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------
export default function MoodboardHomeScreen() {
  const navigation = useNavigation<NavT>();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const { width: SCREEN_W } = useWindowDimensions();
  const MASONRY_COL_WIDTH =
    (SCREEN_W - MASONRY_PADDING * 2 - MASONRY_GAP * (MASONRY_COLUMN_COUNT - 1)) /
    MASONRY_COLUMN_COUNT;
  const styles = useStyles();
  const reducedMotion = useReducedMotion();

  // Feature flag — gates the moodboard beta badge on the creation entry
  // points. Additive indicator; absent when the flag is off (current
  // behaviour). When enabled, the Create and Studio buttons surface a
  // "Beta" label so users know the collage tooling is in beta.
  const moodboardBetaEnabled = useFeatureFlag('moodboard_beta');

  const [userMoodboards, setUserMoodboards] = useState<Moodboard[]>([]);
  const [publicMoodboards, setPublicMoodboards] = useState<Moodboard[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  // Trash (wave 87) — the owner's soft-deleted boards and their way back.
  // The sheet reads the trash on open; the home lists re-read silently after
  // a restore so the board reappears where it belongs (propagation).
  const [trashSheetVisible, setTrashSheetVisible] = useState(false);

  // ── Data loading ──
  // `silent` re-reads without replacing the list with skeletons — used when
  // the screen regains focus with rows already on screen (the editor may
  // have renamed the board or flipped its visibility since).
  const hasLoadedRef = React.useRef(false);
  const loadAll = useCallback(async (isRefresh: boolean, silent = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else if (!silent || !hasLoadedRef.current) {
      setLoading(true);
    }
    setError(null);
    try {
      const [userMbs, publicMbs] = await Promise.all([
        fetchMoodboards(),
        fetchPublicMoodboards(),
      ]);
      setUserMoodboards(userMbs);
      setPublicMoodboards(publicMbs);
    } catch (e) {
      setError(t('home.loadError'));
    } finally {
      hasLoadedRef.current = true;
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  // Re-fetch on focus, not just on mount: a board renamed or made public in
  // the editor must appear here when the user comes back (mutation
  // propagation — the home list and the public rail both read these rows).
  // The re-fetch is silent while rows are on screen — a skeleton flash on
  // every focus would be a regression, not propagation.
  useFocusEffect(
    useCallback(() => {
      void loadAll(false, hasLoadedRef.current);
    }, [loadAll]),
  );

  const handleRefresh = useCallback(() => {
    haptic.selection();
    void loadAll(true);
  }, [haptic, loadAll]);

  // ── Navigation handlers ──
  const handleMoodboardPress = useCallback(
    (moodboard: Moodboard) => {
      haptic.selection();
      navigation.navigate('MoodboardEditor', { moodboardId: moodboard.id });
    },
    [haptic, navigation],
  );

  const handleCreatePress = useCallback(() => {
    haptic.selection();
    navigation.navigate('MoodboardEditor', {});
  }, [haptic, navigation]);

  // Open the Poster Creator Studio with moodboard templates — the poster
  // creative tooling owns the collage/composition canvas. Moodboards created
  // here use the same layer system as posters, with moodboard-specific
  // templates (grid, editorial, collection, inspiration wall).
  const handleCreateWithPosterStudio = useCallback(() => {
    haptic.selection();
    navigation.navigate('CreatorStudio', {
      type: 'poster',
      openTemplates: true });
  }, [haptic, navigation]);

  const handleGoBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('Galleria');
    }
  }, [navigation]);

  // ── Derived data ──
  const filteredPublicMoodboards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return publicMoodboards;
    return publicMoodboards.filter((mb) => {
      return (
        mb.title.toLowerCase().includes(q) ||
        mb.curator.toLowerCase().includes(q) ||
        mb.description.toLowerCase().includes(q)
      );
    });
  }, [publicMoodboards, searchQuery]);

  // ── FlashList masonry callbacks ──
  const keyExtractor = useCallback((item: Moodboard) => item.id, []);

  const renderMasonryItem = useCallback(
    ({ item, index }: { item: Moodboard; index: number }) => {
      const ratio = MASONRY_ASPECT_RATIOS[index % MASONRY_ASPECT_RATIOS.length];
      const imgHeight = Math.round(MASONRY_COL_WIDTH * ratio);
      return (
        <View style={{ paddingHorizontal: MASONRY_GAP / 2, width: '100%' }}>
          <PublicMoodboardCard
            moodboard={item}
            cardHeight={imgHeight}
            onPress={() => handleMoodboardPress(item)}
          />
        </View>
      );
    },
    [handleMoodboardPress, MASONRY_COL_WIDTH],
  );

  const overrideItemLayout = useCallback(
    (layout: { span?: number }) => {
      layout.span = 1;
    },
    [],
  );

  const listHeader = useMemo(
    () => (
      <View style={{ marginHorizontal: -(MASONRY_PADDING - MASONRY_GAP / 2) }}>
        {/* ── Search ── */}
        <View style={styles.searchWrap}>
          <AppInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t('home.searchPlaceholder')}
            placeholderTextColor={colors.textMuted}
            appearance="filled"
            returnKeyType="search"
            autoCorrect={false}
            inputContainerStyle={styles.searchInputContainer}
            inputStyle={styles.searchInput}
            prefix={
              <AppIcon name="search" size={IconSize.sm} color="textMuted" accessible={false} />
            }
            suffix={
              searchQuery.length > 0 ? (
                <Pressable
                  hitSlop={HitSlop.around(IconSize.sm)}
                  onPress={() => setSearchQuery('')}
                  accessibilityRole="button"
                  accessibilityLabel={t('home.clearSearch')}
                  accessibilityHint={t('home.clearSearchHint')}
                >
                  <AppIcon name="closeCircle" size={IconSize.sm} color="textMuted" accessible={false} />
                </Pressable>
              ) : null
            }
          />
        </View>

        {/* ── Section 1: Your Moodboards rail ── */}
        {loading ? (
          <View style={styles.sectionWrap}>
            <SectionHeader title={t('home.yourMoodboards')} />
            <UserRailSkeleton />
          </View>
        ) : userMoodboards.length > 0 ? (
          <Reanimated.View entering={reducedMotion ? undefined : FadeIn.duration(Motion.transitions.mediaLoad.duration)} style={styles.sectionWrap}>
            <SectionHeader title={t('home.yourMoodboards')} />
            <HorizontalRail
              contentContainerStyle={styles.railContent}
              showsHorizontalScrollIndicator={false}
              accessibilityLabel={t('home.railA11y')}
            >
              {userMoodboards.map((mb) => (
                <UserMoodboardCard
                  key={mb.id}
                  moodboard={mb}
                  onPress={() => handleMoodboardPress(mb)}
                />
              ))}
            </HorizontalRail>
          </Reanimated.View>
        ) : null}

        {/* ── Section 2: Discover Moodboards — header + loading/empty states ── */}
        {loading ? (
          <View style={styles.sectionWrap}>
            <SectionHeader title={t('home.discover')} />
            <DiscoverMasonrySkeleton />
          </View>
        ) : searchQuery.trim().length > 0 && filteredPublicMoodboards.length === 0 ? (
          <View style={styles.sectionWrap}>
            <SectionHeader title={t('home.discover')} />
            <View style={styles.searchEmptyWrap}>
              <Text style={styles.searchEmptyTitle}>
                {t('home.noMatch', { query: searchQuery.trim() })}
              </Text>
              <AnimatedPressable
                style={styles.searchEmptyCta}
                onPress={() => setSearchQuery('')}
                activeOpacity={0.8}
                hitSlop={{ top: HitSlop.around(IconSize.compact), bottom: HitSlop.around(IconSize.compact), left: HitSlop.around(IconSize.compact), right: HitSlop.around(IconSize.compact) }}
                accessibilityRole="button"
                accessibilityLabel={t('home.clearSearchA11y')}
              >
                <Text style={styles.searchEmptyCtaText}>{t('home.clearSearch')}</Text>
              </AnimatedPressable>
            </View>
          </View>
        ) : filteredPublicMoodboards.length > 0 ? (
          <SectionHeader title={t('home.discover')} />
        ) : null}
      </View>
    ),
    [
      loading,
      userMoodboards,
      searchQuery,
      filteredPublicMoodboards.length,
      reducedMotion,
      styles,
      colors,
      handleMoodboardPress,
      t,
    ],
  );

  const listFooter = useMemo(
    () =>
      !loading && userMoodboards.length === 0 && publicMoodboards.length > 0 ? (
        <View style={{ marginHorizontal: -(MASONRY_PADDING - MASONRY_GAP / 2), marginTop: Space.lg }}>
          <View style={styles.inlineEmptyWrap}>
            <Text style={styles.inlineEmptyTitle}>{t('home.createFirst')}</Text>
            <AnimatedPressable
              style={styles.inlineEmptyCta}
              onPress={handleCreatePress}
              activeOpacity={0.8}
              scaleValue={0.97}
              accessibilityRole="button"
              accessibilityLabel={t('home.createFirst')}
              accessibilityHint={t('home.openEditorHint')}
            >
              <Text style={styles.inlineEmptyCtaText}>{t('home.startCreating')}</Text>
            </AnimatedPressable>
          </View>
        </View>
      ) : null,
    [loading, userMoodboards.length, publicMoodboards.length, styles, colors, handleCreatePress, t],
  );

  // ── Header actions — transparent 44pt icon targets (AGENTS.md §4) ──
  const headerActions = (
    <View style={styles.headerActions}>
      <AnimatedPressable
        style={styles.headerActionButton}
        onPress={() => {
          haptic.light();
          setTrashSheetVisible(true);
        }}
        activeOpacity={0.7}
        scaleValue={PressScale.icon}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('home.trash')}
        accessibilityHint={t('home.trashHint')}
      >
        <AppIcon name="trash" size={IconSize.md} color="textPrimary" accessible={false} />
      </AnimatedPressable>
      <AnimatedPressable
        style={styles.headerActionButton}
        onPress={handleCreateWithPosterStudio}
        activeOpacity={0.7}
        scaleValue={PressScale.icon}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('home.createWithPosterStudio')}
        accessibilityHint={t('home.createWithPosterStudioHint')}
      >
        <AppIcon name="edit" size={IconSize.md} color="textPrimary" accessible={false} />
      </AnimatedPressable>
      <AnimatedPressable
        style={styles.headerActionButton}
        onPress={handleCreatePress}
        activeOpacity={0.7}
        scaleValue={PressScale.icon}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={moodboardBetaEnabled ? t('home.createNewBeta') : t('home.createNew')}
        accessibilityHint={t('home.createNewHint')}
      >
        <AppIcon name="plus" size={IconSize.lg} color="textPrimary" accessible={false} />
      </AnimatedPressable>
    </View>
  );

  // The trash sheet is reachable from the header wherever the header actions
  // are — including the empty state, where the user's own boards may ALL be
  // trashed (the home lists exclude them, so "no boards" and "empty trash"
  // are different facts). The error state keeps its retry-first chrome.
  const trashSheet = (
    <MoodboardTrashSheet
      visible={trashSheetVisible}
      onDismiss={() => setTrashSheetVisible(false)}
      onRestored={() => void loadAll(false, true)}
    />
  );

  // ── Error state ──
  if (error && !loading && userMoodboards.length === 0 && publicMoodboards.length === 0) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={
          <FlagshipHeader title={t('home.title')} onBack={handleGoBack} />
        }
      >
        <View style={styles.stateContainer}>
          <FlagshipState
            variant="error"
            title={t('home.unavailableTitle')}
            subtitle={error}
            actionLabel={t('common:buttons.retry')}
            onAction={() => void loadAll(false)}
          />
        </View>
      </FlagshipScreen>
    );
  }

  // ── Empty state (no moodboards at all) ──
  if (
    !loading &&
    userMoodboards.length === 0 &&
    publicMoodboards.length === 0
  ) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={
          <FlagshipHeader title={t('home.title')} onBack={handleGoBack} rightAction={headerActions} />
        }
      >
        <View style={styles.stateContainer}>
          <FlagshipState
            variant="empty"
            actionIcon="image"
            title={t('home.emptyTitle')}
            subtitle={t('home.emptySubtitle')}
            actionLabel={t('home.emptyCta')}
            onAction={handleCreatePress}
          />
        </View>
        {trashSheet}
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      testID="moodboard-home-screen"
      scrollEnabled={false}
      contentStyle={styles.screenContent}
      header={
        <FlagshipHeader title={t('home.title')} onBack={handleGoBack} rightAction={headerActions} />
      }
    >
      {/* Offline banner */}
      {isOffline && (
        <OfflineBanner message={t('home.offlineBanner')} />
      )}

      <FlashList
        data={loading ? [] : filteredPublicMoodboards}
        masonry
        numColumns={MASONRY_COLUMN_COUNT}
        renderItem={renderMasonryItem}
        keyExtractor={keyExtractor}
        overrideItemLayout={overrideItemLayout}
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
        contentContainerStyle={{
          paddingHorizontal: Math.max(MASONRY_PADDING - MASONRY_GAP / 2, 0),
          paddingTop: Space.sm,
          paddingBottom: ChromeGeometry.screenBottomInset }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="transparent"
            colors={['transparent']}
            progressBackgroundColor="transparent"
          />
        }
      />
      {trashSheet}
    </FlagshipScreen>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
function useStyles() {
  const { colors } = useAppTheme();
  return React.useMemo(
    () =>
      StyleSheet.create({
        screenContent: {
          paddingHorizontal: 0 },
        stateContainer: {
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          paddingHorizontal: Space.lg },
        // ── Header actions ──
        headerActions: {
          flexDirection: 'row',
          alignItems: 'center' },
        headerActionButton: {
          width: Control.hit,
          height: Control.hit,
          alignItems: 'center',
          justifyContent: 'center' },
        // ── Search ──
        searchWrap: {
          paddingHorizontal: Space.md,
          paddingTop: Space.xs,
          paddingBottom: Space.sm },
        searchInputContainer: {
          minHeight: 40,
          borderRadius: Radius.lg },
        searchInput: {
          fontSize: TypographyV2.body.size,
          fontFamily: TypographyV2.body.fontFamily,
          paddingVertical: Space.sm },
        searchEmptyWrap: {
          alignItems: 'center',
          gap: Space.sm,
          paddingVertical: Space.xxl,
          paddingHorizontal: Space.lg },
        searchEmptyTitle: {
          fontSize: TypographyV2.bodyStrong.size,
          fontFamily: TypographyV2.bodyStrong.fontFamily,
          color: colors.textPrimary,
          textAlign: 'center',
          letterSpacing: TypographyV2.body.letterSpacing },
        searchEmptyCta: {
          marginTop: Space.xs,
          backgroundColor: colors.brand,
          paddingHorizontal: Space.lg,
          paddingVertical: Space.sm,
          borderRadius: Radius.full },
        searchEmptyCtaText: {
          fontSize: TypographyV2.bodyStrong.size,
          fontFamily: TypographyV2.bodyStrong.fontFamily,
          color: colors.textInverse,
          letterSpacing: LetterSpacing.wide },
        // ── Section wrappers ──
        sectionWrap: {
          marginBottom: Space.lg },
        sectionHeaderWrap: {
          paddingHorizontal: Space.md,
          paddingTop: Space.lg,
          paddingBottom: Space.md },
        sectionTitle: {
          fontSize: TypographyV2.sectionTitle.size,
          lineHeight: TypographyV2.sectionTitle.lineHeight,
          fontFamily: TypographyV2.sectionTitle.fontFamily,
          color: colors.textPrimary,
          letterSpacing: TypographyV2.sectionTitle.letterSpacing },
        railContent: {
          paddingHorizontal: Space.md,
          gap: Space.md },
        // ── User moodboard card ──
        userCard: {
          borderRadius: Radius.lg,
          overflow: 'hidden' },
        userCardImageWrap: {
          borderRadius: Radius.lg,
          overflow: 'hidden',
          // surfaceAlt behind the collage seams so the 2pt gaps read as
          // deliberate grid lines, not missing pixels.
          backgroundColor: colors.surfaceAlt,
          borderWidth: Stroke.hairline,
          borderColor: colors.borderSubtle },
        userCardMeta: {
          paddingHorizontal: Space.sm,
          paddingVertical: Space.sm,
          gap: Space.xxs },
        userCardMetaRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.xsSm },
        userCardTitle: {
          fontSize: TypographyV2.bodyStrong.size,
          fontFamily: TypographyV2.bodyStrong.fontFamily,
          color: colors.textPrimary,
          letterSpacing: TypographyV2.body.letterSpacing },
        userCardCount: {
          fontSize: TypographyV2.meta.size,
          fontFamily: TypographyV2.meta.fontFamily,
          color: colors.textMuted },
        userCardMetaDot: {
          fontSize: TypographyV2.meta.size,
          fontFamily: TypographyV2.meta.fontFamily,
          color: colors.textMuted },
        userCardUpdated: {
          fontSize: TypographyV2.meta.size,
          fontFamily: TypographyV2.meta.fontFamily,
          color: colors.textMuted },
        coverPlaceholder: {
          alignItems: 'center',
          justifyContent: 'center' },
        // ── Public moodboard card ──
        publicCard: {
          marginBottom: MASONRY_GAP },
        publicCardImageWrap: {
          borderRadius: Radius.lg,
          overflow: 'hidden',
          backgroundColor: colors.surfaceAlt,
          borderWidth: Stroke.hairline,
          borderColor: colors.borderSubtle },
        publicCardMeta: {
          paddingTop: Space.sm,
          gap: Space.xs },
        publicCardTitle: {
          fontSize: TypographyV2.bodyStrong.size,
          fontFamily: TypographyV2.bodyStrong.fontFamily,
          color: colors.textPrimary,
          letterSpacing: TypographyV2.body.letterSpacing,
          lineHeight: TypographyV2.body.lineHeight },
        publicCardCuratorRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.xs },
        publicCardAvatar: {
          width: Space.md,
          height: Space.md,
          borderRadius: Radius.full } as ImageStyle,
        publicCardCurator: {
          fontSize: TypographyV2.meta.size,
          fontFamily: TypographyV2.meta.fontFamily,
          color: colors.textSecondary,
          flex: 1 },
        // ── Masonry ──
        masonryGrid: {
          flexDirection: 'row',
          paddingHorizontal: MASONRY_PADDING,
          gap: MASONRY_GAP },
        masonryColumn: {
          gap: 0 },
        // ── Inline empty prompt ──
        inlineEmptyWrap: {
          paddingHorizontal: Space.md,
          paddingTop: Space.lg,
          paddingBottom: Space.xl,
          alignItems: 'center',
          gap: Space.sm },
        inlineEmptyTitle: {
          fontSize: TypographyV2.sectionTitle.size,
          fontFamily: TypographyV2.sectionTitle.fontFamily,
          color: colors.textPrimary,
          letterSpacing: TypographyV2.sectionTitle.letterSpacing,
          textAlign: 'center' },
        inlineEmptyCta: {
          marginTop: Space.xs,
          backgroundColor: colors.brand,
          paddingHorizontal: Space.xl,
          paddingVertical: Space.smPlus,
          borderRadius: Radius.full },
        inlineEmptyCtaText: {
          fontSize: TypographyV2.bodyStrong.size,
          fontFamily: TypographyV2.bodyStrong.fontFamily,
          color: colors.textInverse,
          letterSpacing: LetterSpacing.wide } }),
    [colors],
  );
}
