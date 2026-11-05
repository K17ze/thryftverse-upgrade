import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, HitSlop, LetterSpacing, Space } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useHaptic } from '../../hooks/useHaptic';
import { BottomSheet } from '../BottomSheet';
import { IconSize } from '../../theme/iconTokens';

/**
 * Overflow bottom sheet — lower-frequency hero actions that don't fit
 * the max-3-visible-controls rule on the media rail.
 *
 * Per spec 02 §A: "overflow sheet contains lower-frequency actions."
 * Per spec 03 §9: "Move Report an issue to: overflow; rights sheet
 * footer; or a quiet support row near the end."
 *
 * Actions: Favourite/Watch toggle, Report an issue.
 */
export interface CoOwnOverflowSheetProps {
  visible: boolean;
  onClose: () => void;
  onShare?: () => void;
  onToggleFav: () => void;
  isFav: boolean;
  onWatch: () => void;
  isWatched: boolean;
  onReport: () => void;
  onPriceAlert?: () => void;
  onOrderHistory?: () => void;
}

export function CoOwnOverflowSheet({
  visible,
  onClose,
  onShare,
  onToggleFav,
  isFav,
  onWatch,
  isWatched,
  onReport,
  onPriceAlert,
  onOrderHistory,
}: CoOwnOverflowSheetProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();

  const handleAction = (cb: () => void) => {
    if (!reducedMotion) haptic.light();
    cb();
  };

  const actions: Array<{
    icon: keyof typeof Ionicons.glyphMap;
    /** 'heart'/'eye' are semantic keys whose outline alias differs — pass the filled variant explicitly. */
    iconFilled?: boolean;
    label: string;
    onPress: () => void;
  }> = [
    ...(onShare ? [{
      icon: 'share-outline' as keyof typeof Ionicons.glyphMap,
      label: 'Share asset',
      onPress: () => handleAction(() => {
        onClose();
        onShare();
      }),
    }] : []),
    ...(onOrderHistory ? [{
      icon: 'time-outline' as keyof typeof Ionicons.glyphMap,
      label: 'View order history',
      onPress: () => handleAction(() => {
        onClose();
        onOrderHistory();
      }),
    }] : []),
    {
      // 'heart' is a SemanticIconMap pair — `variant` in the row renderer
      // resolves 'heart-outline' at rest and 'heart' when filled.
      icon: 'heart' as keyof typeof Ionicons.glyphMap,
      iconFilled: isFav,
      label: isFav ? 'Favourited' : 'Favourite',
      onPress: () => handleAction(() => {
        onToggleFav();
        onClose();
      }),
    },
    {
      icon: 'eye' as keyof typeof Ionicons.glyphMap,
      iconFilled: isWatched,
      label: isWatched ? 'Watching' : 'Watch',
      onPress: () => handleAction(() => {
        onWatch();
      }),
    },
    ...(onPriceAlert ? [{
      icon: 'notifications-outline' as keyof typeof Ionicons.glyphMap,
      label: 'Create price alert',
      onPress: () => handleAction(() => {
        onClose();
        onPriceAlert();
      }),
    }] : []),
    {
      icon: 'flag-outline' as keyof typeof Ionicons.glyphMap,
      label: 'Report an issue',
      onPress: () => handleAction(() => {
        onReport();
      }),
    },
  ];

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.6} scrollable={false}>
        <View style={[styles.content, { paddingBottom: Math.max(insets.bottom, Space.md) }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              More actions
            </Text>
            <Pressable
              onPress={onClose}
              hitSlop={{ top: HitSlop.around(IconSize.standard), bottom: HitSlop.around(IconSize.standard), left: 12, right: 12 }}
              accessibilityLabel="Close"
              accessibilityRole="button"
              style={styles.closeBtn}
            >
              <AppIcon concept="close" size="standard" color="textSecondary" decorative />
            </Pressable>
          </View>
          <View style={styles.actionList}>
            {actions.map((action) => (
              <Pressable
                key={action.label}
                onPress={action.onPress}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                accessibilityLabel={action.label}
                accessibilityRole="button"
              >
                <AppIcon name={action.icon} variant={action.iconFilled ? 'filled' : 'outline'} size="md" color="textPrimary" decorative />
                <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    backgroundColor: 'transparent',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
  },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionList: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.md,
    minHeight: Control.row,
  },
  pressed: {
    opacity: 0.6,
  },
  rowLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight,
  },
});
