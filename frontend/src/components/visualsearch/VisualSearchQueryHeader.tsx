import React from 'react';
import { View, Text } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { IconSize } from '../../theme/iconTokens';
import { IconGrammar, HitSlop } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { createVisualSearchStyles } from './visualSearchStyles';
import { VisualSearchRegionCropper } from './VisualSearchRegionCropper';
import type { VisualSearchRegion } from './visualSearchTypes';

interface Props {
  imageUri: string;
  previewFailed: boolean;
  onPreviewError: () => void;
  onRemove: () => void;
  onRetake: () => void;
  onReplace: () => void;
  /** R24: the confirmed region-of-interest, or null for whole-image search.
   *  Drives the Frame action's active state and seeds the crop overlay. */
  region: VisualSearchRegion | null;
  /** Called with the confirmed region, or null when the user confirms the
   *  whole image — the hook re-runs the search with the new scope. */
  onApplyRegion: (region: VisualSearchRegion | null) => void;
}

// ── Visual-query header (photo selected) ─────────────────────────────────
// No scanline animation or corner brackets — the backend is a colour
// heuristic, not AI. A loading indicator on the thumbnail would imply
// ML analysis that isn't happening. The honest loading state is a
// progress label on the results section, not AI theatre on the photo.
// The Frame affordance opens the R24 crop overlay; a region is only sent
// when the user confirms a sub-frame crop.
function VisualSearchQueryHeaderBase({
  imageUri,
  previewFailed,
  onPreviewError,
  onRemove,
  onRetake,
  onReplace,
  region,
  onApplyRegion,
}: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createVisualSearchStyles(colors), [colors]);
  const { t } = useAppTranslation('visualSearch');
  const [cropVisible, setCropVisible] = React.useState(false);

  const handleCropConfirm = React.useCallback((next: VisualSearchRegion | null) => {
    setCropVisible(false);
    onApplyRegion(next);
  }, [onApplyRegion]);

  return (
    <View style={styles.queryHeader}>
      <View style={styles.queryThumbWrap}>
        {previewFailed ? (
          <View style={styles.queryThumb}>
            <AppIcon name="image-outline" size={IconSize.lg} color={colors.textMuted} accessible={false} />
          </View>
        ) : (
          <CachedImage
            uri={imageUri}
            style={styles.queryThumb}
            contentFit="cover"
            onError={onPreviewError}
            accessibilityLabel={t('query.imageA11y')}
            accessibilityRole="image"
          />
        )}
        <AnimatedPressable
          style={styles.queryThumbRemove}
          onPress={onRemove}
          activeOpacity={0.85}
          hitSlop={HitSlop.around(IconSize.standard)}
          accessibilityRole="button"
          accessibilityLabel={t('query.removePhoto')}
          accessibilityHint={t('query.removePhotoHint')}
        >
          <AppIcon name="close-circle" size={IconGrammar.standard} color={colors.textInverse} accessible={false} />
        </AnimatedPressable>
      </View>

      <View style={styles.queryActions}>
        <AnimatedPressable
          style={styles.queryActionBtn}
          onPress={onRetake}
          activeOpacity={0.85}
          hitSlop={HitSlop.around(IconSize.compact)}
          accessibilityRole="button"
          accessibilityLabel={t('query.retakeLabel')}
          accessibilityHint={t('query.retakeHint')}
        >
          <AppIcon name="camera-outline" size={IconSize.compact} color={colors.textPrimary} accessible={false} />
          <Text style={styles.queryActionText}>{t('query.retake')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.queryActionBtn}
          onPress={onReplace}
          activeOpacity={0.85}
          hitSlop={HitSlop.around(IconSize.compact)}
          accessibilityRole="button"
          accessibilityLabel={t('query.swapLabel')}
          accessibilityHint={t('query.swapHint')}
        >
          <AppIcon name="swap-horizontal-outline" size={IconSize.compact} color={colors.textPrimary} accessible={false} />
          <Text style={styles.queryActionText}>{t('query.swap')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.queryActionBtn}
          onPress={() => setCropVisible(true)}
          disabled={previewFailed}
          activeOpacity={0.85}
          hitSlop={HitSlop.around(IconSize.compact)}
          accessibilityRole="button"
          accessibilityLabel={t('frame.actionLabel')}
          accessibilityHint={t('frame.actionHint')}
          accessibilityState={{ selected: region !== null }}
        >
          <AppIcon
            name="crop-outline"
            size={IconSize.compact}
            color={region ? colors.brand : colors.textPrimary}
            accessible={false}
          />
          <Text style={[styles.queryActionText, region !== null && { color: colors.brand }]}>
            {t('frame.action')}
          </Text>
        </AnimatedPressable>
      </View>

      <VisualSearchRegionCropper
        visible={cropVisible}
        imageUri={imageUri}
        region={region}
        onConfirm={handleCropConfirm}
        onCancel={() => setCropVisible(false)}
      />
    </View>
  );
}

const VisualSearchQueryHeader = React.memo(VisualSearchQueryHeaderBase);
VisualSearchQueryHeader.displayName = 'VisualSearchQueryHeader';
export { VisualSearchQueryHeader };
