import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { makeOfferScreenStyles as styles } from './makeOfferScreenStyles';

export interface MakeOfferItemSummaryProps {
  title: string;
  price: number;
  itemImageUri: string | undefined;
  onMessageSeller: () => void;
}

/** Item summary row + quiet "Message seller" action for MakeOfferScreen.
 *  Flat canvas, no card — image, title, listed price, inline action. */
export function MakeOfferItemSummary({
  title,
  price,
  itemImageUri,
  onMessageSeller,
}: MakeOfferItemSummaryProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const { formatFromFiat } = useFormattedPrice();

  return (
    <>
      {/* ── Item summary ──
          Compact, flat, no card. Image + title + listed price + message
          action. Per AGENTS.md surface budget: flat canvas, no cards. */}
      <View style={styles.itemSummary}>
        <View style={[styles.itemThumb, { backgroundColor: colors.surfaceAlt }]}>
          {itemImageUri ? (
            <CachedImage
              uri={itemImageUri}
              style={styles.itemThumbImage}
              contentFit="cover"
            />
          ) : (
            <AppIcon name="shirt-outline" size="lg" color="textMuted" accessible={false} />
          )}
        </View>
        <View style={styles.itemInfo}>
          <Text
            style={[styles.itemTitle, { color: colors.textPrimary }]}
            numberOfLines={2}
          >
            {title}
          </Text>
          <Text style={[styles.itemListingPrice, { color: colors.textSecondary }]}>
            {t('offers:make.item.listedAt', { amount: formatFromFiat(price, 'GBP') })}
          </Text>
        </View>
      </View>

      {/* ── Message seller action ──
          Inline quiet action, not a bordered chip. Per Design.md:
          quiet controls are transparent, no decorative chrome. */}
      <View>
      <Pressable
        style={styles.messageAction}
        onPress={onMessageSeller}
        accessibilityRole="button"
        accessibilityLabel={t('offers:make.a11y.messageSeller')}
        accessibilityHint={t('offers:make.a11y.opensChatSeller')}
      >
        <AppIcon name="chatbubble-ellipses-outline" size="md" color="textSecondary" accessible={false} />
        <Text style={[styles.messageActionText, { color: colors.textSecondary }]}>
          {t('offers:make.action.messageSeller')}
        </Text>
        <AppIcon name="chevron-forward" size="sm" color="textMuted" accessible={false} />
      </Pressable>
      </View>
    </>
  );
}
