import React from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { lookComposerStyles as styles } from '../LookComposerStyles';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── LayoutPanel — bottom surface for layout selection ─────────────────
// A panel with a header (title + Done button) that wraps the
// LookAutoLayoutBar and LayoutPreviewRail. Replaces the ContextToolRail
// temporarily when the user taps "Layout".
export const LookLayoutPanel = React.memo(function LookLayoutPanel({
  title,
  onClose,
  colors,
  children }: {
  title?: string;
  onClose: () => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
  children: React.ReactNode;
}) {
  const { t } = useAppTranslation('creator');
  return (
    <View style={styles.layoutPanel}>
      <View style={[styles.effectsSheetHeader, { borderBottomColor: colors.border }]}>
        <Text style={[styles.effectsSheetTitle, { color: colors.textPrimary }]}>
          {title}
        </Text>
        <AnimatedPressable
          onPress={onClose}
          style={styles.effectsSheetDone}
          accessibilityLabel={t('common:buttons.done')}
          accessibilityHint={t('look.layout.closeHint')}
          
        >
          <Text style={[styles.effectsSheetDoneText, { color: colors.brand }]}>
            {t('common:buttons.done')}
          </Text>
        </AnimatedPressable>
      </View>
      <View style={styles.layoutPanelContent}>
        {children}
      </View>
    </View>
  );
});
