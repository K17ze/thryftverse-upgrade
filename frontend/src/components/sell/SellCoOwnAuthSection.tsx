import React from 'react';
import { View, Text, Image, type LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { HitSlop } from '../../theme/designTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { t } from '../../i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';

/** Evidence-photo cap — the row keeps the original two-slot contract. */
export const SELL_AUTH_PHOTO_MAX = 2;

interface SellCoOwnAuthSectionProps {
  authPhotos: string[];
  onRemovePhoto: (index: number) => void;
  /** Dedicated auth-evidence pick — appends to `authPhotos` (NOT the
   *  listing media list; the old wiring called the listing-photo picker
   *  and the button lied about what it added — E3 co-own defect). */
  onAddPhoto: () => void;
  error?: string;
  onSectionLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * Co-own authentication media — proof-of-authenticity evidence photos,
 * gated at two slots. Rendered only in co_own mode (screen gates).
 */
export function SellCoOwnAuthSection({
  authPhotos,
  onRemovePhoto,
  onAddPhoto,
  error,
  onSectionLayout,
}: SellCoOwnAuthSectionProps) {
  const { colors } = useAppTheme();
  const themed = useSellFormThemedStyles();
  const { t: tSell } = useAppTranslation('sell');
  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout}>
      <Text style={[styles.sectionHeading, themed.sectionHeading]}>{t('listing.create.authPhotos')}</Text>
      <Text style={[styles.fieldHelper, themed.fieldHelper]}>{t('listing.create.authPhotosHelper')}</Text>
      {error ? <Text style={[styles.fieldError, themed.fieldError]}>{error}</Text> : null}
      <View style={styles.authPhotoRow}>
        {authPhotos.map((uri, i) => (
          <View key={`auth_${i}_${uri}`} style={[styles.authThumb, themed.authThumb]}>
            <Image
              source={{ uri }}
              style={styles.authThumbImage}
              resizeMode="cover"
              accessibilityLabel={tSell('authPhotos.photoA11y', { index: i + 1 })}
            />
            <AnimatedPressable
              style={[styles.authThumbRemove, { backgroundColor: colors.background }]}
              scaleValue={0.98}
              hapticFeedback="light"
              onPress={() => onRemovePhoto(i)}
              hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={tSell('authPhotos.remove')}
            >
              <AppIcon name="close-circle" size={IconSize.lg} color="textPrimary" opticalCenter accessible={false} />
            </AnimatedPressable>
          </View>
        ))}
        {authPhotos.length < SELL_AUTH_PHOTO_MAX ? (
          <AnimatedPressable
            style={[styles.authAddBtn, themed.authAddBtn]}
            scaleValue={0.98}
            hapticFeedback="light"
            onPress={onAddPhoto}
            accessibilityRole="button"
            accessibilityLabel={tSell('authPhotos.add')}
            accessibilityHint={tSell('authPhotos.addHint')}
          >
            <AppIcon name="add" size={IconSize.lg} color="textMuted" opticalCenter accessible={false} />
          </AnimatedPressable>
        ) : null}
      </View>
    </View>
  );
}
