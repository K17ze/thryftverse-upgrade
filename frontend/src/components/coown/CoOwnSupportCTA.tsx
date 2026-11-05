/**
 * CoOwnSupportCTA — support + dispute experience entry point.
 *
 * Phase 6 §8: support + dispute experiences. A quiet, always-available
 * entry point for users to reach support, raise a dispute, or view
 * their support history. Does not fabricate availability — shows real
 * status when available, honest "Contact" when not.
 *
 * See docs/coown/flagship-exchange-upgrade/09 Phase 6 §8.
 */

import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { haptics } from '../../utils/haptics';
import { IconSize } from '../../theme/iconTokens';

export interface CoOwnSupportCTAProps {
  /** onPress for "Contact support". */
  onContactSupport?: () => void;
  /** onPress for "Raise a dispute". */
  onRaiseDispute?: () => void;
  /** onPress for "View support history". */
  onViewHistory?: () => void;
  /** Whether support is currently available (shows status). */
  isSupportAvailable?: boolean;
  /** Compact variant — for inline use in screens. */
  compact?: boolean;
}

export function CoOwnSupportCTA({
  onContactSupport,
  onRaiseDispute,
  onViewHistory,
  isSupportAvailable,
  compact,
}: CoOwnSupportCTAProps) {
  const { colors } = useAppTheme();

  const handleContact = () => { haptics.tap(); onContactSupport?.(); };
  const handleDispute = () => { haptics.tap(); onRaiseDispute?.(); };
  const handleHistory = () => { haptics.tap(); onViewHistory?.(); };

  return (
    <View style={[
      styles.container,
      { backgroundColor: colors.surface, borderColor: colors.border },
      compact && styles.containerCompact,
    ]}>
      {/* Header */}
      <View style={styles.headerRow}>
        <AppIcon name="headset-outline" size="sm" color="textSecondary" decorative />
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
          Support
        </Text>
        {isSupportAvailable != null && (
          <View style={[styles.availabilityDot, { backgroundColor: isSupportAvailable ? colors.success : colors.textMuted }]} />
        )}
      </View>

      {/* Actions */}
      <View style={styles.actionCol}>
        {onContactSupport && (
          <Pressable
            onPress={handleContact}
            style={({ pressed }) => [
              styles.actionRow,
              { borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Contact support"
          >
            <View style={styles.actionLeft}>
              <AppIcon name="chatbubbles-outline" size="sm" color="textPrimary" decorative />
              <View style={styles.actionTextWrap}>
                <Text style={[styles.actionTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                  Contact support
                </Text>
                {isSupportAvailable != null && (
                  <Text style={[styles.actionSub, { color: isSupportAvailable ? colors.successText : colors.textMuted }]} numberOfLines={1}>
                    {isSupportAvailable ? 'Available now' : 'Leave a message'}
                  </Text>
                )}
              </View>
            </View>
            <AppIcon concept="forward" size={IconSize.sm} color="textMuted" decorative />
          </Pressable>
        )}

        {onRaiseDispute && (
          <Pressable
            onPress={handleDispute}
            style={({ pressed }) => [
              styles.actionRow,
              { borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Raise a dispute"
          >
            <View style={styles.actionLeft}>
              <AppIcon concept="flag" size="sm" color="textPrimary" decorative />
              <Text style={[styles.actionTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                Raise a dispute
              </Text>
            </View>
            <AppIcon concept="forward" size={IconSize.sm} color="textMuted" decorative />
          </Pressable>
        )}

        {onViewHistory && (
          <AnimatedPressable
            onPress={handleHistory}
            style={styles.historyRow}
            accessibilityRole="button"
            accessibilityLabel="View support history"
            scaleValue={0.98}
          >
            <Text style={[styles.historyText, { color: colors.textSecondary }]}>
              Support history
            </Text>
            <AppIcon concept="forward" size={IconSize.xs} color="textMuted" decorative />
          </AnimatedPressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.sm,
  },
  containerCompact: {
    padding: Space.sm,
    gap: Space.xs,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  headerTitle: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  availabilityDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.sm,
  },
  actionCol: {
    gap: 0,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row,
  },
  actionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    flex: 1,
    minWidth: 0,
  },
  actionTextWrap: {
    flex: 1,
    // Micro line-gap between title and subline: the published hairline step
    // (Space.xxs = 2). A 1pt value is stranded between published steps — the
    // spacing grid contract fails it, and 2pt reads the same with a name.
    gap: Space.xxs,
    minWidth: 0,
  },
  actionTitle: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  actionSub: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    minHeight: Control.row,
  },
  historyText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
});

export default CoOwnSupportCTA;
