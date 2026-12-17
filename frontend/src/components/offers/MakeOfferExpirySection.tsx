import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { makeOfferScreenStyles as styles } from './makeOfferScreenStyles';
import { HitSlop } from '../../theme/designTokens'
import { IconSize } from '../../theme/iconTokens';

export interface MakeOfferExpirySectionProps {
  expiryHours: number;
  onSelect: (hours: number) => void;
  /** True when the listing's own seller is composing (a private offer from
   *  their chat with the buyer) — the hint then names who responds ("they
   *  have {{hours}} hours") instead of "the seller", which would describe
   *  the reader themself. */
  authorIsSeller?: boolean;
}

/** Offer expiry selector for MakeOfferScreen: clean chip selector with
 *  selection state — selected uses brand fill, unselected uses
 *  surfaceAlt. */
export function MakeOfferExpirySection({
  expiryHours,
  onSelect,
  authorIsSeller = false,
}: MakeOfferExpirySectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const expiryOptions = [24, 48, 72];

  return (
    /* ── Offer expiry ──
       Clean chip selector with selection state. Per Design.md:
       selected state uses brand fill, unselected uses surfaceAlt. */
    <View>
    <View style={styles.expirySection}>
      <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
        {t('offers:make.expiry.validFor')}
      </Text>
      <View style={styles.expiryRow}>
        {expiryOptions.map((hours) => {
          const isActive = expiryHours === hours;
          return (
            <Pressable
              key={hours}
              style={[
                styles.expiryChip,
                { backgroundColor: isActive ? colors.brand : colors.surfaceAlt,
                  borderColor: isActive ? colors.brand : colors.borderSubtle },
              ]}
              onPress={() => onSelect(hours)}
              hitSlop={HitSlop.around(IconSize.compact)}
              accessibilityRole="button"
              accessibilityLabel={t('offers:make.a11y.offerValidFor', { hours })}
              accessibilityState={{ selected: isActive }}
            >
              <Text style={[
                styles.expiryChipText,
                { color: isActive ? colors.textInverse : colors.textSecondary },
              ]}>
                {hours}h
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.expiryHint, { color: colors.textMuted }]}>
        {t(authorIsSeller ? 'offers:make.expiry.hintSeller' : 'offers:make.expiry.hint', { hours: expiryHours })}
      </Text>
    </View>
    </View>
  );
}
