/**
 * CutoutOnboarding — first-use explainer for the cutout tool.
 *
 * Benchmark (`snap_editor_scissor_tool`, research doc 121 §A.7): Snap
 * shows `ScissorToolOnboardingView` + `CUSTOM_STICKER_ONBOARDING_REGIONAL_VIDEO`
 * on first use. No onboarding video asset exists in this project, so this
 * is a static explanatory surface — honest about the manual grammar the
 * tool actually ships (brush keep/erase, edge refine, non-destructive
 * apply). Shown once; the persisted gate lives in
 * `core/cutout/cutoutOnboarding.ts`.
 *
 * Design notes: one icon, three terse rows, one primary action. No
 * cards, no ornament — the copy is the content.
 */
import React from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { Space } from '../../../theme/designTokens';
import { PressScale } from '../../shared/CreatorAnimations';
import { styles } from './cutoutPreviewStyles';
import type { IoniconsGlyphName } from '../../../theme/iconTokens';

interface OnboardingRow {
  icon: IoniconsGlyphName;
  labelKey: 'onboarding.brush' | 'onboarding.refine' | 'onboarding.original';
}

const ROWS: OnboardingRow[] = [
  { icon: 'brush-outline', labelKey: 'onboarding.brush' },
  { icon: 'color-filter-outline', labelKey: 'onboarding.refine' },
  { icon: 'shield-checkmark-outline', labelKey: 'onboarding.original' },
];

interface CutoutOnboardingProps {
  /** Continue into the editor (marks the gate seen). */
  onStart: () => void;
}

export function CutoutOnboarding({ onStart }: CutoutOnboardingProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('cutout');

  return (
    <View style={styles.onboarding}>
      <AppIcon
        name="cut-outline"
        size={IconSize.xl}
        color="brand"
        opticalCenter={false}
        accessible={false}
      />
      <Text style={[styles.onboardingTitle, { color: colors.textPrimary }]}>
        {t('onboarding.title')}
      </Text>
      <View style={styles.onboardingRows}>
        {ROWS.map((row) => (
          <View key={row.labelKey} style={styles.onboardingRow}>
            <AppIcon
              name={row.icon}
              size={IconSize.md}
              color="textSecondary"
              opticalCenter={false}
              accessible={false}
            />
            <Text style={[styles.onboardingRowText, { color: colors.textSecondary }]}>
              {t(row.labelKey)}
            </Text>
          </View>
        ))}
      </View>
      <PressScale
        onPress={onStart}
        style={[styles.onboardingCta, { backgroundColor: colors.brand, marginTop: Space.md }]}
        accessibilityLabel={t('onboarding.start')}
        accessibilityHint={t('onboarding.startHint')}
        accessibilityRole="button"
      >
        <Text style={[styles.onboardingCtaText, { color: colors.textInverse }]}>
          {t('onboarding.start')}
        </Text>
      </PressScale>
    </View>
  );
}
