/**
 * LutImportRow — shared "Import LUT" affordance + applied-LUT status for
 * the poster and look effects surfaces.
 *
 * Deliberately not a navigation row: tapping runs the pick→parse→apply
 * flow in place (no chevron — it doesn't open anything), and a separate
 * quiet status line reports the applied lattice with its own remove
 * target. Hit targets stay ≥ Control.hit while the visible chrome stays
 * small, matching the curves-back grammar.
 */
import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import { IconSize } from '../../../theme/iconTokens';
import { Control, FontFamily, FontSize, PressScale, Space } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export interface LutImportRowProps {
  /** Lattice size of the applied LUT (`size` of the persisted node); null = none. */
  appliedSize: number | null;
  /** Runs pick → read → parse → apply. Resolves when the flow settles —
   *  errors are surfaced by the caller (toast), this row only tracks busy. */
  onImport: () => Promise<void>;
  onRemove: () => void;
  /** Resolved row chrome — the surface's own `aiEffectsBtn` grammar with
   *  theme colors already applied. */
  rowStyle: StyleProp<ViewStyle>;
  labelStyle: StyleProp<TextStyle>;
}

export function LutImportRow({ appliedSize, onImport, onRemove, rowStyle, labelStyle }: LutImportRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const [busy, setBusy] = useState(false);

  const handleImport = useCallback(() => {
    if (busy) return;
    haptic.medium();
    setBusy(true);
    void onImport()
      // Surfaces own error reporting (toast); a rejection here would
      // otherwise surface as an unhandled promise rejection.
      .catch(() => {})
      .finally(() => setBusy(false));
  }, [busy, onImport, haptic]);

  const handleRemove = useCallback(() => {
    haptic.medium();
    onRemove();
  }, [onRemove, haptic]);

  return (
    <View>
      <AnimatedPressable
        onPress={handleImport}
        disabled={busy}
        style={rowStyle}
        accessibilityRole="button"
        accessibilityLabel={t('effects.lut.entry')}
        accessibilityHint={t('effects.lut.entryHint')}
        accessibilityState={{ disabled: busy, busy }}
        scaleValue={0.97}
      >
        <CreatorGlyph name="palette" size={IconSize.sm} color={colors.textPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
        <Text style={labelStyle} numberOfLines={1}>
          {busy ? t('effects.lut.importing') : t('effects.lut.entry')}
        </Text>
      </AnimatedPressable>

      {appliedSize != null && (
        <View style={styles.appliedRow}>
          <AppIcon name="color-filter-outline" size={IconSize.xs} color="textMuted" decorative />
          <Text style={[styles.appliedText, { color: colors.textSecondary }]} numberOfLines={1}>
            {t('effects.lut.appliedRow', { size: appliedSize })}
          </Text>
          <AnimatedPressable
            onPress={handleRemove}
            style={styles.removeBtn}
            accessibilityRole="button"
            accessibilityLabel={t('effects.lut.remove')}
            accessibilityHint={t('effects.lut.removeHint')}
            scaleValue={PressScale.icon}
          >
            <AppIcon concept="close" size={IconSize.xs} color="textMuted" decorative />
          </AnimatedPressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  appliedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xxs,
    // The status strip is a row in the same list grammar as the import row
    // above it, so it takes the published row box rather than the floor.
    minHeight: Control.row,
    marginTop: Space.xxs,
  },
  appliedText: {
    flex: 1,
    fontSize: FontSize.caption,
    fontFamily: FontFamily.regular,
  },
  removeBtn: {
    // Square glyph-only target at the row box — exceeds the 44 floor, and
    // the chrome stays a small glyph because the button draws no container.
    minWidth: Control.row,
    minHeight: Control.row,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -Space.xs,
  },
});
