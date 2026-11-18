import React, { useMemo } from "react";
import { HitSlop } from '../../theme/designTokens';
import { View, StyleSheet } from "react-native";
import { AppIcon } from "../common/AppIcon";
import { AnimatedPressable } from "../AnimatedPressable";
import { Caption } from "../ui/Text";
import { useAppTheme } from "../../theme/ThemeContext";
import { useAppTranslation } from "../../i18n/useAppTranslation";
import { Space, Control } from "../../theme/designTokens";
import { IconSize } from '../../theme/iconTokens';

export interface ChatSelectionToolbarProps {
  selectedCount: number;
  onExit: () => void;
  onDelete: () => void;
}

// Multi-select toolbar — replaces the standard chrome while selection mode
// is active: exit affordance, live selected count, bulk delete.
export function ChatSelectionToolbar({
  selectedCount,
  onExit,
  onDelete }: ChatSelectionToolbarProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');

  const styles = useMemo(() => StyleSheet.create({
    selectionToolbar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm - 1,
      backgroundColor: colors.surfaceAlt,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border } }), [colors]);

  return (
    <View style={styles.selectionToolbar}>
      <AnimatedPressable
        onPress={onExit}
        activeOpacity={0.7}
        scaleValue={0.97}
        hapticFeedback="light"
        hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 12, right: 12 }}
        accessibilityRole="button"
        accessibilityLabel={t('conversation.exitSelectionMode')}
        accessibilityHint={t('conversation.exitSelectionModeHint')}
      >
        <AppIcon
          decorative
          name="close"
          size="lg"
          color="textPrimary"
        />
      </AnimatedPressable>
      <Caption
        color={colors.textMuted}
        accessibilityLiveRegion="polite"
      >
        {t('conversation.selectedCount', { count: selectedCount })}
      </Caption>
      <AnimatedPressable
        onPress={onDelete}
        activeOpacity={0.7}
        scaleValue={0.97}
        hapticFeedback="medium"
        hitSlop={{ top: HitSlop.around(Control.icon), bottom: HitSlop.around(Control.icon), left: 12, right: 12 }}
        accessibilityLabel={t('conversation.deleteSelected')}
        accessibilityRole="button"
        accessibilityHint={t('conversation.deleteSelectedHint')}
      >
        <AppIcon name="trash" size={Control.icon} color="dangerText" decorative />
      </AnimatedPressable>
    </View>
  );
}
