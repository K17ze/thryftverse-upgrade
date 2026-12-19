import React from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { TypographyV2 } from '../../../theme/typography.v2';

/**
 * Annotated transactional text — ONE owner for the commerce surfaces'
 * emphasis grammar (eBay 6.280 audit, wave 92 item 3).
 *
 * eBay ships its PDP price/shipping/offer lines as styled AnnotatedStrings
 * from the server: a segment list where each run carries a semantic role,
 * rendered through one primitive. This is that primitive, with the role
 * grammar the audit names (strong / muted / price) plus the struck
 * superseded-value voice the discount pair needs.
 *
 * ── The migration path, stated honestly ──
 * The backend half of this contract is QUEUED, not half-built here. The
 * listing price string is a function of the viewer's currency context —
 * the 1ZE FX bridge, the chosen display currency and display mode all
 * resolve client-side (`useFormattedPrice`, ~220 call sites) while the
 * server stores GBP numerics — so a server-emitted emphasis contract
 * cannot own the final string without per-user serialization, and the
 * shipping fact is locale copy composed client-side from shipping enums.
 * Sprawling that across the shared listing wire shape would be a wire
 * contract built halfway. Today's roles are therefore CLIENT-DERIVED from
 * real facts the surface holds (the price pair, `hasDiscount`). When a
 * server contract lands, the surface swaps client-derived segments for
 * server segments and this primitive renders both identically — the
 * segment list is the contract's shape from day one.
 *
 * Fail-closed: a segment carrying no text renders nothing; a call with no
 * renderable segments renders nothing at all. No segment is ever
 * fabricated to fill a line.
 */
export type AnnotatedRole = 'plain' | 'strong' | 'muted' | 'price' | 'strike';

export interface AnnotatedSegment {
  text: string;
  role: AnnotatedRole;
}

export interface AnnotatedTextProps {
  /** The line's runs, in reading order. Joined with a single space — the
   *  join is part of this primitive's grammar, not the caller's. */
  segments: readonly AnnotatedSegment[];
  /** The line's base voice (size/family the `plain` role inherits). */
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  accessibilityLabel?: string;
}

/**
 * The role → style map. `price` and `strike` carry the identity block's
 * transactional voice verbatim (they moved here from
 * CommerceDetailIdentity's value row so the emphasis grammar has one
 * owner); `strong` and `muted` are the within-line emphasis rungs the
 * grammar publishes for the lines that follow the server contract.
 * Canvas voice only — a media-tone identity suppresses transactional
 * values today (only the direct family shows price in identity, and the
 * direct family renders on canvas), so no media variant is needed.
 */
function roleTextStyle(role: AnnotatedRole, colors: ThemeColors): TextStyle {
  switch (role) {
    case 'strong':
      return { fontFamily: TypographyV2.bodyStrong.fontFamily };
    case 'muted':
      return { color: colors.textMuted };
    case 'price':
      // Per Design.md: the in-page product price is the primary price
      // anchor — larger than a line item (priceList 20px) but smaller
      // than a checkout total (priceLarge 28px). 22px, tabular.
      return {
        fontSize: TypographyV2.priceList.size + 2,
        lineHeight: TypographyV2.priceList.lineHeight + 3,
        fontFamily: TypographyV2.priceList.fontFamily,
        fontVariant: ['tabular-nums'],
        color: colors.textPrimary,
      };
    case 'strike':
      // The superseded value — quiet, muted, line-through. The Depop/eBay
      // discount pattern: the savings read visually without a second line.
      return {
        fontSize: TypographyV2.body.size,
        lineHeight: TypographyV2.body.lineHeight,
        fontFamily: TypographyV2.body.fontFamily,
        fontVariant: ['tabular-nums'],
        color: colors.textMuted,
        textDecorationLine: 'line-through',
      };
    case 'plain':
    default:
      return {};
  }
}

export function AnnotatedText({
  segments,
  style,
  numberOfLines,
  accessibilityLabel,
}: AnnotatedTextProps) {
  const { colors } = useAppTheme();
  const renderable = segments.filter((segment) => segment.text.length > 0);
  if (renderable.length === 0) return null;
  return (
    <Text
      style={style}
      numberOfLines={numberOfLines}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="text"
    >
      {renderable.map((segment, index) => (
        <React.Fragment key={`${segment.role}-${index}`}>
          {index > 0 ? ' ' : null}
          <Text style={roleTextStyle(segment.role, colors)}>{segment.text}</Text>
        </React.Fragment>
      ))}
    </Text>
  );
}