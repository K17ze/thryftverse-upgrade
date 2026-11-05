import React, { useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { t } from '../../i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { calculatePlatformChargeGbp } from '../../utils/currencyAuthoringFlows';
import { SellHairline } from './SellFieldChrome';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';
import FeeBreakdownSheet from './FeeBreakdownSheet';

const OFFERING_WINDOWS = [24, 48, 72, 168] as const;

interface SellCoOwnFieldsSectionProps {
  /** Total valuation — same `price` slot as sell_now, relabeled. */
  price: string;
  onChangePrice: (text: string) => void;
  currencySymbol: string;
  currencyCode: string;
  shareCountInput: string;
  onShareCountChange: (text: string) => void;
  sharePriceInput: string;
  onSharePriceChange: (text: string) => void;
  offeringWindowHours: number;
  onOfferingWindowHoursChange: (hours: number) => void;
  errors: Record<string, string>;
}

/**
 * Co-own economics inside the price section: total valuation, share count,
 * share price and the offering-window pills. Extracted from the inline
 * co_own branch — sibling of AuctionFieldsSection.
 */
export function SellCoOwnFieldsSection({
  price,
  onChangePrice,
  currencySymbol,
  currencyCode,
  shareCountInput,
  onShareCountChange,
  sharePriceInput,
  onSharePriceChange,
  offeringWindowHours,
  onOfferingWindowHoursChange,
  errors,
}: SellCoOwnFieldsSectionProps) {
  const { colors } = useAppTheme();
  const { t: tSell } = useAppTranslation('sell');
  const themed = useSellFormThemedStyles();
  const [feesVisible, setFeesVisible] = useState(false);
  const numericValuation = Number(price) || 0;
  return (
    <>
      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('listing.create.totalValuation')}</Text>
        <View style={styles.priceInputRow}>
          <Text style={[styles.currencySymbol, themed.currencySymbol]}>{currencySymbol}</Text>
          <TextInput
            style={[styles.priceInput, themed.priceInput]}
            placeholder="0"
            placeholderTextColor={colors.textMuted}
            keyboardType="decimal-pad"
            value={price}
            onChangeText={onChangePrice}
            maxLength={8}
            accessibilityLabel={t('listing.create.totalValuation')}
          />
        </View>
        {errors.price ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.price}</Text> : null}
        <SellHairline />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('listing.create.shareCount')}</Text>
        <TextInput
          style={[styles.fieldInput, themed.fieldInput]}
          placeholder="20"
          placeholderTextColor={colors.textMuted}
          keyboardType="number-pad"
          value={shareCountInput}
          onChangeText={onShareCountChange}
          accessibilityLabel={t('listing.create.shareCount')}
        />
        <Text style={[styles.fieldHelper, themed.fieldHelper]}>{t('listing.create.maxShares')}</Text>
        {errors.shareCount ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.shareCount}</Text> : null}
        <SellHairline />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('listing.create.sharePrice', { code: currencyCode })}</Text>
        <View style={styles.priceInputRow}>
          <Text style={[styles.currencySymbol, themed.currencySymbol]}>{currencySymbol}</Text>
          <TextInput
            style={[styles.priceInput, themed.priceInput]}
            placeholder="0.00"
            placeholderTextColor={colors.textMuted}
            keyboardType="decimal-pad"
            value={sharePriceInput}
            onChangeText={onSharePriceChange}
            maxLength={8}
            accessibilityLabel={t('listing.create.sharePrice', { code: currencyCode })}
          />
        </View>
        {errors.sharePrice ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.sharePrice}</Text> : null}
        {Number(price) > 0 && Number(shareCountInput) > 0 ? (
          <Text style={[styles.fieldHelper, themed.fieldHelper]}>
            {t('listing.create.perShare', { amount: `${currencySymbol}${(Number(price) / Number(shareCountInput)).toFixed(2)}` })}
          </Text>
        ) : null}
        <SellHairline />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('listing.create.offeringWindow')}</Text>
        <View style={styles.toggleRow}>
          {OFFERING_WINDOWS.map((h) => {
            const active = offeringWindowHours === h;
            return (
              <AnimatedPressable
                key={h}
                style={[styles.togglePill, themed.togglePill, active && styles.togglePillActive, active && themed.togglePillActive]}
                scaleValue={0.98}
                hapticFeedback="light"
                onPress={() => onOfferingWindowHoursChange(h)}
                accessibilityRole="button"
                accessibilityLabel={`Set offering window to ${h} hours`}
              >
                <Text style={[styles.toggleText, themed.toggleText, active && styles.toggleTextActive, active && themed.toggleTextActive]}>
                  {h < 72 ? `${h}h` : `${h / 24}d`}
                </Text>
              </AnimatedPressable>
            );
          })}
        </View>
        <SellHairline />
      </View>
    </>
  );
}
