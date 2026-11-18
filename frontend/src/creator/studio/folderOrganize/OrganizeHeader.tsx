/**
 * OrganizeHeader — header row for the generic FolderOrganizeSheet
 * surface. Extracted verbatim from FolderOrganizeSheet.tsx.
 */
import React from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../../../components/common/AppIcon';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { HitSlop } from '../../../theme/designTokens';
import type { createStyles } from './folderOrganizeStyles';
import { IconSize } from '../../../theme/iconTokens';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

interface OrganizeHeaderProps {
  title: string;
  closeLabel: string;
  onClose: () => void;
  closeIcon: keyof typeof Ionicons.glyphMap;
  styles: ReturnType<typeof createStyles>;
  colors: ThemeColors;
}

export function OrganizeHeader({ title, closeLabel, onClose, closeIcon, styles, colors }: OrganizeHeaderProps) {
  const { t } = useAppTranslation('creator');
  return (
    <View style={styles.header}>
      <AnimatedPressable
        onPress={onClose}
        style={styles.closeBtn}
        accessibilityLabel={closeLabel}
        accessibilityHint={t('folderOrganize.closeHint')}
        accessibilityRole="button"
        hitSlop={HitSlop.around(IconSize.standard)}
      >
        <AppIcon
          name={closeIcon}
          size="standard"
          color={closeIcon === 'checkmark' ? 'brand' : 'textPrimary'}
          decorative
        />
      </AnimatedPressable>
      <Text style={styles.headerTitle}>{title}</Text>
      <View style={styles.closeBtn} />
    </View>
  );
}
