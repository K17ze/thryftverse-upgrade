import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { auctionPricePrefixKey, type AuctionPriceStanding } from '../../../../packages/domain/auctionStatus';
import { Space } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2, TABULAR_NUMERAL_FRAGMENT, type TabularTextStyle } from '../../theme/typography.v2';

export type ValueState = 'current' | 'starting' | 'final';
type ValueScale = 'featured' | 'supporting' | 'compact';

/**
 * Which visual role a price standing takes in this lockup.
 *
 * A lot nobody bid on gets the opening treatment, not the final one: the number on the card is
 * the opening ask, and calling it "Final £30" would describe a sale that never happened. That
 * decision belongs to the price standing, which every surface already resolves, and not to
 * whichever card got there first.
 */
export function valueStateForStanding(standing: AuctionPriceStanding): ValueState {
  if (standing === 'final') return 'final';
  if (standing === 'current') return 'current';
  return 'starting';
}

interface Props {
  /** 1ZE primary value text (e.g. "24.60 1ZE") */
  primaryText: string;
  /** Local currency equivalent (e.g. "£123.00") */
  equivalentText?: string | null;
  /** Which value state — controls prefix label */
  state?: ValueState;
  /** Which visual scale — controls font sizes */
  scale?: ValueScale;
  /** Ink for content drawn over a media scrim. The scrim is dark in both
   *  themes, so surface ink would render dark-on-dark in light mode. */
  tone?: 'surface' | 'onMedia';
}

// RN's TextStyle omits fontFeatureSettings; the shared TabularTextStyle fragment
// carries both tabular forms and is spread at the call site, never inside
// StyleSheet.create. This lockup used to keep a private copy of the pair — it now
// reads the one token (wave 90), so the feature string cannot drift here.
const TABULAR_MONEY: TabularTextStyle = TABULAR_NUMERAL_FRAGMENT;

export function AuctionValueLockup({
  primaryText,
  equivalentText,
  state = 'current',
  scale = 'featured',
  tone = 'surface',
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  /* The qualifier beside an amount is the same claim the price label makes, so it comes from
   * the same vocabulary — which standing the price is at. A running lot needs no word beside
   * its number: its countdown says what the number is doing. The space belongs to the layout,
   * not to the copy. */
  const prefixKey = auctionPricePrefixKey(state);
  const prefix = prefixKey === null ? '' : `${t(`auction.${prefixKey}`)} `;
  const roles = SCALE_ROLES[scale];
  const ink = tone === 'onMedia'
    ? { primary: colors.scrimTextPrimary, secondary: colors.scrimTextSecondary, muted: colors.scrimTextTertiary }
    : { primary: colors.textPrimary, secondary: colors.textSecondary, muted: colors.textMuted };

  return (
    <View
      style={styles.container}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${prefix}${primaryText}${equivalentText ? `, ${equivalentText}` : ''}`}
    >
      {/* Monetary figures never clamp below the financial ceiling — at 200%
          text scale an exact value wraps to a second line rather than
          silently truncating; the ceiling bounds the growth, it does not
          truncate. The nested prefix and the fiat equivalent restate the
          ceiling because a nested <Text> does not inherit the parent's
          maxFontSizeMultiplier. */}
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
        style={[
          TABULAR_MONEY,
          {
            color: ink.primary,
            fontSize: roles.ize.size,
            lineHeight: roles.ize.lineHeight,
            letterSpacing: roles.ize.letterSpacing,
            fontFamily: roles.ize.fontFamily,
          },
        ]}
      >
        {prefix && (
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
            style={{
              color: ink.secondary,
              fontSize: roles.prefix.size,
              lineHeight: roles.prefix.lineHeight,
              letterSpacing: roles.prefix.letterSpacing,
              fontFamily: roles.prefix.fontFamily,
            }}
          >
            {prefix}
          </Text>
        )}
        {primaryText}
      </Text>
      {equivalentText && (
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
          style={[
            TABULAR_MONEY,
            {
              color: ink.muted,
              fontSize: roles.local.size,
              lineHeight: roles.local.lineHeight,
              letterSpacing: roles.local.letterSpacing,
              fontFamily: roles.local.fontFamily,
            },
          ]}
        >
          {equivalentText}
        </Text>
      )}
    </View>
  );
}

/* Roles, not sizes (2026-11-05 adoption). This lockup used to hand-paint its
 * own ladder (28/17/15 with a 10–11px prefix and per-px negative tracking) —
 * off-rung sizes the published scale has named roles for, and the exact
 * "tracking as a px guess" pattern the letter-spacing census closed. Each
 * scale now spells the money in the roles the scale documents:
 *   featured → priceHero (28, display-tight leading) with a numericMeta fiat
 *     equivalent, exactly the money/secondary pairing the PDP identity uses;
 *   supporting/compact → priceGrid (15) — the Depop Body5 grammar the scale
 *     registers for two-column tiles ("price = bold, one step up — not a
 *     display") — with meta (12, the published floor) for the prefix and a
 *     numericMeta figure for the fiat line. The old 10/11px text sat under
 *     the floor; tracking comes from the em curve each role carries. */
const SCALE_ROLES: Record<
  ValueScale,
  { ize: typeof TypographyV2.priceHero; local: typeof TypographyV2.numericMeta; prefix: typeof TypographyV2.meta }
> = {
  featured: { ize: TypographyV2.priceHero, local: TypographyV2.numericMeta, prefix: TypographyV2.meta },
  supporting: { ize: TypographyV2.priceGrid, local: TypographyV2.numericMeta, prefix: TypographyV2.meta },
  compact: { ize: TypographyV2.priceGrid, local: TypographyV2.numericMeta, prefix: TypographyV2.meta },
};

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: {
    gap: Space.xxs,
  },
  // Tabular figures ride TABULAR_MONEY at the call site: RN's StyleSheet
  // types cannot carry fontFeatureSettings, so no dead style keys live here.
});
