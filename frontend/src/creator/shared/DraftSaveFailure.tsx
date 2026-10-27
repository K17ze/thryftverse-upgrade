import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { PressScale } from './CreatorAnimations';

export function DraftSaveFailure({ onRetry }: { onRetry: () => Promise<void> }) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.banner, { top: insets.top + 52, backgroundColor: colors.surfaceAlt }]}
      accessibilityLiveRegion="polite">
      <Text style={[styles.message, { color: colors.textPrimary }]}>Draft not saved</Text>
      <PressScale onPress={() => { void onRetry().catch(() => {}); }} style={styles.retry}
        accessibilityRole="button" accessibilityLabel="Retry saving draft"
        accessibilityHint="Keeps your edits open and tries to save them again">
        <Text style={[styles.message, { color: colors.brand }]}>Retry</Text>
      </PressScale>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { position: 'absolute', left: Space.md, right: Space.md, zIndex: 150,
    flexDirection: 'row', alignItems: 'center', paddingLeft: Space.md },
  message: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight, flexShrink: 1 },
  retry: { minWidth: 44, minHeight: Control.row, justifyContent: 'center', alignItems: 'center',
    paddingHorizontal: Space.md, marginLeft: 'auto' },
});
