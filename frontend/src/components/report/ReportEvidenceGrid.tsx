import React from 'react';
import { ActivityIndicator, Image as RNImage, Pressable, View } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { HitSlop } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { EvidenceItem } from '../../utils/reportLogic';
import type { ReportScreenStyles } from './reportScreenStyles';
import { IconSize } from '../../theme/iconTokens';

interface ReportEvidenceGridProps {
  items: EvidenceItem[];
  /**
   * `editable` — pre-submit grid: placeholders while uploading, attached
   * badge, per-tile remove action.
   * `submitted` — post-submit strip: image + submitted badge only.
   */
  mode: 'editable' | 'submitted';
  styles: ReportScreenStyles;
  onRemove?: (id: string) => void;
}

/**
 * Evidence photo grid for ReportScreen. Rendering is mode-locked to the
 * two call sites it was extracted from — tile chrome is identical, only
 * the affordances differ.
 */
export function ReportEvidenceGrid({ items, mode, styles, onRemove }: ReportEvidenceGridProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('report');

  if (mode === 'submitted') {
    return (
      <View style={styles.submittedEvidence}>
        {items.map((item, i) => (
          <View key={item.id} style={styles.evidenceTileWrap}>
            <RNImage
              source={{ uri: item.uri }}
              style={styles.evidenceTile}
              resizeMode="cover"
              accessibilityLabel={t('accessibility.evidencePhoto', { index: i + 1 })}
            />
            <View style={styles.evidenceStateBadge}>
              {/* Same badge the editable grid draws at :75, which declares the glyph decorative:
                  the photo tile itself is the content, the check only marks its state. */}
              <AppIcon name="checkmark" size="micro" color="textInverse" decorative />
            </View>
          </View>
        ))}
      </View>
    );
  }

  return (
    <View style={styles.evidenceGrid}>
      {items.map((item, i) => (
        <View key={item.id} style={styles.evidenceTileWrap}>
          {item.uri ? (
            <RNImage
              source={{ uri: item.uri }}
              style={styles.evidenceTile}
              resizeMode="cover"
              accessibilityLabel={t('accessibility.evidencePhoto', { index: i + 1 })}
            />
          ) : (
            <View style={[styles.evidenceTile, styles.evidenceTilePlaceholder]} />
          )}
          {item.state === 'uploading' ? (
            <View style={styles.evidenceStateOverlay}>
              <ActivityIndicator size="small" color={colors.textPrimary} />
            </View>
          ) : null}
          {item.state === 'attached' ? (
            <View style={styles.evidenceStateBadge}>
              <AppIcon name="checkmark" size="micro" color="textInverse" decorative />
            </View>
          ) : null}
          {item.state === 'attached' ? (
            <Pressable
              style={styles.evidenceRemoveBtn}
              onPress={() => onRemove?.(item.id)}
              hitSlop={HitSlop.around(IconSize.lg)}
              accessibilityRole="button"
              accessibilityLabel={t('accessibility.removeEvidencePhoto', { index: i + 1 })}
            >
              <AppIcon name="close-circle" size="lg" color="dangerText" decorative />
            </Pressable>
          ) : null}
        </View>
      ))}
    </View>
  );
}
