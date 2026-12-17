/**
 * LiveSellerQueueSheet — the host's mid-stream lot queue: what is on the
 * dock now, what is up next, and the two queue actions over the locked lot
 * engine — feature a queued lot (re-point the session's current lot through
 * the existing PUT) and add one of the host's active listings to the
 * running show (schedule a new lot into the queue).
 *
 * Two modes in one sheet: the queue itself, and the add-a-listing picker.
 * The picker reuses the setup phase's selection grammar — tap a listing,
 * its terms block (buy-now / reserve, the same liveLotConfig validation)
 * expands beneath it, and the footer action schedules the lot. The window
 * needs no picker control: the show's configured window rides at open time,
 * exactly as it does for a lot scheduled at go-live.
 *
 * Backend stance (documented at routes/liveLotEngine.ts's schedule route):
 * the queue is schedule-only + pin. This sheet never offers editing a lot
 * that already exists — a mid-stream add creates a NEW scheduled lot, and
 * featuring re-points the projection. The engine's open-lot state machine
 * is locked; nothing here mutates it.
 *
 * Terminal lots (sold / passed / cancelled) are history, not queue — the
 * list shows the lots that can still be featured or opened. The lot on the
 * dock is marked "On air"; when the current lot is itself terminal the
 * marker is simply absent (the panel above already states it).
 */
import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Pressable, useWindowDimensions } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { SkeletonBlock, SkeletonTextLine } from '../flagship';
import {
  KeyboardAwareScrollView,
  KeyboardStickyView } from '../../platform/keyboard/KeyboardProvider';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ListingApiItem } from '../../services/listingsApi';
import type { LiveLotAggregate } from '../../services/liveShoppingApi';
// The money parser the terms validator itself runs — one parse for one
// input, never a second grammar beside it.
import { parseMoneyInput } from '../auction/create/auctionDraft';
import {
  EMPTY_LOT_MONEY_CONFIG,
  validateLiveLotTerms,
  type LiveLotMoneyConfig,
  type LiveLotScheduleParams } from '../../hooks/livestream/liveLotConfig';
import { LiveSheetScaffold } from './LiveSheetScaffold';
import { LiveSellerLotTerms } from './LiveSellerLotTerms';
import { lotStatusLabel } from './liveSellerUtils';
import { useSellerStyles } from './liveSellerStyles';

/** Terminal lot statuses — history, not queue. */
const TERMINAL_STATUSES: ReadonlySet<string> = new Set(['sold', 'passed', 'cancelled']);

interface LiveSellerQueueSheetProps {
  /** Which mode the sheet opens in — the panel's queue target opens the
   *  queue, its add target opens the picker. The sheet owns mode switches
   *  after that. */
  initialMode: 'queue' | 'add';
  lots: LiveLotAggregate[];
  currentLotIndex: number;
  /** The pin PUT in flight — the Feature controls show it. */
  featurePending: boolean;
  /** The schedule POST in flight — the add action shows it. */
  addLotPending: boolean;
  /** The host's active listings for the picker (the screen's shared load —
   *  null while the first load is in flight). */
  listings: ListingApiItem[] | null;
  listingsLoading: boolean;
  listingsError: string | null;
  onRetryListings: () => void;
  /** Feature (pin) — returns true when the pointer moved. */
  onFeatureLot: (lot: LiveLotAggregate) => Promise<boolean>;
  /** Mid-stream add — returns true when the lot was scheduled. */
  onAddLot: (listing: ListingApiItem, terms?: LiveLotScheduleParams) => Promise<boolean>;
  onClose: () => void;
}

export function LiveSellerQueueSheet({
  initialMode,
  lots,
  currentLotIndex,
  featurePending,
  addLotPending,
  listings,
  listingsLoading,
  listingsError,
  onRetryListings,
  onFeatureLot,
  onAddLot,
  onClose }: LiveSellerQueueSheetProps) {
  const { colors } = useAppTheme();
  const styles = useSellerStyles();
  const sheetStyles = useMemo(() => createSheetStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const { t } = useAppTranslation('liveSeller');
  const { height: screenHeight } = useWindowDimensions();
  // The list caps so the sheet stays a sheet — the same bounded-list
  // grammar the bid ledger uses; the add mode's sticky action sits below.
  const listMaxHeight = Math.round(screenHeight * 0.55);

  const [mode, setMode] = useState<'queue' | 'add'>(initialMode);
  // The picker's selection + per-listing terms — the setup phase's grammar,
  // scoped to this sheet's lifetime.
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [lotTerms, setLotTerms] = useState<Record<string, LiveLotMoneyConfig>>({});

  // The queue — lots that can still be featured or opened, in the session's
  // queue order. Terminal lots are history and stay out.
  const queueLots = useMemo(
    () => lots.filter((lot) => !TERMINAL_STATUSES.has(lot.status)),
    [lots],
  );
  const currentLotId = lots[currentLotIndex]?.id ?? null;

  // Listings the host can still add — anything not already scheduled in this
  // session (any status: a cancelled lot's listing is still "in this show";
  // re-adding it would give the session two lots for one listing).
  const addableListings = useMemo(() => {
    const scheduled = new Set(lots.map((lot) => lot.listingId));
    return (listings ?? []).filter((listing) => !scheduled.has(listing.id));
  }, [listings, lots]);

  const selectedListing = useMemo(
    () => addableListings.find((l) => l.id === selectedListingId) ?? null,
    [addableListings, selectedListingId],
  );
  const selectedTerms = lotTerms[selectedListing?.id ?? ''] ?? EMPTY_LOT_MONEY_CONFIG;
  const selectedCheck = useMemo(
    () => (selectedListing
      ? validateLiveLotTerms(selectedTerms, selectedListing.priceGbp ?? 0)
      : { errors: {}, valid: true }),
    [selectedListing, selectedTerms],
  );

  const updateLotTerms = useCallback((listingId: string, patch: Partial<LiveLotMoneyConfig>) => {
    setLotTerms((prev) => ({
      ...prev,
      [listingId]: { ...(prev[listingId] ?? EMPTY_LOT_MONEY_CONFIG), ...patch },
    }));
  }, []);

  const handleFeature = useCallback(async (lot: LiveLotAggregate) => {
    const moved = await onFeatureLot(lot);
    // The pointer moved — the panel behind the sheet already states the new
    // current lot; the host's attention belongs to the stage.
    if (moved) onClose();
  }, [onFeatureLot, onClose]);

  const handleAdd = useCallback(async () => {
    if (!selectedListing) return;
    // The builder-side guard: never schedule money the validator did not
    // pass (the button is disabled on invalid terms — this keeps the
    // invariant in code, the same rule the setup phase runs). The amounts
    // parse through the same `parseMoneyInput` the validator ran.
    if (!selectedCheck.valid) return;
    const params: LiveLotScheduleParams = {};
    const buyNow = selectedTerms.buyNowEnabled ? parseMoneyInput(selectedTerms.buyNowInput) : null;
    if (buyNow != null && buyNow > 0) {
      params.buyNowPriceMinor = Math.round(buyNow * 100);
    }
    const reserve = parseMoneyInput(selectedTerms.reserveInput);
    if (reserve != null && reserve > 0) {
      params.reservePriceMinor = Math.round(reserve * 100);
    }
    const added = await onAddLot(selectedListing, params);
    if (added) {
      // Back to the queue with the new lot in it — the queue is the receipt.
      setSelectedListingId(null);
      setMode('queue');
    }
  }, [selectedListing, selectedCheck.valid, selectedTerms, onAddLot]);

  const showAddLoading = listingsLoading && listings == null;
  const showAddError = !listingsLoading && listingsError != null;
  const showNoListings = !listingsLoading && !listingsError && listings != null && listings.length === 0;
  const showAllScheduled = !showAddLoading && !showAddError && !showNoListings && addableListings.length === 0;

  const renderQueueRow = useCallback((lot: LiveLotAggregate) => {
    const isCurrent = lot.id === currentLotId;
    const priceMinor = lot.highBidMinor > 0 ? lot.highBidMinor : lot.startPriceMinor;
    const title = lot.snapshot?.title ?? t('lot.fallbackTitle', { number: lot.lotNumber });
    return (
      <View
        key={lot.id}
        testID={`live-queue-row-${lot.id}`}
        style={[styles.lotSelectRow, { borderBottomColor: colors.border }]}
      >
        {lot.snapshot?.imageUrl ? (
          <CachedImage
            uri={lot.snapshot.imageUrl}
            style={styles.lotSelectThumb}
            contentFit="cover"
            accessible={false}
          />
        ) : (
          <View style={[styles.lotSelectThumb, styles.lotSelectThumbFallback, { backgroundColor: colors.surfaceAlt }]}>
            <AppIcon name="image" size={IconSize.sm} color="textMuted" accessible={false} />
          </View>
        )}
        <View style={styles.lotSelectInfo}>
          <Text style={[styles.lotSelectTitle, { color: colors.textPrimary }]} numberOfLines={1}>
            {title}
          </Text>
          <Text style={[styles.lotSelectPrice, { color: colors.textSecondary }]}>
            {formatFromFiat(priceMinor / 100, 'GBP')}
            {' · '}
            {lotStatusLabel(lot.status, t)}
          </Text>
        </View>
        {isCurrent ? (
          <Text style={[sheetStyles.onAirText, { color: colors.brand }]} numberOfLines={1}>
            {t('queue.onAir')}
          </Text>
        ) : (
          <AnimatedPressable
            testID={`live-queue-feature-${lot.id}`}
            onPress={() => void handleFeature(lot)}
            disabled={featurePending}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('queue.featureA11y', { title })}
            accessibilityState={{ busy: featurePending }}
            style={sheetStyles.featureBtn}
          >
            {featurePending ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <Text style={[sheetStyles.featureText, { color: colors.brand }]}>{t('queue.feature')}</Text>
            )}
          </AnimatedPressable>
        )}
      </View>
    );
  }, [colors, styles, sheetStyles, t, formatFromFiat, currentLotId, featurePending, handleFeature]);

  const renderAddRow = useCallback((listing: ListingApiItem) => {
    const selected = listing.id === selectedListingId;
    const imageUrl = listing.imageUrl ?? listing.images?.[0] ?? null;
    return (
      <View key={listing.id}>
        <AnimatedPressable
          testID={`live-add-listing-${listing.id}`}
          onPress={() => {
            // One selection at a time — tapping the selected row collapses
            // it back to the list.
            setSelectedListingId((prev) => (prev === listing.id ? null : listing.id));
          }}
          style={[styles.lotSelectRow, { borderBottomColor: colors.border }]}
          hapticFeedback="selection"
          scaleValue={0.985}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: selected }}
          accessibilityLabel={t('setup.listingA11y', {
            title: listing.title,
            price: `${formatFromFiat(listing.priceGbp ?? 0, 'GBP')}`,
          })}
        >
          {imageUrl ? (
            <CachedImage uri={imageUrl} style={styles.lotSelectThumb} contentFit="cover" accessible={false} />
          ) : (
            <View style={[styles.lotSelectThumb, styles.lotSelectThumbFallback, { backgroundColor: colors.surfaceAlt }]}>
              <AppIcon name="image" size={IconSize.sm} color="textMuted" accessible={false} />
            </View>
          )}
          <View style={styles.lotSelectInfo}>
            <Text style={[styles.lotSelectTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {listing.title}
            </Text>
            <Text style={[styles.lotSelectPrice, { color: colors.textSecondary }]}>
              {formatFromFiat(listing.priceGbp ?? 0, 'GBP')}
            </Text>
          </View>
          {selected ? (
            <View style={[styles.lotOrderMark, { borderColor: colors.brand }]}>
              <AppIcon concept="check" size={IconSize.xs} color="brand" accessible={false} />
            </View>
          ) : (
            <View style={[styles.lotOrderMark, { borderColor: colors.border }]} />
          )}
        </AnimatedPressable>
        {selected ? (
          <LiveSellerLotTerms
            terms={selectedTerms}
            check={selectedCheck}
            onChange={(patch) => updateLotTerms(listing.id, patch)}
          />
        ) : null}
      </View>
    );
  }, [colors, styles, t, formatFromFiat, selectedListingId, selectedTerms, selectedCheck, updateLotTerms]);

  return (
    <LiveSheetScaffold onClose={onClose} overlayAccessibilityLabel={t('queue.closeA11y')}>
      {mode === 'queue' ? (
        <KeyboardAwareScrollView
          style={{ maxHeight: listMaxHeight }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {queueLots.length > 0 ? (
            queueLots.map(renderQueueRow)
          ) : (
            <Text style={[sheetStyles.stateText, { color: colors.textMuted }]}>
              {t('queue.empty')}
            </Text>
          )}
          <AnimatedPressable
            testID="live-queue-add-entry"
            onPress={() => setMode('add')}
            style={[styles.lotSelectRow, { borderBottomColor: colors.border }]}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('queue.addEntryA11y')}
          >
            <AppIcon name="plus" size={IconSize.sm} color="brand" accessible={false} />
            <Text style={[styles.lotSelectTitle, { color: colors.brand }]}>
              {t('queue.addLot')}
            </Text>
          </AnimatedPressable>
        </KeyboardAwareScrollView>
      ) : (
        <>
          <View style={sheetStyles.addHeader}>
            <AnimatedPressable
              testID="live-queue-add-back"
              onPress={() => setMode('queue')}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('queue.backToQueueA11y')}
              style={sheetStyles.backBtn}
            >
              <AppIcon name="back" size={IconSize.sm} color="textSecondary" accessible={false} />
            </AnimatedPressable>
            <Text style={[sheetStyles.addTitle, { color: colors.textPrimary }]}>
              {t('queue.addLot')}
            </Text>
          </View>

          <KeyboardAwareScrollView
            style={{ maxHeight: listMaxHeight }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {showAddLoading ? (
              <View>
                {Array.from({ length: 3 }).map((_, i) => (
                  <View
                    key={`add-skel-${i}`}
                    testID="live-add-skeleton"
                    style={[styles.lotSelectRow, { borderBottomColor: colors.border }]}
                  >
                    <SkeletonBlock width={48} height={48} radius={Radius.md} />
                    <View style={styles.lotSelectInfo}>
                      <SkeletonTextLine width="65%" height={14} />
                      <SkeletonTextLine width="30%" height={12} />
                    </View>
                  </View>
                ))}
              </View>
            ) : null}

            {showAddError ? (
              <View style={[sheetStyles.errorBlock, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={[sheetStyles.stateText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('setup.listingsErrorTitle')}
                </Text>
                {/* Plain Pressable, not AnimatedPressable — the retry is a
                    quiet text control (the bid ledger's retry grammar); the
                    pressed tint is all it needs. */}
                <Pressable
                  testID="live-queue-sheet-retry"
                  onPress={onRetryListings}
                  accessibilityRole="button"
                  accessibilityLabel={t('setup.retry')}
                  style={({ pressed }) => (pressed ? { opacity: 0.5 } : undefined)}
                >
                  <Text style={[sheetStyles.retryText, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {t('setup.retry')}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {showNoListings ? (
              <Text style={[sheetStyles.stateText, { color: colors.textMuted }]}>
                {t('queue.noListingsToAdd')}
              </Text>
            ) : null}

            {showAllScheduled ? (
              <Text style={[sheetStyles.stateText, { color: colors.textMuted }]}>
                {t('queue.allListingsScheduled')}
              </Text>
            ) : null}

            {addableListings.length > 0 ? addableListings.map(renderAddRow) : null}
          </KeyboardAwareScrollView>

          {selectedListing ? (
            <KeyboardStickyView>
              <AnimatedPressable
                testID="live-add-confirm"
                onPress={() => void handleAdd()}
                disabled={addLotPending || !selectedCheck.valid}
                style={[
                  styles.goLiveBtn,
                  { backgroundColor: colors.brand },
                  (addLotPending || !selectedCheck.valid) && { opacity: 0.45 },
                ]}
                hapticFeedback="medium"
                accessibilityRole="button"
                accessibilityLabel={t('queue.addLotAction')}
                accessibilityState={{ disabled: addLotPending || !selectedCheck.valid, busy: addLotPending }}
              >
                {addLotPending ? (
                  <ActivityIndicator size="small" color={colors.textInverse} />
                ) : (
                  <Text style={[styles.goLiveBtnText, { color: colors.textInverse }]}>{t('queue.addLotAction')}</Text>
                )}
              </AnimatedPressable>
            </KeyboardStickyView>
          ) : null}
        </>
      )}
    </LiveSheetScaffold>
  );
}

const createSheetStyles = (colors: ThemeColors) => StyleSheet.create({
  // The sheet's own chrome pieces — the row grammar is the seller styles'
  // (lotSelectRow / lotSelectInfo), owned by liveSellerStyles so the queue
  // rows and the setup's selection rows stay one grammar.
  onAirText: {
    fontSize: TypographyV2.label.size,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing },
  featureBtn: {
    minHeight: Control.hit,
    minWidth: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xs },
  featureText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  stateText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    paddingVertical: Space.lg },
  addHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  backBtn: {
    minHeight: Control.hit,
    minWidth: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
    marginStart: -Space.xs },
  addTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  errorBlock: {
    borderRadius: Radius.md,
    padding: Space.md,
    gap: Space.xs,
    alignItems: 'center' },
  retryText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
});