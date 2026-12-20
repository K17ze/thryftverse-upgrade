/**
 * FlagshipGuidanceCard — the one scoped guidance primitive.
 *
 * A short explainer/coachmark card that states how a flow works before the
 * user acts on it, with step-once dismissal: the guidance carries a
 * `guideId`, the dismissal persists per guideId (services/guidanceDismissal,
 * the repo's persisted-flags grammar), and a dismissed card never renders
 * again on this device.
 *
 * Grammar (the make-offer sheet's explainer strip, generalized — DEP-035/
 * DEP-038): a flat surfaceAlt card, hairline top rule, minHeight
 * `Control.explainerRow`, one icon-led line and optional follow-on lines in
 * meta type. The dismiss affordance is a transparent target with a small ×
 * glyph — hit area and visible shape stay separate (AGENTS.md §4); the card
 * is never dismissible by tapping its body, so guidance is never lost by
 * accident.
 *
 * This is the single guidance primitive for the Flagship family. Hand-rolled
 * explainer strips migrate onto it; do not grow parallel variants.
 */
import React from 'react';
import { View, Text, StyleSheet, Pressable, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { type SemanticIconName } from '../../theme/iconTokens';
import { dismissGuidance, isGuidanceDismissed } from '../../services/guidanceDismissal';

export interface FlagshipGuidanceCardProps {
  /** Ledger key for step-once dismissal — required. One guideId per piece
   *  of guidance; a dismissal persists per guideId and the card never
   *  renders again on this device. */
  guideId: string;
  /** The guidance lines, rendered in order. The first line carries the icon. */
  lines: string[];
  /** Accessible label for the dismiss control — the consumer owns its copy. */
  dismissLabel: string;
  /** Leading glyph for the first line. */
  icon?: SemanticIconName | React.ComponentProps<typeof Ionicons>['name'];
  /** Optional testID for the root — anatomy locks read it. */
  testID?: string;
  /** Style override merged over the card grammar. */
  style?: StyleProp<ViewStyle>;
  /** Called after a dismissal is persisted. */
  onDismissed?: () => void;
}

export function FlagshipGuidanceCard({
  guideId,
  lines,
  dismissLabel,
  icon = 'information-circle-outline',
  testID,
  style,
  onDismissed }: FlagshipGuidanceCardProps) {
  const { colors } = useAppTheme();

  // MMKV is synchronous — the dismissal state is known before first paint,
  // so a dismissed card never flashes.
  const [dismissed, setDismissed] = React.useState(() => isGuidanceDismissed(guideId));

  if (dismissed || lines.length === 0) {
    return null;
  }

  const handleDismiss = () => {
    dismissGuidance(guideId);
    setDismissed(true);
    onDismissed?.();
  };

  return (
    <View testID={testID} style={[styles.card, { backgroundColor: colors.surfaceAlt, borderTopColor: colors.borderSubtle }, style]}>
      <View style={styles.firstLine}>
        <AppIcon name={icon} size="sm" color="textSecondary" accessible={false} />
        <Text style={[styles.line, { color: colors.textSecondary }]}>
          {lines[0]}
        </Text>
        <Pressable
          onPress={handleDismiss}
          hitSlop={HitSlop.around(32)}
          accessibilityRole="button"
          accessibilityLabel={dismissLabel}
          style={({ pressed }) => [styles.dismiss, pressed && styles.dismissPressed]}
        >
          <AppIcon concept="close" size="xs" color="textMuted" decorative />
        </Pressable>
      </View>
      {lines.slice(1).map((line, idx) => (
        <Text key={idx} style={[styles.line, { color: colors.textSecondary }]}>
          {line}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: Control.explainerRow,
    marginTop: Space.md,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderTopWidth: Stroke.hairline,
    gap: Space.sm },
  firstLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm },
  line: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  // Transparent target: the drawn box stays a small square around the ×
  // glyph and hitSlop carries the target to the 44pt floor, so the card
  // keeps its reference geometry (AGENTS.md §4 — hit area and visible shape
  // are separate; no 44pt chrome is rendered merely to satisfy a11y).
  dismiss: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center' },
  dismissPressed: {
    opacity: 0.6 },
});