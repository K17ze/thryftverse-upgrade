import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space, ThumbSize } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppButton } from '../ui/AppButton';
import { CachedImage } from '../CachedImage';
import { haptics } from '../../utils/haptics';
import { BottomSheet } from '../BottomSheet';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Control, HitSlop } from '../../theme/designTokens';
import { formatShortDate } from '../../utils/dateFormat';

// ── Types ────────────────────────────────────────────────────────────────────

const RATING_LABEL_KEYS = [
  'reviews:rating.poor',
  'reviews:rating.fair',
  'reviews:rating.good',
  'reviews:rating.veryGood',
  'reviews:rating.excellent',
] as const;

export interface ReviewPromptSheetProps {
  visible: boolean;
  itemTitle?: string;
  itemImage?: string | null;
  sellerName?: string;
  onClose: () => void;
  onWriteReview: (rating?: number) => void;
  /** Called when the user taps "Maybe later" — defers the prompt to a better moment. */
  onDefer?: () => void;
  /**
   * The auto-feedback horizon (epoch ms) the order read stated — null when
   * the order cannot earn the disclosure (no horizon, a review exists, or
   * the date is no longer ahead). Resolved by the caller through
   * resolveAutoFeedbackNoticeMs; the sheet renders it verbatim and never
   * computes a horizon itself.
   */
  autoFeedbackNoticeMs?: number | null;
}

// ── Component ────────────────────────────────────────────────────────────────

export function ReviewPromptSheet({
  visible,
  itemTitle,
  itemImage,
  sellerName,
  onClose,
  onWriteReview,
  onDefer,
  autoFeedbackNoticeMs }: ReviewPromptSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [selectedRating, setSelectedRating] = useState(0);

  // The pre-disclosure of the platform's auto-positive feedback: a buyer who
  // defers past the horizon is told, before deferring, what silence records.
  // Fail-closed — the line exists only when the read stated a horizon that is
  // still ahead (the caller's resolver), so an unknown horizon renders nothing
  // rather than a guessed date.
  const autoFeedbackNotice = autoFeedbackNoticeMs != null
    ? t('reviewPrompt.autoFeedbackNotice', { date: formatShortDate(autoFeedbackNoticeMs) })
    : null;

  const handleStarPress = useCallback((star: number) => {
    haptics.tap();
    setSelectedRating(star);
  }, []);

  const handleWriteReview = useCallback(() => {
    haptics.press();
    onWriteReview(selectedRating > 0 ? selectedRating : undefined);
  }, [selectedRating, onWriteReview]);

  const handleSkip = useCallback(() => {
    haptics.tap();
    if (onDefer) {
      onDefer();
    } else {
      onClose();
    }
  }, [onClose, onDefer]);

  const ratingLabel = selectedRating > 0 ? t(RATING_LABEL_KEYS[selectedRating - 1]) : null;

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.7}>
        <View style={styles.content}>

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <AppIcon concept="star" size="md" color="brand" decorative />
            </View>
            <Text style={styles.title}>{t('reviewPrompt.title')}</Text>
            <Text style={styles.subtitle}>
              {t('reviewPrompt.subtitle', { seller: sellerName ?? t('reviewPrompt.sellerFallback') })}
            </Text>
          </View>

          {/* Item context */}
          {(itemTitle || itemImage) && (
            <View style={styles.itemRow}>
              {itemImage ? (
                <CachedImage
                  uri={itemImage}
                  style={styles.itemImage}
                  containerStyle={{ width: 48, height: 48, borderRadius: Radius.md }}
                  contentFit="cover"
                />
              ) : (
                <View style={[styles.itemImage, styles.itemImageFallback]}>
                  <AppIcon name="shirt-outline" size="compact" color="textMuted" decorative />
                </View>
              )}
              <Text style={styles.itemTitle} numberOfLines={2}>{itemTitle ?? t('reviewPrompt.itemFallback')}</Text>
            </View>
          )}

          {/* Quick star rating */}
          <View style={styles.starsContainer}>
            {[1, 2, 3, 4, 5].map((star) => (
              <AnimatedPressable
                key={star}
                onPress={() => handleStarPress(star)}
                activeOpacity={0.7}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('reviews:a11y.starOption', { star })}
              >
                <AppIcon
                  concept="star"
                  variant={selectedRating >= star ? 'filled' : 'outline'}
                  size="hero"
                  color={selectedRating >= star ? 'brand' : 'textMuted'}
                  decorative
                />
              </AnimatedPressable>
            ))}
          </View>

          {ratingLabel && (
            <Text style={styles.ratingLabel}>{ratingLabel}</Text>
          )}

          {/* The auto-feedback horizon — stated above the defer decision it
              qualifies. One quiet line: the object (the review) is the label,
              and the date comes from the order read, never from this device. */}
          {autoFeedbackNotice ? (
            <Text style={styles.autoFeedbackNotice}>{autoFeedbackNotice}</Text>
          ) : null}

          {/* Actions */}
          <View style={styles.actions}>
            <AppButton
              title={t('reviewPrompt.writeReview')}
              icon={<AppIcon concept="edit" size="sm" color="textInverse" decorative />}
              variant="primary"
              size="md"
              onPress={handleWriteReview}
              accessibilityLabel={t('reviewPrompt.writeReviewA11y')}
              style={styles.writeBtn}
            />
            <Pressable
              onPress={handleSkip}
              hitSlop={HitSlop.around(Control.iconCompact)}
              accessibilityRole="button"
              accessibilityLabel={t('reviewPrompt.skipA11y')}
            >
              <Text style={styles.skipText}>{t('reviewPrompt.maybeLater')}</Text>
            </Pressable>
          </View>
        </View>
    </BottomSheet>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  content: {
    paddingBottom: Space.xl,
  },
  header: {
    alignItems: 'center',
    paddingHorizontal: Space.md,
    gap: Space.xs },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    backgroundColor: colors.brandSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Space.xs },
  title: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    color: colors.textPrimary,
    textAlign: 'center' },
  subtitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: TypographyV2.body.lineHeight,
    paddingHorizontal: Space.md },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginHorizontal: Space.md,
    marginTop: Space.md,
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.lg,
    padding: Space.smPlus },
  itemImage: {
    width: ThumbSize.row,
    height: ThumbSize.row,
    borderRadius: Radius.md,
    flexShrink: 0 },
  itemImageFallback: {
    backgroundColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center' },
  itemTitle: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.body.lineHeight },
  starsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Space.smPlus,
    marginTop: Space.lg },
  ratingLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.brand,
    textAlign: 'center',
    marginTop: Space.sm },
  // The horizon disclosure — quieter than the prompt's own copy: it is a
  // condition of the decision, not a call to action.
  autoFeedbackNotice: {
    fontSize: TypographyV2.caption.size,
    fontFamily: TypographyV2.caption.fontFamily,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: TypographyV2.caption.lineHeight,
    marginTop: Space.md,
    marginHorizontal: Space.lg },
  actions: {
    alignItems: 'center',
    gap: Space.md,
    marginTop: Space.lg,
    paddingHorizontal: Space.md },
  writeBtn: {
    width: '100%' },
  skipText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    paddingVertical: Space.xs } });
