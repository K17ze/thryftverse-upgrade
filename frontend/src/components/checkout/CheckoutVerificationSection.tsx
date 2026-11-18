import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, FontFamily, LetterSpacing, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  /** Whether the toggle row renders. */
  visible: boolean;
  enabled: boolean;
  onToggle: () => void;
}

/**
 * Item verification add-on — a buyer-initiated request that the ordered
 * item goes through Thryft's authentication pipeline (AI photo triage,
 * then expert/lab escalation by value tier).
 *
 * Truthful copy rules (AGENTS.md §11): the backend exposes no verification
 * fee or dispatch SLA, so the row shows "Free" and promises only the check
 * itself — never invented prices or business-day claims.
 */
function CheckoutVerificationSectionBase({ visible, enabled, onToggle }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  if (!visible) return null;

  return (
    <View style={styles.row}>
      <Pressable
        style={({ pressed }) => [styles.toggle, pressed && styles.togglePressed]}
        onPress={onToggle}
        accessibilityRole="switch"
        accessibilityLabel={t('checkout.verification.label')}
        accessibilityHint={t('checkout.verification.a11yHint')}
        accessibilityState={{ checked: enabled }}
      >
        <View style={[styles.switchTrack, enabled && styles.switchTrackOn]}>
          <View style={[styles.switchKnob, enabled && styles.switchKnobOn]} />
        </View>
        <View style={styles.textCol}>
          <View style={styles.labelRow}>
            <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.verification.label')}</Text>
            <Text style={styles.freeTag} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.free')}</Text>
          </View>
          <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('checkout.verification.subtitle')}
          </Text>
        </View>
      </Pressable>

      {enabled ? (
        <View style={styles.enabledBadge}>
          <AppIcon name="protection" variant="filled" size="sm" color="successText" decorative />
          <Text style={styles.enabledText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('checkout.verification.enabled')}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const CheckoutVerificationSection = React.memo(CheckoutVerificationSectionBase);
CheckoutVerificationSection.displayName = 'CheckoutVerificationSection';
export { CheckoutVerificationSection };

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  row: {
    marginTop: Space.sm,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smPlus,
    paddingVertical: Space.smPlus,
    // Flush with the selection-row family's left edge — the section's rows
    // carry no horizontal padding, so an inset toggle read as a stray card.
    paddingHorizontal: 0,
    borderRadius: Radius.none,
    borderWidth: 0,
    borderColor: colors.border,
  },
  togglePressed: {
    opacity: 0.7,
  },
  switchTrack: {
    width: Space.xlXxl,
    height: Space.lg,
    borderRadius: RadiusRoleValue.pillAvatar,
    borderWidth: Stroke.standard,
    justifyContent: 'center',
    padding: Space.xs,
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.border,
  },
  switchTrackOn: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  switchKnob: {
    width: Control.iconCompact,
    height: Control.iconCompact,
    borderRadius: RadiusRoleValue.pillAvatar,
    alignSelf: 'flex-start',
    backgroundColor: colors.textMuted,
  },
  switchKnobOn: {
    backgroundColor: colors.textInverse,
  },
  textCol: {
    flex: 1,
    gap: Space.xs - 3,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  label: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    color: colors.textPrimary,
  },
  freeTag: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    color: colors.successText,
    textTransform: 'uppercase',
    letterSpacing: LetterSpacing.caps,
  },
  subtitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    color: colors.textMuted,
  },
  enabledBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xs,
    paddingVertical: Space.xs,
    paddingHorizontal: Space.sm,
    borderRadius: RadiusRoleValue.compactControl,
    alignSelf: 'flex-start',
    backgroundColor: colors.successSubtle,
  },
  enabledText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    color: colors.successText,
  },
});
