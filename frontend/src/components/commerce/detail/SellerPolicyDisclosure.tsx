import type { StorefrontPolicies } from '../../../services/storefrontApi';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Control, Space, PressScale } from '../../../theme/designTokens';;
import { AnimatedPressable } from '../../AnimatedPressable';
import { TypographyV2, MAX_FONT_SCALE } from '../../../theme/typography.v2';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export interface SellerPolicyDisclosureProps {
  policies: StorefrontPolicies | null | undefined;
  initiallyExpanded?: boolean;
}

type PolicyKey = 'shipping' | 'returns' | 'additional';

export function SellerPolicyDisclosure({ policies, initiallyExpanded = false }: SellerPolicyDisclosureProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const entries = (['shipping', 'returns', 'additional'] as const)
    .flatMap((key) => {
      const text = policies?.[key];
      return typeof text === 'string' && text.trim().length > 0 ? [{ key, text }] : [];
    });

  if (entries.length === 0) return null;
  const label = (key: PolicyKey) => t(`sellerPolicies.${key}`);
  const preview = `${label(entries[0].key)}: ${entries[0].text.trim()}`;

  return (
    <View style={styles.container}>
      <AnimatedPressable
        onPress={() => setExpanded((value) => !value)}
        scaleValue={PressScale.tap}
        activeOpacity={0.82}
        hapticFeedback="light"
        style={styles.header}
        accessibilityRole="button"
        accessibilityLabel={[t('sellerPolicies.title'), expanded ? null : preview].filter(Boolean).join('. ')}
        accessibilityState={{ expanded }}
        accessibilityHint={t(expanded ? 'sellerPolicies.hide' : 'sellerPolicies.show')}
      >
        <View style={styles.heading}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('sellerPolicies.title')}</Text>
          {!expanded ? (
            <Text style={[styles.preview, { color: colors.textSecondary }]} numberOfLines={2}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {preview}
            </Text>
          ) : null}
        </View>
        <AppIcon name={expanded ? 'chevron-up' : 'chevron-down'} size={IconSize.compact} color={colors.textSecondary} decorative />
      </AnimatedPressable>

      {expanded ? (
        <View style={styles.body}>
          {entries.map(({ key, text }) => (
            <View key={key} style={styles.policy}>
              <Text style={[styles.policyLabel, { color: colors.textMuted }]}>{label(key)}</Text>
              <Text style={[styles.policyText, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{text}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function createStyles(colors: ReturnType<typeof useAppTheme>['colors']) {
  return StyleSheet.create({
    container: { paddingVertical: Space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSubtle },
    header: { minHeight: Math.max(Control.row, 44), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.sm },
    heading: { flex: 1, gap: Space.xxs },
    title: { fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight },
    preview: { fontFamily: TypographyV2.bodyCopy.fontFamily, fontSize: TypographyV2.bodyCopy.size,
      lineHeight: TypographyV2.bodyCopy.lineHeight, flexShrink: 1 },
    body: { paddingTop: Space.sm, gap: Space.md },
    policy: { gap: Space.xxs },
    policyLabel: { fontFamily: TypographyV2.label.fontFamily, fontSize: TypographyV2.label.size,
      lineHeight: TypographyV2.label.lineHeight },
    policyText: { fontFamily: TypographyV2.bodyCopy.fontFamily, fontSize: TypographyV2.bodyCopy.size,
      lineHeight: TypographyV2.bodyCopy.lineHeight, flexShrink: 1 },
  });
}
