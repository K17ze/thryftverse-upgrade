import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { PriceInput } from '../ui/PriceInput';
import { CURRENCIES } from '../../constants/currencies';
import { SellHairline } from './SellFieldChrome';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';

const OFFERING_WINDOWS = [24, 48, 72, 168] as const;

interface SellCoOwnFieldsSectionProps {
  /** Total valuation — same `price` slot as sell_now, relabeled. */
  price: string;
  onChangePrice: (text: string) => void;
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
  const themed = useSellFormThemedStyles();
  const { t } = useAppTranslation('listing');
  // The valuation slot shares sell-now's `price` semantics — GBP on the
  // wire — while the per-share price prefills CreateCoOwn as a
  // display-denominated amount (`unitPriceDisplay`). The per-share helper
  // divides the GBP valuation, so it names GBP too.
  const gbpSymbol = CURRENCIES.GBP.symbol;
  return (
    <>
      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('create.totalValuation')}</Text>
        <PriceInput
          variant="field"
          currencyCode="GBP"
          value={price}
          onChangeText={onChangePrice}
          placeholder="0"
          maxLength={8}
          accessibilityLabel={t('create.totalValuation')}
        />
        {errors.price ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.price}</Text> : null}
        <SellHairline />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('create.shareCount')}</Text>
        <TextInput
          style={[styles.fieldInput, themed.fieldInput]}
          placeholder="20"
          placeholderTextColor={colors.textMuted}
          keyboardType="number-pad"
          value={shareCountInput}
          onChangeText={onShareCountChange}
          accessibilityLabel={t('create.shareCount')}
        />
        <Text style={[styles.fieldHelper, themed.fieldHelper]}>{t('create.maxShares')}</Text>
        {errors.shareCount ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.shareCount}</Text> : null}
        <SellHairline />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('create.sharePrice', { code: currencyCode })}</Text>
        {/* Display-denominated — prefills CreateCoOwn's `unitPriceDisplay`,
            which converts display→GBP at issuance. */}
        <PriceInput
          variant="field"
          value={sharePriceInput}
          onChangeText={onSharePriceChange}
          placeholder="0.00"
          maxLength={8}
          accessibilityLabel={t('create.sharePrice', { code: currencyCode })}
        />
        {errors.sharePrice ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.sharePrice}</Text> : null}
        {Number(price) > 0 && Number(shareCountInput) > 0 ? (
          <Text style={[styles.fieldHelper, themed.fieldHelper]}>
            {t('create.perShare', { amount: `${gbpSymbol}${(Number(price) / Number(shareCountInput)).toFixed(2)}` })}
          </Text>
        ) : null}
        <SellHairline />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('create.offeringWindow')}</Text>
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
