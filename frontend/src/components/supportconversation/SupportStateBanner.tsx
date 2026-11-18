import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space, Radius, Stroke, Control, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppButton } from '../ui/AppButton';
import { AppIcon } from '../common/AppIcon';
import type { ConversationOwnershipState } from '../../contracts/support';
import { stateBannerTextFor } from './supportConversationViewModels';

export interface SupportStateBannerProps {
  ownershipState: ConversationOwnershipState;
  showFeedback: boolean;
  /**
   * True once the customer has answered the resolved-confirmation prompt in
   * this session (POST /support/conversations/:id/resolution succeeded).
   * The backend keeps the conversation in 'resolved' either way — a 'no'
   * appends a system note rather than reopening — so the question must not
   * be asked twice in a loop.
   */
  resolutionAnswered: boolean;
  isConfirming: boolean;
  onFeedback: (rating: 'helpful' | 'unhelpful') => void;
  onConfirmResolution: (resolved: boolean) => void;
}

export function SupportStateBanner({
  ownershipState,
  showFeedback,
  resolutionAnswered,
  isConfirming,
  onFeedback,
  onConfirmResolution }: SupportStateBannerProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('support');
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (ownershipState === 'ai_active' || ownershipState === 'human_active') {
    return null;
  }

  // Feedback prompt — armed locally by the resolution-confirm flow. The
  // route transitions ownership to 'resolved' (resolveConversation), not
  // 'closed', so this check must run before the resolved branch below.
  if (showFeedback) {
    return (
      <View style={styles.stateBanner}>
        <Text style={styles.stateBannerText}>{t('conversation.feedbackQuestion')}</Text>
        <View style={styles.stateBannerActions}>
          <AnimatedPressable
            onPress={() => onFeedback('helpful')}
            style={[styles.feedbackBtn, { borderColor: colors.border }]}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('conversation.feedbackYesA11y')}
          >
            <AppIcon name="thumbs-up-outline" size="sm" color="textSecondary" decorative />
            <Text style={styles.feedbackBtnText}>{t('conversation.feedbackYes')}</Text>
          </AnimatedPressable>
          <AnimatedPressable
            onPress={() => onFeedback('unhelpful')}
            style={[styles.feedbackBtn, { borderColor: colors.border }]}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('conversation.feedbackNoA11y')}
          >
            <AppIcon name="thumbs-down-outline" size="sm" color="textSecondary" decorative />
            <Text style={styles.feedbackBtnText}>{t('conversation.feedbackNo')}</Text>
          </AnimatedPressable>
        </View>
      </View>
    );
  }

  if (ownershipState === 'resolved' && !resolutionAnswered) {
    return (
      <View style={styles.stateBanner}>
        <Text style={styles.stateBannerText}>{t('conversation.resolvedQuestion')}</Text>
        <View style={styles.stateBannerActions}>
          <AppButton
            title={t('conversation.resolvedYes')}
            variant="primary"
            size="sm"
            onPress={() => onConfirmResolution(true)}
            loading={isConfirming}
            hapticFeedback="medium"
            accessibilityLabel={t('conversation.resolvedYesA11y')}
            style={styles.stateActionBtn}
          />
          <AppButton
            title={t('conversation.resolvedNo')}
            variant="secondary"
            size="sm"
            onPress={() => onConfirmResolution(false)}
            disabled={isConfirming}
            hapticFeedback="light"
            accessibilityLabel={t('conversation.resolvedNo')}
            style={styles.stateActionBtn}
          />
        </View>
      </View>
    );
  }

  const text = stateBannerTextFor(ownershipState, t);
  if (!text) return null;

  return (
    <View style={styles.stateBanner}>
      <Text style={styles.stateBannerText}>{text}</Text>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stateBanner: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border },
    stateBannerText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.medium,
      color: colors.textPrimary,
      lineHeight: TypographyV2.body.lineHeight,
      letterSpacing: TypographyV2.body.letterSpacing,
      marginBottom: Space.sm },
    stateBannerActions: {
      flexDirection: 'row',
      gap: Space.sm },
    stateActionBtn: {
      flex: 1 },
    feedbackBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      flex: 1,
      minHeight: Control.row },
    feedbackBtnText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.body.letterSpacing } });
}
