import React from 'react';
import { View, Text, StyleSheet, Modal, Pressable, ScrollView } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Space, Radius, Stroke} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { useReducedMotion } from '../../hooks/useReducedMotion';

export interface CoOwnPositionAction {
  label: string;
  onPress: () => void;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
}

export interface CoOwnPositionActionSheetProps {
  visible: boolean;
  onClose: () => void;
  imageUri?: string | null;
  title: string;
  unitsOwned: number;
  ownershipPct: number | null;
  currentValueLabel: string;
  statusLabel: string;
  actions: CoOwnPositionAction[];
}

export function CoOwnPositionActionSheet({
  visible,
  onClose,
  imageUri,
  title,
  unitsOwned,
  ownershipPct,
  currentValueLabel,
  statusLabel,
  actions,
}: CoOwnPositionActionSheetProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();

  return (
    <Modal visible={visible} transparent animationType={reducedMotion ? 'none' : 'slide'} onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} accessible={false} importantForAccessibility="no" />
      <View accessibilityViewIsModal onAccessibilityEscape={onClose} style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + Space.md }]}>
        <View style={[styles.handle, { backgroundColor: colors.border }]} />

        <View style={{ alignItems: 'flex-end' }}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close position actions"
            style={({ pressed }) => ({ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.65 : 1 })}
            hitSlop={Control.glyphHitSlop}>
            <Ionicons name="close" size={24} color={colors.textPrimary} />
          </Pressable>
        </View>
        <View style={styles.header}>
          <View style={styles.identityRow}>
            <View style={[styles.imageWrap, { backgroundColor: colors.surfaceAlt }]}>
              {imageUri ? (
                <CachedImage uri={imageUri} style={styles.image} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
              ) : (
                <View style={styles.imageFallback}>
                  <Ionicons name="image-outline" size={22} color={colors.textMuted} />
                </View>
              )}
            </View>
            <View style={styles.identity}>
              <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>{title}</Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {unitsOwned} units{ownershipPct != null ? ` · ${ownershipPct}% ownership` : ''} · {statusLabel}
              </Text>
              <Text style={[styles.value, { color: colors.textPrimary }]}>{currentValueLabel}</Text>
            </View>
          </View>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} style={styles.actionsScroll}>
          <View style={styles.actionsWrap}>
            {actions.map((action, i) => {
              const isPrimary = action.variant === 'primary';
              const isDanger = action.variant === 'danger';
              const bgColor = isPrimary ? colors.brand : isDanger ? colors.danger : colors.background;
              const textColor = isPrimary || isDanger ? colors.background : colors.textPrimary;
              const borderColor = isPrimary || isDanger ? bgColor : colors.border;

              return (
                <AnimatedPressable
                  key={`${action.label}-${i}`}
                  onPress={() => { action.onPress(); onClose(); }}
                  disabled={action.disabled}
                  scaleValue={0.98}
                  hapticFeedback="light"
                  style={[
                    styles.actionBtn,
                    { backgroundColor: bgColor, borderColor, opacity: action.disabled ? 0.4 : 1 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                  accessibilityState={{ disabled: action.disabled ?? false }}
                >
                  {action.icon ? (
                    <Ionicons name={action.icon} size={18} color={textColor} />
                  ) : null}
                  <Text style={[styles.actionText, { color: textColor }]}>{action.label}</Text>
                </AnimatedPressable>
              );
            })}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    maxHeight: '70%',
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: Radius.sm,
    alignSelf: 'center',
    marginBottom: Space.md,
  },
  header: {
    marginBottom: Space.md,
  },
  identityRow: {
    flexDirection: 'row',
    gap: Space.md,
  },
  imageWrap: {
    width: 64,
    height: 64,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  image: {
    width: 64,
    height: 64,
  },
  imageFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identity: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  value: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: -0.3,
    marginTop: Space.xxs,
  },
  actionsScroll: {
    maxHeight: 300,
  },
  actionsWrap: {
    gap: Space.sm,
    paddingBottom: Space.sm,
  },
  actionBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.md,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
  },
  actionText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
});
