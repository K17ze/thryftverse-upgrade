import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { FieldGeometry, Space, Radius, HitSlop, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { AppButton } from '../ui/AppButton';
import { haptics } from '../../utils/haptics';
import { BottomSheet } from '../BottomSheet';

// ── Types ────────────────────────────────────────────────────────────────────

export interface SellerResponseComposerProps {
  visible: boolean;
  reviewId: string;
  reviewerName?: string;
  rating?: number;
  onClose: () => void;
  onSubmit: (reviewId: string, text: string) => Promise<void>;
}

// ── Component ────────────────────────────────────────────────────────────────

const MAX_LENGTH = 500;

export function SellerResponseComposer({
  visible,
  reviewId,
  reviewerName,
  rating,
  onClose,
  onSubmit }: SellerResponseComposerProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [text, setText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);

  // Fresh draft per open — a draft typed for one review must never carry
  // over into another review's composer (the sheet stays mounted between
  // opens, so state would otherwise leak across reviews).
  React.useEffect(() => {
    if (visible) {
      setText('');
      setSubmitFailed(false);
    }
  }, [visible, reviewId]);

  const canSubmit = text.trim().length > 0 && !isSubmitting;

  const handleSubmit = useCallback(async () => {
    if (!canSubmit) return;
    haptics.press();
    setIsSubmitting(true);
    setSubmitFailed(false);
    try {
      await onSubmit(reviewId, text.trim());
      setText('');
      haptics.success();
      onClose();
    } catch {
      haptics.error();
      // Visible failure state — the sheet stays open with the draft intact
      // so the seller can retry; a haptic alone is not feedback.
      setSubmitFailed(true);
    } finally {
      setIsSubmitting(false);
    }
  }, [canSubmit, reviewId, text, onSubmit, onClose]);

  const handleClose = useCallback(() => {
    if (isSubmitting) return;
    haptics.tap();
    onClose();
  }, [isSubmitting, onClose]);

  return (
    <BottomSheet visible={visible} onDismiss={handleClose} snapPoint={0.65}>
        <View style={styles.content}>

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIcon}>
                <AppIcon name="inbox" size="compact" color="brand" decorative />
              </View>
              <View>
                <Text style={styles.title}>Respond to review</Text>
                <Text style={styles.subtitle}>
                  {reviewerName ? `Replying to ${reviewerName}` : 'Replying to a buyer'}
                  {rating ? ` · ${rating} star${rating > 1 ? 's' : ''}` : ''}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={handleClose}
              hitSlop={HitSlop.around(Control.icon)}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Close response composer"
              style={({ pressed }) => pressed && { opacity: 0.5 }}
            >
              <AppIcon concept="close" size="standard" color="textMuted" decorative />
            </Pressable>
          </View>

          {/* Guidance */}
          <View style={styles.guidanceBox}>
            <AppIcon concept="info" size="xs" color="textMuted" decorative />
            <Text style={styles.guidanceText}>
              Your response is public. Address the transaction factually.
            </Text>
          </View>

          {/* Input */}
          <View style={styles.inputCard}>
            <TextInput
              style={styles.input}
              placeholder="Address the buyer's feedback..."
              placeholderTextColor={colors.textMuted}
              multiline
              textAlignVertical="top"
              value={text}
              onChangeText={(value) => {
                setText(value);
                if (submitFailed) setSubmitFailed(false);
              }}
              maxLength={MAX_LENGTH}
              autoFocus
            />
            <Text style={styles.charCount}>{text.length}/{MAX_LENGTH}</Text>
          </View>

          {/* Submit failure — inline alert, draft preserved for retry. */}
          {submitFailed ? (
            <View
              style={styles.errorRow}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
            >
              <AppIcon name="warning" size="xs" color="dangerText" opticalCenter accessible={false} />
              <Text style={styles.errorText}>
                Couldn't post your response. Check your connection and try again.
              </Text>
            </View>
          ) : null}

          {/* Actions */}
          <View style={styles.actions}>
            <AppButton
              title={isSubmitting ? 'Submitting...' : 'Post response'}
              onPress={handleSubmit}
              disabled={!canSubmit}
              variant="primary"
              size="md"
              hapticFeedback="medium"
              accessibilityLabel="Post seller response"
              icon={isSubmitting ? undefined : <AppIcon concept="send" size="sm" color="textInverse" decorative />}
            />
          </View>
        </View>
    </BottomSheet>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  content: {
    paddingBottom: Space.xl },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    flex: 1,
    paddingRight: Space.sm },
  headerIcon: {
    width: Control.chrome,
    height: Control.chrome,
    borderRadius: Radius.full,
    backgroundColor: colors.brandSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.xxs },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    marginBottom: Space.xxs },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight },
  guidanceBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm,
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.md,
    padding: Space.sm },
  guidanceText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    lineHeight: TypographyV2.meta.lineHeight },
  inputCard: {
    marginHorizontal: Space.md,
    backgroundColor: colors.surface,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: Space.md },
  input: {
    // This field declares no padding of its own — its card pads it — so its height is exactly the lines it holds:
    // three of body visible, eight at most. FieldGeometry with padding 0 is the honest reading of a field whose
    // padding belongs to the surface around it. lineHeight is declared because the reservation is built on it.
    minHeight: FieldGeometry.multiline(3, TypographyV2.body, 0),
    maxHeight: FieldGeometry.cap(8, TypographyV2.body, 0),
    color: colors.textPrimary,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    textAlignVertical: 'top' },
  charCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    textAlign: 'right',
    marginTop: Space.xs },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm,
    marginHorizontal: Space.md,
    marginTop: Space.sm },
  errorText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText,
    lineHeight: TypographyV2.meta.lineHeight },
  actions: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md } });
}
