import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, Modal, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppButton } from '../ui/AppButton';
import { CachedImage } from '../CachedImage';
import { haptics } from '../../utils/haptics';

// ── Types ────────────────────────────────────────────────────────────────────

export interface ReviewPromptSheetProps {
  visible: boolean;
  itemTitle?: string;
  itemImage?: string | null;
  sellerName?: string;
  onClose: () => void;
  onWriteReview: (rating?: number) => void;
  /** Called when the user taps "Maybe later" — defers the prompt to a better moment. */
  onDefer?: () => void;
}

// ── Component ────────────────────────────────────────────────────────────────

export function ReviewPromptSheet({
  visible,
  itemTitle,
  itemImage,
  sellerName,
  onClose,
  onWriteReview,
  onDefer }: ReviewPromptSheetProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [selectedRating, setSelectedRating] = useState(0);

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

  const ratingLabel = selectedRating > 0
    ? ['Poor', 'Fair', 'Good', 'Very Good', 'Excellent'][selectedRating - 1]
    : null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        accessibilityLabel="Close review prompt"
        accessibilityRole="button"
      
        hitSlop={Control.glyphHitSlop}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()} accessibilityRole="button">
          <View style={styles.handle} />

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <Ionicons name="star-outline" size={20} color={colors.brand} />
            </View>
            <Text style={styles.title}>How was your order?</Text>
            <Text style={styles.subtitle}>
              Your review helps other buyers and supports {sellerName ?? 'the seller'}.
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
                  <Ionicons name="shirt-outline" size={18} color={colors.textMuted} />
                </View>
              )}
              <Text style={styles.itemTitle} numberOfLines={2}>{itemTitle ?? 'Your item'}</Text>
            </View>
          )}

          {/* Quick star rating */}
          <View style={styles.starsContainer}>
            {[1, 2, 3, 4, 5].map((star) => (
              <AnimatedPressable
                key={star}
                onPress={() => handleStarPress(star)}
                activeOpacity={0.7}
                scaleValue={0.9}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={`${star} star${star > 1 ? 's' : ''}`}
              >
                <Ionicons
                  name={selectedRating >= star ? 'star' : 'star-outline'}
                  size={36}
                  color={selectedRating >= star ? colors.brand : colors.textMuted}
                />
              </AnimatedPressable>
            ))}
          </View>

          {ratingLabel && (
            <Text style={styles.ratingLabel}>{ratingLabel}</Text>
          )}

          {/* Actions */}
          <View style={styles.actions}>
            <AppButton
              title="Write a review"
              icon={<Ionicons name="create-outline" size={16} color={colors.textInverse} />}
              variant="primary"
              size="md"
              onPress={handleWriteReview}
              accessibilityLabel="Write a detailed review"
              style={styles.writeBtn}
            />
            <Pressable
              onPress={handleSkip}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Skip review for now"
            >
              <Text style={styles.skipText}>Maybe later</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingBottom: Space.xl },
  handle: {
    width: 36,
    height: 4,
    borderRadius: Radius.sm,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginTop: Space.sm,
    marginBottom: Space.md },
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
    letterSpacing: -0.3,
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
    padding: Space.sm + 2 },
  itemImage: {
    width: 48,
    height: 48,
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
    gap: Space.sm + 2,
    marginTop: Space.lg },
  ratingLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.brand,
    textAlign: 'center',
    marginTop: Space.sm },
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
