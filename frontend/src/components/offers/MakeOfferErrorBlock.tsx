import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { HitSlop } from '../../theme/designTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { makeOfferScreenStyles as styles } from './makeOfferScreenStyles';
import { IconSize } from '../../theme/iconTokens';

export interface MakeOfferErrorBlockProps {
  message: string;
  onRetry: () => void;
  /** For a failure whose next step is not trying again. An offer refused because the
   *  counterparty is away is refused again by the same request, so a Retry button here is
   *  a dead control: the block offers the step that is actually open instead (§11). */
  alternativeAction?: {
    label: string;
    onPress: () => void;
    accessibilityLabel: string;
  };
}

/** Inline error + recovery row for MakeOfferScreen — shared between the
 *  compose phase and the review sheet. The recovery is whatever the failure
 *  actually allows: a retry for a failure that may have been a network, or the
 *  alternative the server's own refusal points at. */
export function MakeOfferErrorBlock({ message, onRetry, alternativeAction }: MakeOfferErrorBlockProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const retry = !alternativeAction;
  const icon = retry ? 'refresh-outline' : 'chatbubble-ellipses-outline';
  const actionColor = retry ? colors.dangerText : colors.textSecondary;

  return (
    <View style={styles.errorBlock}>
      <Text style={[styles.errorText, { color: colors.dangerText }]}>
        {message}
      </Text>
      <Pressable
        style={({ pressed }) => [
          styles.retryBtn,
          { borderColor: retry ? colors.danger : colors.border },
          pressed && { opacity: 0.7 },
        ]}
        onPress={alternativeAction ? alternativeAction.onPress : onRetry}
        hitSlop={HitSlop.around(IconSize.sm)}
        accessibilityRole="button"
        accessibilityLabel={alternativeAction ? alternativeAction.accessibilityLabel : t('offers:make.a11y.retrySubmitting')}
      >
        <AppIcon name={icon} size="sm" color={retry ? 'dangerText' : 'textSecondary'} accessible={false} />
        <Text style={[styles.retryBtnText, { color: actionColor }]}>
          {alternativeAction ? alternativeAction.label : t('offers:make.action.retry')}
        </Text>
      </Pressable>
    </View>
  );
}
