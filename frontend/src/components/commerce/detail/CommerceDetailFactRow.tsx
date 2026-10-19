import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Control, Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { IconSize, type IconConcept } from '../../../theme/iconTokens';

/**
 * Fact row — a sentence the detail screen states with a leading glyph.
 *
 * This is the non-interactive sibling of `CommerceDetailDisclosureRow`. The two
 * are one grammar: a leading glyph, a sentence, and — only when the fact has a
 * destination — a press. eBay builds its detail and checkout screens the same
 * way out of one named component pair (`xo_uxcomp_loadable_icon_and_text` and
 * `xo_uxcomp_selectable_icon_and_text`, plus `vi_pages_icon_and_text_with_action`
 * on the item page): the tappable variant is the same drawing with a press
 * attached, not a second drawing. `.flagship/oct13-rea/ebay-layout-inventory.txt`.
 *
 * Before this existed, every fact row was drawn at its call site. The measured
 * result on the surfaces this file now owns: the same warning sentence on the
 * Co-Own overview written twice in one component — once as a `Pressable`, once
 * as a `View` — with two hand-written `warning-outline` glyphs at 14pt beside
 * it, and the auction escrow fact drawn a third time with its own styles and a
 * 16pt glyph. Three renderings of one primitive, three sizes.
 *
 * The row is flat: a hairline top edge, the page's own background, and no card.
 * It declares `Control.row` as its box, so a press needs no gesture inset — a
 * `hitSlop` on a row that already states its height only widens the box a
 * neighbour collides with.
 */
export interface CommerceDetailFactRowProps {
  /** The concept that names the glyph, when a concept names it. Preferred. */
  concept?: IconConcept;
  /** A glyph the concept registry does not cover — `shield-checkmark-outline`
   *  is the escrow mark, which is not the same claim as `shield` or
   *  `shieldCheck`. Naming it here keeps the exception explicit instead of
   *  silently borrowing a metaphor that means something else. */
  name?: string;
  text: string;
  /** How the sentence is voiced. 'quiet' is the default: a fact, not an alert. */
  tone?: 'quiet' | 'warning' | 'danger';
  /** When present the row is a button, and its label states the destination. */
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

export function CommerceDetailFactRow({
  concept,
  name,
  text,
  tone = 'quiet',
  onPress,
  accessibilityLabel,
  accessibilityHint }: CommerceDetailFactRowProps) {
  const { colors } = useAppTheme();
  // 'quiet' is not the dimmest text on the page. A fact a person has to act
  // on — what protection exists, what the money at risk could do — is set at
  // the same strength as the rest of the section's body copy, because the way
  // a dimmed risk statement gets missed is by being dimmed. The Co-Own risk
  // line was textMuted and the auction escrow row was textSecondary, two
  // strengths for one kind of statement; this publishes one.
  const toneColor = tone === 'danger' ? colors.dangerText : tone === 'warning' ? colors.warningText : colors.textSecondary;

  const body = (
    <>
      <AppIcon concept={concept} name={name} size={IconSize.sm} color={toneColor} decorative />
      <Text style={[styles.text, { color: toneColor }]} maxFontSizeMultiplier={1.4} accessibilityRole={onPress ? undefined : 'text'}>
        {text}
      </Text>
    </>
  );

  if (!onPress) {
    return (
      <View style={[styles.row, { borderTopColor: colors.borderSubtle }]}>
        {body}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, { borderTopColor: colors.borderSubtle }, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? text}
      accessibilityHint={accessibilityHint}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row,
  },
  pressed: { opacity: 0.7 },
  text: {
    flex: 1,
    minWidth: 0,
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
  },
});
