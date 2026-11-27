import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2, TABULAR_FIGURE_FEATURES, type TabularTextStyle } from '../../theme/typography.v2';

type ValueState = 'current' | 'starting' | 'final';
type ValueScale = 'featured' | 'supporting' | 'compact';

interface Props {
  /** 1ZE primary value text (e.g. "24.60 1ZE") */
  izeText: string;
  /** Local currency equivalent (e.g. "£123.00") */
  localText?: string | null;
  /** Which value state — controls prefix label */
  state?: ValueState;
  /** Which visual scale — controls font sizes */
  scale?: ValueScale;
  /** Ink for content drawn over a media scrim. The scrim is dark in both
   *  themes, so surface ink would render dark-on-dark in light mode. */
  tone?: 'surface' | 'onMedia';
}

// RN's TextStyle omits fontFeatureSettings; the declared TabularTextStyle
// carries both tabular forms and is spread at the call site, never inside
// StyleSheet.create.
const TABULAR_MONEY: TabularTextStyle = {
  fontVariant: ['tabular-nums'],
  fontFeatureSettings: TABULAR_FIGURE_FEATURES,
};

const STATE_PREFIX: Record<ValueState, string> = {
  current: '',
  starting: 'Starts at ',
  final: 'Final ',
};

export function AuctionValueLockup({
  izeText,
  localText,
  state = 'current',
  scale = 'featured',
  tone = 'surface',
}: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const prefix = STATE_PREFIX[state];
  const roles = SCALE_ROLES[scale];
  const ink = tone === 'onMedia'
    ? { primary: colors.scrimTextPrimary, secondary: colors.scrimTextSecondary, muted: colors.scrimTextTertiary }
    : { primary: colors.textPrimary, secondary: colors.textSecondary, muted: colors.textMuted };

  return (
    <View
      style={styles.container}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${prefix}${izeText}${localText ? `, ${localText}` : ''}`}
    >
      {/* Monetary figures never clamp — at 200% text scale an exact value
          wraps to a second line rather than silently truncating. */}
      <Text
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
        {izeText}
      </Text>
      {localText && (
        <Text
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
          {localText}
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
