import React, { useCallback, useRef } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, LetterSpacing, Radius, Space } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { useStore } from '../../store/useStore';
import { haptics } from '../../utils/haptics';
import { requestPushPermissionWithSoftAsk } from '../../lib/pushPermission';
import { IconSize } from '../../theme/iconTokens';

export interface CoOwnWatchButtonProps {
  assetId: string;
  assetTitle: string;
}

export function CoOwnWatchButton({ assetId, assetTitle }: CoOwnWatchButtonProps) {
  const { colors } = useAppTheme();
  const isWatched = useStore((s) => s.coOwnWatchlist.includes(assetId));
  const toggleCoOwnWatch = useStore((s) => s.toggleCoOwnWatch);
  // Per App Store / Google Play 2026 guidelines, push permission is requested
  // only after a meaningful user action — here, after the user watches a
  // Co-Own asset for the first time.
  const pushAskedRef = useRef(false);

  const handlePress = useCallback(() => {
    haptics.tap();
    const willWatch = !isWatched;
    toggleCoOwnWatch(assetId);
    // Contextual push permission prompt — ask once after the user adds a
    // Co-Own asset to their watchlist. Best-effort; never blocks the flow.
    if (willWatch && !pushAskedRef.current) {
      pushAskedRef.current = true;
      requestPushPermissionWithSoftAsk('favorite').catch(() => undefined);
    }
  }, [assetId, isWatched, toggleCoOwnWatch]);

  return (
    <AnimatedPressable
      style={[
        styles.container,
        { backgroundColor: colors.surface, borderColor: colors.border },
        isWatched && { backgroundColor: colors.brandSubtle, borderColor: colors.brandBorder },
      ]}
      onPress={handlePress}
      activeOpacity={0.8}
      scaleValue={0.97}
      hapticFeedback="light"
      accessibilityRole="button"
      accessibilityLabel={
        isWatched
          ? `Remove ${assetTitle} from watchlist`
          : `Add ${assetTitle} to watchlist`
      }
      accessibilityState={{ selected: isWatched }}
    >
      <AppIcon
        concept="eye"
        focused={isWatched}
        size={IconSize.sm}
        color={isWatched ? 'brand' : 'textSecondary'}
        decorative
      />
      <Text
        style={[
          styles.label,
          { color: isWatched ? colors.brand : colors.textSecondary },
        ]}
        numberOfLines={1}
      >
        {isWatched ? 'Watching' : 'Watch'}
      </Text>
      {isWatched ? (
        <View style={[styles.notificationDot, { backgroundColor: colors.brand }]} />
      ) : null}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    // Label-to-dot gap on the published xsSm step (6), not a remembered 5 —
    // the spacing grid contract calls anything within four units of a step a
    // value someone wrote from memory.
    gap: Space.xsSm,
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: Control.chrome,
  },
  label: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  notificationDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.sm,
    marginLeft: Space.xxs,
  },
});
