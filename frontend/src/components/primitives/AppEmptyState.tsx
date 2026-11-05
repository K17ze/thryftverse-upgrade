import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { LetterSpacing, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { useAppTheme } from '../../theme/ThemeContext';

export type AppEmptyStateVariant = 'default' | 'compact';

export interface AppEmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  /**
   * Optional supporting tip shown between the description and the primary
   * action. Kept as a string (not a node) so the primitive owns the glyph,
   * colour and typography of the hint row.
   */
  hint?: string;
  /** Primary recovery/creation action. */
  action?: React.ReactNode;
  /**
   * Secondary affordances rendered below the primary action — the legacy
   * `EmptyState.suggestedActions` chips are ported through this slot so
   * Browse/Filter presets keep their chip row (P0-2).
   */
  actions?: React.ReactNode;
  variant?: AppEmptyStateVariant;
  style?: StyleProp<ViewStyle>;
}

/**
 * Unified empty-state primitive covering default and compact variants.
 * Replaces the fragmented EmptyState and AnimatedEmptyState
 * implementations with a single accessible component backed by design
 * tokens. The optional `icon` slot accepts any ReactNode (Ionicons name,
 * Lottie animation, or custom graphic) so callers control the visual
 * treatment without prop explosion.
 *
 * `components/EmptyState.tsx` is now a thin adapter over this primitive, so
 * the 63 legacy call sites inherit the token typography, the theme colours
 * and `accessibilityRole="summary"` without edits.
 */
export function AppEmptyState({
  icon,
  title,
  description,
  hint,
  action,
  actions,
  variant = 'default',
  style }: AppEmptyStateProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const reducedMotion = useReducedMotion();
  const enter = reducedMotion ? undefined : FadeIn.duration(Motion.duration.slow);
  const compact = variant === 'compact';

  // No icon rendered unless a caller provides one — avoids decorative defaults.

  return (
    <View
      style={[styles.container, compact && styles.containerCompact, style]}
      accessibilityRole="summary"
      accessibilityLabel={title}
    >
      {icon ? (
        <Reanimated.View entering={enter} style={styles.iconSlot}>
          {icon}
        </Reanimated.View>
      ) : null}

      <Reanimated.Text
        entering={enter}
        style={[styles.title, compact && styles.titleCompact]}
      >
        {title}
      </Reanimated.Text>

      {description ? (
        <Reanimated.Text
          entering={enter}
          style={[styles.description, compact && styles.descriptionCompact]}
        >
          {description}
        </Reanimated.Text>
      ) : null}

      {hint ? (
        <Reanimated.View entering={enter} style={styles.hintWrap}>
          <AppIcon
            concept="info"
            size={IconSize.micro}
            color="textMuted"
            opticalCenter
            decorative
          />
          <Text style={styles.hintText}>{hint}</Text>
        </Reanimated.View>
      ) : null}

      {action ? (
        <Reanimated.View entering={enter} style={styles.actionWrap}>
          {action}
        </Reanimated.View>
      ) : null}

      {actions ? (
        <Reanimated.View entering={enter} style={styles.actionsWrap}>
          {actions}
        </Reanimated.View>
      ) : null}
    </View>
  );
}

/** Chip affordance ported from `EmptyState.suggestedActions` (P0-2). */
export interface AppEmptyStateAction {
  label: string;
  onPress: () => void;
}

/**
 * The suggested-action chip row. Extracted from `EmptyState` so every future
 * empty state gets the same affordance instead of hand-rolling pills.
 */
export function AppEmptyStateChips({ actions }: { actions: AppEmptyStateAction[] }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  if (actions.length === 0) return null;
  return (
    <>
      <Text style={styles.suggestedLabel}>Suggested</Text>
      <View style={styles.chipRow}>
        {actions.map((action, index) => (
          <AnimatedPressable
            key={`${action.label}-${index}`}
            style={styles.chip}
            onPress={action.onPress}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={action.label}
          >
            <Text style={styles.chipText}>{action.label}</Text>
          </AnimatedPressable>
        ))}
      </View>
    </>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xlXxl,
    paddingVertical: Space.xxl + Space.sm,
    gap: Space.smPlus },
  containerCompact: {
    flex: 0,
    minHeight: 228,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.lg,
    gap: Space.xsSm },
  /** Spacing between icon and title is the container gap, as it was in the
   *  legacy EmptyState; no extra margin, so the adapter is like-for-like. */
  iconSlot: {
    alignItems: 'center' },
  title: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    color: colors.textPrimary,
    textAlign: 'center' },
  titleCompact: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight },
  description: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: TypographyV2.body.lineHeight + 1,
    maxWidth: 260 },
  descriptionCompact: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight + 1,
    maxWidth: 310 },
  hintWrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm,
    marginTop: Space.xs,
    maxWidth: 280 },
  hintText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    lineHeight: TypographyV2.meta.lineHeight + 1 },
  actionWrap: {
    marginTop: Space.mdLg },
  actionsWrap: {
    marginTop: Space.mdLg,
    alignItems: 'center',
    gap: Space.smPlus },
  suggestedLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: LetterSpacing.caps },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.mdLg },
  chip: {
    paddingHorizontal: Space.sm + 6,
    paddingVertical: Space.sm,
    borderRadius: Radius.full,
    backgroundColor: colors.surface,
    borderWidth: Stroke.soft,
    borderColor: colors.border },
  chipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary } });
