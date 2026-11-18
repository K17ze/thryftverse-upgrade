/**
 * ExportQualityPicker — the 'feed' | 'hd' export-tier selector (G7).
 *
 * Wraps CreatorSegmentControl in the department's section grammar
 * (label row + control, same as CaptureToolsSheet's speed row). The
 * contract values map to ExportOptions.quality in mediaExportService:
 * 'feed' → marketplace_feed intent (1080px-class, H.264), 'hd' →
 * marketplace_hd intent (HD canvas, H.265) for video and a larger
 * raster for stills. Native-only dimension — the server export route
 * renders one fixed profile (see backend compositionVideoSequence).
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Space, FontFamily, FontSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { CreatorSegmentControl, type SegmentOption } from '../controls/CreatorSegmentControl';
import type { ExportOptions } from './mediaExportService';

export type ExportQuality = NonNullable<ExportOptions['quality']>;

export interface ExportQualityPickerProps {
  value: ExportQuality;
  onChange: (quality: ExportQuality) => void;
}

export function ExportQualityPicker({ value, onChange }: ExportQualityPickerProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');

  const segments: SegmentOption[] = [
    { label: t('export.quality.standard'), value: 'feed' },
    { label: t('export.quality.hd'), value: 'hd' },
  ];

  return (
    <View>
      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {t('export.quality.label')}
      </Text>
      <View style={styles.controlWrap}>
        <CreatorSegmentControl
          segments={segments}
          value={value}
          onChange={(v) => onChange(v as ExportQuality)}
          testID="export-quality-control"
        />
      </View>
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {value === 'hd' ? t('export.quality.hdCaption') : t('export.quality.standardCaption')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    marginBottom: Space.xs,
  },
  controlWrap: {
    marginBottom: Space.xxs,
  },
  caption: {
    fontFamily: FontFamily.regular,
    fontSize: FontSize.caption,
  },
});
