import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Control, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface SellProgressBannerProps {
  /** False while the form is untouched — eBay shows no progress banner
   *  on an empty composer, so this hides entirely until the seller has
   *  authored something (media, title or price). */
  visible: boolean;
  /** completeness.canActivate — the third "more buyers can find your
   *  item" state. */
  ready: boolean;
  /** The shared "Missing: title, price" completeness label (F1's
   *  completenessLabel) — rendered under the partial-state headline. */
  missingLabel: string;
  /** First-listing nudge — sellerTrust.completedSales === 0 (new sellers
   *  get the "your first listing" encouragement line). */
  showSellerNudge: boolean;
  /** Jumps to the first required field still missing from this draft. */
  onPressMissing?: () => void;
}

/**
 * Sell-progress banner — the form's three-state completeness summary:
 *   empty   → hidden (no banner on a blank form)
 *   partial → "Improve your chances of selling" + the missing-field line
 *   ready   → "Now more buyers can find your item"
 * Mounted directly under the media section (the old indicator was buried
 * at the form bottom — R5#1). The seller-trust nudge rides under the
 * banner for first-time sellers only.
 */
export function SellProgressBanner({
  visible,
  ready,
  missingLabel,
  showSellerNudge,
  onPressMissing,
}: SellProgressBannerProps) {
  const { colors } = useAppTheme();
  const { t: tSell } = useAppTranslation('sell');

  if (!visible) return null;

  return (
    <View testID="sell-progress-banner" style={styles.wrap}>
      <View style={styles.row}>
        <AppIcon
          name={ready ? 'checkmark-circle' : 'trending-up'}
          size={IconSize.sm}
          color={ready ? 'successText' : 'textSecondary'}
          opticalCenter
          accessible={false}
        />
        <View style={styles.textWrap}>
          <Text style={[styles.headline, { color: ready ? colors.successText : colors.textPrimary }]}>
            {ready ? tSell('progress.ready') : tSell('progress.improve')}
          </Text>
          {!ready && missingLabel ? (
            onPressMissing ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={missingLabel}
                accessibilityHint={tSell('progress.jumpToMissing')}
                onPress={onPressMissing}
                style={({ pressed }) => [styles.missingAction, pressed && styles.pressed]}
              >
                <Text style={[styles.subline, { color: colors.textMuted, flex: 1 }]} numberOfLines={2}>
                  {missingLabel}
                </Text>
                <AppIcon name="chevron-forward" size={IconSize.xs} color="textMuted" opticalCenter accessible={false} />
              </Pressable>
            ) : (
              <Text style={[styles.subline, { color: colors.textMuted }]} numberOfLines={2}>
                {missingLabel}
              </Text>
            )
          ) : null}
        </View>
      </View>

      {showSellerNudge ? (
        <View style={styles.row}>
          <AppIcon
            name="bulb-outline"
            size={IconSize.sm}
            color="textMuted"
            opticalCenter
            accessible={false}
          />
          <Text style={[styles.subline, { color: colors.textMuted, flex: 1 }]}>
            {tSell('progress.firstListingNudge')}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: Space.sm,
    marginBottom: Space.xs,
    gap: Space.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.md,
  },
  textWrap: {
    flex: 1,
    gap: Space.xxs,
  },
  missingAction: {
    // Jump-to-missing is a primary navigation action in the composer, so it
    // earns the full 48pt row box rather than borrowing the 44pt floor.
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  pressed: {
    opacity: 0.72,
  },
  headline: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  subline: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
});
