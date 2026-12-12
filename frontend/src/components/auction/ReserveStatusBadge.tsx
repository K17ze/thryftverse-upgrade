import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { auctionCopyKey } from '../../utils/auctionCopyResolution';
import { type ReserveStatus } from '../../utils/auctionDetailLogic';

/**
 * The reserve posture as a status mark, on the surface where a bid is being placed.
 *
 * `hidden` is not a posture, it is the absence of one: a lot with no reserve shows nothing, and the
 * app never says "no reserve" to a bidder because the seller's floor was never their fact to learn.
 *
 * Both words come from the copy catalogue. `presentation.state.reserveNotMet` is the entry the auction
 * status vocabulary already resolves for the same claim and the same words the bidder's own bid ledger
 * now carries; its pair sits beside it. A component that spells the phrase out is invisible to every
 * translation, and it is free to drift from the row that states the same fact about the same lot.
 */
export function ReserveStatusBadge({ status }: { status: ReserveStatus }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  if (status === 'hidden') return null;

  const isMet = status === 'met';
  const label = t(auctionCopyKey(
    isMet ? 'presentation.state.reserveMet' : 'presentation.state.reserveNotMet',
  ));
  const iconName = isMet ? 'checkmark-circle-outline' : 'alert-circle-outline';
  const color = isMet ? colors.successText : colors.warningText;
  const surface = isMet
    ? { backgroundColor: colors.successSubtle, borderColor: colors.successBorder }
    : { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder };

  return (
    <View
      style={styles.wrapper}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
    >
      <View
        style={[
          styles.pill,
          surface,
        ]}
      >
        <AppIcon name={iconName} size={IconSize.xs} color={color} decorative />
        <Text style={[styles.label, { color }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: Space.xs,
    alignSelf: 'flex-start' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: Space.xs,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxsXs },
  label: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing } });
