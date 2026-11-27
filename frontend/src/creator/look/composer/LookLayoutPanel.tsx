import React from 'react';
import { View, Text, ScrollView } from 'react-native';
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
  maxHeight,
  children }: {
  title?: string;
  onClose: () => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
  maxHeight?: number;
  children: React.ReactNode;
}) {
  const { t } = useAppTranslation('creator');
  return (
    <View style={[styles.effectsSurface, { backgroundColor: colors.surface, maxHeight }]}>
      <View style={[styles.effectsSheetHeader, { borderBottomColor: colors.border }]}>
        <Text style={[styles.effectsSheetTitle, { color: colors.textPrimary }]}>
          {title}
        </Text>
        <AnimatedPressable
          onPress={onClose}
          style={styles.effectsSheetDone}
          accessibilityLabel={t('common:buttons.done')}
          accessibilityHint={t('look.layout.closeHint')}
          accessibilityRole="button"
        >
          <Text style={[styles.effectsSheetDoneText, { color: colors.brand }]}>
            {t('common:buttons.done')}
          </Text>
        </AnimatedPressable>
      </View>
      <ScrollView style={styles.effectsSheetScroll} contentContainerStyle={styles.layoutPanelContent} nestedScrollEnabled>
        {children}
      </ScrollView>
    </View>
  );
});
