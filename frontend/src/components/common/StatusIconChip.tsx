import React from 'react';
import { View, StyleSheet } from 'react-native';
import { AppIcon } from './AppIcon';
import { AppGlyph, type AppGlyphName } from './AppGlyph';
import { withAlpha } from '../../utils/color';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import type { IoniconsGlyphName, IconSizeKey } from '../../theme/iconTokens';

// ---------------------------------------------------------------------------
// StatusIconChip — the shared status-disc primitive.
//
// An accent glyph on a tinted circular disc: the Depop/eBay selling-grammar
// atom (eBay FeedbackRatingIcon = tinted disc + contrast glyph; Depop =
// coloured disc + white glyph) and Pinterest Gestalt's icon-on-shape. The
// disc is 40pt — the same silhouette the social avatar draws — tinted at
// ~14% of the SAME accent the glyph carries, so every status family keeps
// its own hue and the tint tracks the theme automatically (callers resolve
// `accentColor` per theme; nothing here is a hardcoded rgba).
//
// Promoted out of NotificationRowBase (where it was born as the
// notification category badge) so wallet/orders/trade/commerce status
// surfaces — ledger rows, order status banners, state rows — share the one
// disc grammar instead of each drawing its own 28–100pt one-off.
//
// The glyph is decorative by default: the row/banner's own
// accessibilityLabel carries the meaning. Pass `chip={false}` for the
// legacy bare-glyph treatment.
// ---------------------------------------------------------------------------

/** Alpha of the accent colour used for the chip disc — the ~12–16% band the
 *  reference grammar tints at; 0.14 sits in its middle. */
export const STATUS_ICON_CHIP_ALPHA = 0.14;

export interface StatusIconChipProps {
  /** Glyph rendered at the centre of the disc (semantic or Ionicons name —
   *  forwarded to AppIcon's `name`). */
  icon: IoniconsGlyphName;
  glyph?: AppGlyphName;
  /** Resolved accent colour — glyph colour AND the source of the disc tint.
   *  Pass a resolved `colors.*` value, not a theme key: the tint is derived
   *  from it via withAlpha, which only understands #rrggbb. */
  accentColor: string;
  /** Glyph optical size. Defaults to 'lg' (24pt) — the notification row
   *  grammar's glyph:disc ratio (~0.6, matching eBay's 16/24 = 2:3). */
  size?: IconSizeKey;
  /** Render the glyph on the tinted status disc. Defaults to true —
   *  `false` restores the bare glyph for a call site that still needs it. */
  chip?: boolean;
  /** The glyph carries no meaning on its own — the surrounding row/banner
   *  owns the label. Defaults to true; only pass false when the chip itself
   *  is the status and the parent cannot announce it. */
  decorative?: boolean;
}

export function StatusIconChip({
  icon,
  glyph,
  accentColor,
  size = 'lg',
  chip = true,
  decorative = true }: StatusIconChipProps) {
  const { colors } = useAppTheme();
  const mark = glyph
    ? <AppGlyph name={glyph} size={size} color={accentColor} decorative={decorative} />
    : <AppIcon name={icon} size={size} color={accentColor} decorative={decorative} />;
  if (!chip) return mark;
  // ~14% alpha of the accent itself. `withAlpha` only understands #rrggbb and
  // returns anything else unchanged — a disc in the glyph's own colour would
  // swallow it, so non-hex input falls back to a neutral surface tint.
  const tinted = withAlpha(accentColor, STATUS_ICON_CHIP_ALPHA);
  const chipColor = tinted === accentColor ? colors.surfaceAlt : tinted;
  return (
    <View style={[styles.chip, { backgroundColor: chipColor }]}>
      {mark}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    // 40px — the same silhouette the social avatar draws (SocialNotificationRow
    // `avatar`), so leading status visuals share one geometry across surfaces.
    width: Space.xlXxl,
    height: Space.xlXxl,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' } });
