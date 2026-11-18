import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import {
  formatContextId,
  type SupportContextBarModel } from './supportConversationViewModels';

export interface SupportContextBarProps {
  context: SupportContextBarModel;
}

// Context bar — flat row, no card
export function SupportContextBar({ context }: SupportContextBarProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.contextBar}>
      <AppIcon
        name={context.icon as IoniconsGlyphName}
        size="sm"
        color="textSecondary"
        // Decorative: the row's text is the context label; the glyph only marks the row kind.
        decorative
      />
      <Text style={styles.contextText} numberOfLines={1}>
        {context.label}
        {context.contextId && ` ${formatContextId(context.contextId)}`}
      </Text>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    contextBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    contextText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textSecondary,
      letterSpacing: TypographyV2.meta.letterSpacing } });
}
