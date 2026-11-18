import React, { useMemo } from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import type { UserSearchResult } from '../../services/profileApi';
import { createUnifiedDiscoveryStyles } from '../../presentation/unifiedDiscoveryStyles';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
// Side-effect import: initializes i18next so the row label resolves even
// when the row mounts outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ============================================================================
// PEOPLE RESULT ROW
// ============================================================================

export function DiscoveryPeopleResultRow({
  user,
  onPress }: {
  user: UserSearchResult;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('discovery');
  const styles = useMemo(() => createUnifiedDiscoveryStyles(colors), [colors]);
  const profileName = user.displayName || `@${user.username}`;
  const accessibilityLabel = t('groups:members.viewProfileA11y', { name: profileName });
  return (
    <AnimatedPressable
      style={styles.peopleRow}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {user.avatar ? (
        <CachedImage
          uri={user.avatar}
          style={styles.peopleAvatar}
          contentFit="cover"
          downscaleWidth={96}
        />
      ) : (
        <View style={[styles.peopleAvatarFallback, { backgroundColor: colors.surfaceAlt }]}>
          <AppIcon name="person" variant="filled" size={IconSize.sm} color="textMuted" accessible={false} />
        </View>
      )}
      <View style={styles.peopleInfo}>
        <Text style={styles.peopleName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {profileName}
        </Text>
        {user.displayName && (
          <Text style={styles.peopleUsername} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            @{user.username}
          </Text>
        )}
      </View>
      <AppIcon name="chevron-forward" size={IconSize.sm} color="textMuted" accessible={false} />
    </AnimatedPressable>
  );
}
