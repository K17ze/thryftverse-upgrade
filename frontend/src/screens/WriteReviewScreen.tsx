import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  Pressable } from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { useToast } from '../context/ToastContext';
import { FieldGeometry, HitSlop, Radius, Space, Stroke, ThumbSize } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppButton } from '../components/ui/AppButton';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { WriteReviewSkeleton } from '../components/skeletons/WriteReviewSkeleton';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useHaptic } from '../hooks/useHaptic';
import { useConnectivity } from '../hooks/useConnectivity';
import { RootStackParamList } from '../navigation/types';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { getOrder, CommerceOrder } from '../services/commerceApi';
import { getOrderReview, createOrderReview, OrderReview } from '../services/reviewApi';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../platform/server/queryKeys';
import { parseApiError } from '../lib/apiClient';
import { track } from '../analytics';
import { CachedImage } from '../components/CachedImage';
import { getListingCoverUri } from '../utils/media';
import { uploadMedia } from '../services/mediaUpload';
import { readerLocale } from '../utils/readerLocale';
import { useAppTranslation } from '../i18n/useAppTranslation';

type RouteT = RouteProp<RootStackParamList, 'WriteReview'>;

const RATING_LABEL_KEYS = ['rating.poor', 'rating.fair', 'rating.good', 'rating.veryGood', 'rating.excellent'];

export default function WriteReviewScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteT>();
  const { orderId, initialRating } = route.params ?? {};
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('reviews');
  const { show } = useToast();
  const { isOffline } = useConnectivity();
  const haptic = useHaptic();
  const queryClient = useQueryClient();

  const [rating, setRating] = useState(initialRating ?? 0);
  const [review, setReview] = useState('');
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [existingReview, setExistingReview] = useState<OrderReview | null>(null);
  const [order, setOrder] = useState<CommerceOrder | null>(null);
  // Unknown-outcome: when the network drops before the response, the outcome
  // is ambiguous — not success, not error. Show "Checking your review" instead
  // of fabricating success (AGENTS.md §11 — Truthful UI).
  const [isUnknownOutcome, setIsUnknownOutcome] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadData = async () => {
      try {
        const [fetchedOrder, fetchedReview] = await Promise.all([
          getOrder(orderId),
          getOrderReview(orderId),
        ]);
        if (cancelled) return;
        setOrder(fetchedOrder);
        if (fetchedReview) {
          setExistingReview(fetchedReview);
          setRating(fetchedReview.rating);
          setReview(fetchedReview.comment ?? '');
        }
      } catch {
        // The form needs the order row — without it the buyer can't know
        // whether the order is even reviewable. Surface the failure.
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void loadData();
    return () => { cancelled = true; };
  }, [orderId]);

  // Reviewable only once the order is delivered/completed — the backend
  // rejects earlier submissions with a 409 the old flow surfaced only as a
  // toast after the buyer had written the whole review.
  const isOrderReviewable = order != null && ['delivered', 'completed'].includes(order.status);

  // A buyer-authored review is terminal; a platform auto-feedback row is a
  // supersedable placeholder — the backend upgrades it in place, so the form
  // stays reachable.
  const existingIsTerminal = existingReview != null && existingReview.isAuto !== true;
  const canSubmit = rating > 0 && !isSubmitting && !isLoading && !existingIsTerminal && isOrderReviewable;

  const handlePickPhotos = useCallback(async () => {
    if (photoUris.length >= 4) {
      show(t('maxPhotosToast'), 'info');
      return;
    }
    haptic.light();
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        show(t('photoPermissionError'), 'error');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.85,
        selectionLimit: 4 - photoUris.length });
      if (result.canceled || !result.assets?.length) return;
      setIsUploadingPhotos(true);
      const uploaded: string[] = [];
      for (const asset of result.assets) {
        const uploadedMedia = await uploadMedia(asset.uri, 'review');
        uploaded.push(uploadedMedia.publicUrl);
      }
      setPhotoUris((prev) => [...prev, ...uploaded]);
      show(t('photosAttachedToast', { count: uploaded.length }), 'success');
    } catch {
      show(t('photoUploadError'), 'error');
    } finally {
      setIsUploadingPhotos(false);
    }
  }, [photoUris.length, haptic, show, t]);

  const handleRemovePhoto = useCallback((index: number) => {
    haptic.light();
    setPhotoUris((prev) => prev.filter((_, i) => i !== index));
  }, [haptic]);

  // Re-check after an ambiguous outcome or an already-exists response —
  // resolves to the published state when the review actually landed.
  const resolvePublishedReview = useCallback(async (): Promise<boolean> => {
    const published = await getOrderReview(orderId).catch(() => null);
    if (published) {
      setExistingReview(published);
      setIsUnknownOutcome(false);
      return true;
    }
    return false;
  }, [orderId]);

  const handleSubmit = useCallback(async () => {
    // Unknown-outcome path: don't resubmit — check whether it landed.
    if (isUnknownOutcome) {
      haptic.light();
      setIsSubmitting(true);
      const landed = await resolvePublishedReview();
      setIsSubmitting(false);
      if (landed) {
        show(t('toastPublishedConfirm'), 'success');
      } else {
        setIsUnknownOutcome(false);
        show(t('toastNotPublished'), 'info');
      }
      return;
    }
    if (!canSubmit) return;
    haptic.medium();
    setIsSubmitting(true);
    setIsUnknownOutcome(false);
    try {
      await createOrderReview(
        orderId,
        rating,
        review.trim() || undefined,
        photoUris.length > 0 ? photoUris : undefined,
        // Stable per-order key: a retry after a dropped response replays
        // against the same key instead of colliding with UNIQUE(order_id).
        `review_${orderId}`,
      );
      track('review_written', { seller_id: order!.sellerId, rating });
      // Propagate the new review to every surface that displays the
      // seller's ratings: their reviews list, public profile aggregate
      // (rating / reviewCount), and the seller trust summary on item
      // detail. Order detail re-derives `hasReview` via its own focus
      // refetch, so it needs no explicit invalidation.
      const reviewedSellerId = order?.sellerId;
      if (reviewedSellerId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.reviews(reviewedSellerId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.profile(reviewedSellerId) });
        void queryClient.invalidateQueries({ queryKey: ['seller', 'trust', reviewedSellerId] });
      }
      haptic.success();
      show(t('toastPublished'), 'success');
      navigation.goBack();
    } catch (err) {
      const parsed = parseApiError(err);
      // The review already exists — this is success, not an error.
      if (parsed.code === 'REVIEW_ALREADY_EXISTS') {
        const landed = await resolvePublishedReview();
        if (landed) {
          show(t('toastPublishedAlready'), 'success');
        } else {
          show(t('toastAlreadyExists'), 'info');
        }
      } else {
        const isNetworkError = isOffline || (err instanceof Error && /network|fetch|timeout/i.test(err.message));
        if (isNetworkError) {
          // Unknown outcome — the request may have reached the server. Show a
          // distinct state, not a success or a hard error (AGENTS.md §11).
          setIsUnknownOutcome(true);
          show(t('toastUnknownOutcome'), 'info');
        } else {
          show(parsed.message, 'error');
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  }, [canSubmit, isUnknownOutcome, haptic, orderId, rating, review, show, navigation, isOffline, photoUris, order?.sellerId, queryClient, resolvePublishedReview, t]);

  if (isLoading) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('title')} onBack={() => navigation.goBack()} />}>
        <WriteReviewSkeleton />
      </FlagshipScreen>
    );
  }

  if (loadError) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('title')} onBack={() => navigation.goBack()} />}>
        <View style={styles.blockedState}>
          <AppIcon name="alert-circle-outline" size={IconSize.xl} color="textMuted" opticalCenter accessible={false} />
          <Text style={styles.blockedTitle}>{t('loadErrorTitle')}</Text>
          <Text style={styles.blockedSub}>{t('loadErrorSub')}</Text>
        </View>
      </FlagshipScreen>
    );
  }

  if (!existingIsTerminal && order && !isOrderReviewable) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('title')} onBack={() => navigation.goBack()} />}>
        <View style={styles.blockedState}>
          <AppIcon concept="clock" size={IconSize.xl} color="textMuted" opticalCenter={false} accessible={false} />
          <Text style={styles.blockedTitle}>{t('notReviewableTitle')}</Text>
          <Text style={styles.blockedSub}>
            {t('notReviewableSub')}
          </Text>
        </View>
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('title')} onBack={() => navigation.goBack()} />}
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
          {/* Order context — flat, no card chrome. The listing image is the
              dominant object; title and order number are subordinate metadata. */}
          {order && (
            <View style={styles.orderRow}>
              {order.listingImageUrl && (
                <CachedImage
                  uri={getListingCoverUri([order.listingImageUrl], '')}
                  style={styles.orderThumb}
                  contentFit="cover"
                />
              )}
              <View style={styles.orderInfo}>
                <Text style={styles.orderTitle} numberOfLines={2}>{order.listingTitle}</Text>
                <Text style={styles.orderMeta}>Order #{orderId.slice(-8).toUpperCase()}</Text>
              </View>
            </View>
          )}

          {existingIsTerminal ? (
            <View style={styles.existingState}>
              <AppIcon name="checkmark-circle" focused size={IconSize.xl} color="successText" opticalCenter accessible={false} />
              <Text style={styles.existingTitle}>{t('existingTitle')}</Text>
              <Text style={styles.existingSub}>
                {t('existingStars', { count: existingReview.rating })} ·{' '}
                {new Date(existingReview.createdAt).toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', year: 'numeric' })}
              </Text>
              {existingReview.comment ? (
                <Text style={styles.existingComment}>{existingReview.comment}</Text>
              ) : null}
              {existingReview.photoUrls && existingReview.photoUrls.length > 0 && (
                <View style={styles.existingPhotos}>
                  {existingReview.photoUrls.map((uri, i) => (
                    <CachedImage
                      key={uri + i}
                      uri={uri}
                      style={styles.existingPhoto}
                      containerStyle={{ width: 64, height: 64, borderRadius: Radius.md }}
                      contentFit="cover"
                    />
                  ))}
                </View>
              )}
            </View>
          ) : (
            <>
              {existingReview?.isAuto ? (
                // Platform auto-feedback exists — the buyer's submission
                // supersedes it in place (same review row, is_auto=false).
                <Text style={styles.photoPrivacy}>
                  {t('autoFeedbackNote')}
                </Text>
              ) : null}
              {/* Rating — the dominant interaction. Left-aligned, not centered.
                  The star row is the primary control; the label confirms the
                  selection without competing for visual weight. */}
              <View style={styles.ratingSection}>
                <Text style={styles.ratingPrompt}>{t('prompt')}</Text>
                <View style={styles.starsRow}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <AnimatedPressable
                      key={star}
                      onPress={() => { haptic.light(); setRating(star); }}
                      activeOpacity={0.7}
                      scaleValue={0.97}
                      accessibilityRole="button"
                      accessibilityLabel={t('a11y.starOption', { star }) + (rating === star ? t('a11y.starSelectedSuffix') : '')}
                      accessibilityState={{ selected: rating === star }}
                    >
                      <AppIcon
                        name="star"
                        focused={rating >= star}
                        size={IconSize.hero}
                        color={rating >= star ? 'ratingStar' : 'textMuted'}
                        opticalCenter
                        accessible={false}
                      />
                    </AnimatedPressable>
                  ))}
                </View>
                {rating > 0 && (
                  <Text style={styles.ratingLabel}>{t(RATING_LABEL_KEYS[rating - 1])}</Text>
                )}
              </View>

              {/* Text — no eyebrow label. The placeholder is the prompt.
                  Flat input with a hairline border, no card chrome. */}
              <View style={styles.textSection}>
                <TextInput
                  style={styles.textInput}
                  placeholder={t('placeholder')}
                  placeholderTextColor={colors.textMuted}
                  multiline
                  textAlignVertical="top"
                  value={review}
                  onChangeText={setReview}
                  maxLength={2000}
                  accessibilityLabel={t('textA11y')}
                  accessibilityHint={t('textHint')}
                />
                <Text style={styles.charCount}>{review.length}/2000</Text>
              </View>

              {/* Photos — optional, with privacy guidance. No eyebrow label.
                  The add control is a hairline-bordered tile, not an elevated card. */}
              <View style={styles.photoSection}>
                {photoUris.length > 0 && (
                  <View style={styles.photoGrid}>
                    {photoUris.map((uri, index) => (
                      <View key={uri + index} style={styles.photoTileWrap}>
                        <CachedImage
                          uri={uri}
                          style={styles.photoTile}
                          containerStyle={{ width: 72, height: 72, borderRadius: Radius.md }}
                          contentFit="cover"
                        />
                        <Pressable
                          style={styles.photoRemoveBtn}
                          onPress={() => handleRemovePhoto(index)}
                          hitSlop={{ top: HitSlop.around(IconSize.md), bottom: HitSlop.around(IconSize.md), left: 12, right: 12 }}
                          accessibilityRole="button"
                          accessibilityLabel={t('photoRemoveA11y', { index: index + 1 })}
                        >
                          <AppIcon name="close" size={IconSize.md} color="dangerText" opticalCenter accessible={false} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}

                {photoUris.length < 4 && (
                  <AnimatedPressable
                    style={styles.photoAddBtn}
                    onPress={handlePickPhotos}
                    activeOpacity={0.8}
                    scaleValue={0.97}
                    hapticFeedback="light"
                    accessibilityRole="button"
                    accessibilityLabel={t('photoAddA11y')}
                  >
                    {isUploadingPhotos ? (
                      <ActivityIndicator size="small" color={colors.brand} />
                    ) : (
                      <>
                        <AppIcon name="camera" size={IconSize.md} color="brand" opticalCenter accessible={false} />
                        <Text style={styles.photoAddText}>
                          {photoUris.length > 0 ? t('addMore') : t('addPhotos')}
                        </Text>
                      </>
                    )}
                    <Text style={styles.photoAddHint}>{photoUris.length}/4</Text>
                  </AnimatedPressable>
                )}

                <Text style={styles.photoPrivacy}>
                  {t('photoPrivacy')}
                </Text>
              </View>
            </>
          )}

        {!existingIsTerminal && (
          <View style={styles.footer}>
            <AppButton
              title={
                isUnknownOutcome ? t('ctaCheckStatus')
                : isSubmitting ? t('ctaPublishing')
                : t('ctaPublish')
              }
              onPress={handleSubmit}
              disabled={!isUnknownOutcome && !canSubmit}
              variant="primary"
              size="lg"
              hapticFeedback="medium"
              accessibilityLabel={t('a11y.publish')}
            />
          </View>
        )}
      </KeyboardAwareScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  content: { flex: 1 },
  scrollContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    paddingBottom: Space.xl,
    gap: Space.lg },
  // Order context — flat row, no card
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingBottom: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  orderThumb: {
    width: ThumbSize.row,
    height: ThumbSize.row,
    borderRadius: Radius.md },
  orderInfo: {
    flex: 1,
    gap: Space.xxs },
  orderTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  orderMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  // Rating — left-aligned, dominant
  ratingSection: {
    gap: Space.sm },
  ratingPrompt: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    color: colors.textPrimary },
  starsRow: {
    flexDirection: 'row',
    gap: Space.sm },
  ratingLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.brand },
  // Text — flat input, hairline border
  textSection: {
    gap: Space.xs },
  textInput: {
    // A review begins as four lines of body inside its own Space.md padding and may run to ten. The 120 here was
    // the number the field primitive used to invent for every multiline field in the app.
    minHeight: FieldGeometry.multiline(4, TypographyV2.body, Space.md),
    maxHeight: FieldGeometry.cap(10, TypographyV2.body, Space.md),
    color: colors.textPrimary,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    textAlignVertical: 'top',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: Radius.md,
    padding: Space.md },
  charCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    textAlign: 'right' },
  // Photos — hairline add tile, privacy guidance
  photoSection: {
    gap: Space.sm },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm },
  photoTileWrap: {
    position: 'relative' },
  photoTile: {
    width: ThumbSize.md,
    height: ThumbSize.md,
    borderRadius: Radius.md },
  photoRemoveBtn: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: colors.background,
    borderRadius: Radius.lg },
  photoAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: Radius.md,
    paddingVertical: Space.md },
  photoAddText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.brand,
    flex: 1 },
  photoAddHint: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  photoPrivacy: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    lineHeight: TypographyV2.meta.lineHeight },
  // Existing review state — flat, no card
  existingState: {
    gap: Space.sm,
    paddingVertical: Space.md },
  existingTitle: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    color: colors.textPrimary },
  existingSub: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary },
  existingComment: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.body.lineHeight + 4,
    marginTop: Space.xs },
  existingPhotos: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm,
    marginTop: Space.sm },
  existingPhoto: {
    width: ThumbSize.sm,
    height: ThumbSize.sm,
    borderRadius: Radius.md },
  // Blocked canvases — load error / not-yet-reviewable. Flat, icon-led.
  blockedState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.xl },
  blockedTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary },
  blockedSub: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary,
    textAlign: 'center' },
  footer: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border } });
}