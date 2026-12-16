import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Space } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';

interface UtilityItem {
  label: string;
  value?: string;
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
}

/**
 * Storefront utility entries — one quiet middot-separated text row.
 *
 * The seller's commerce destinations (Seller Hub, Auctions, Co-own) live
 * here, but they are utility chrome on a wardrobe-first surface, not
 * merchandise. The previous tile band drew three equal-weight boxes with
 * icons and stacked labels between the identity hero and the closet —
 * equal-weight containers are the assembled-surface tell, and the band
 * pushed the seller's own inventory ~60pt below the fold.
 *
 * The row now uses the grammar this design system already publishes for
 * compact metadata (Design.md asset-dossier-ribbon): fragments are
 * middot-separated text, not pills or tiles. Every destination keeps its
 * own 44pt press target and accessible label; a real count (Co-own
 * assets) stays as a quiet suffix and is composed into the label for
 * screen readers. No icons, no containers, no colour coding — the row
 * recedes in the squint test and the wardrobe owns the first viewport.
 */
export function ProfileUtilityRail({ items }: { items: UtilityItem[] }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  if (items.length === 0) return null;

  return (
    <View style={styles.row}>
      {items.map((item, index) => (
        <React.Fragment key={item.label}>
          {index > 0 ? (
            <Text style={styles.dot} accessible={false}>·</Text>
          ) : null}
          <AnimatedPressable
            style={styles.link}
            onPress={item.onPress}
            activeOpacity={0.6}
            accessibilityRole="button"
            accessibilityLabel={
              item.value
                ? `${item.accessibilityLabel}, ${item.value}`
                : item.accessibilityLabel
            }
            accessibilityHint={item.accessibilityHint}
          >
            {/* The rail is utility chrome by design — it recedes in the
                squint test — so its links take the utility ceiling, the
                same rung the metadata they sit beside carries. */}
            <Text style={styles.linkText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {item.value ? `${item.label} ${item.value}` : item.label}
            </Text>
          </AnimatedPressable>
        </React.Fragment>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      paddingHorizontal: Space.md,
    },
    // Each link declares the 44pt inline-control floor as its own box —
    // the same closure ProfileHero's seam stats use — so the quiet text
    // never becomes a sub-target. The row itself adds no chrome.
    link: {
      minHeight: Control.hit,
      justifyContent: 'center',
    },
    linkText: {
      color: colors.textSecondary,
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
    dot: {
      color: colors.textMuted,
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      marginHorizontal: Space.sm,
    },
  });
}