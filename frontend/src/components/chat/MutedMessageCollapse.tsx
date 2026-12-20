import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';

interface MutedMessageCollapseProps {
  /** Cluster spacing the collapsed row inherits — it occupies the same slot
   *  the bubble would, so the thread rhythm stays intact. */
  spacingTop: number;
  marginBottom: number;
  /** One-shot reveal. The parent drops the collapse on its next render and
   *  the real bubble takes this row's place; the reveal is session-local and
   *  never persists — nothing here claims the message was un-muted. */
  onReveal: () => void;
}

/**
 * MutedMessageCollapse — the receiver-side fold for a message that hits one
 * of the viewer's muted words (wave 98). The sender's message is real and
 * untouched; the RECEIVER chose to mute, so the content is hidden behind an
 * honest tap-to-show row instead of the bubble. The sender's existence stays
 * visible — this is a content decision, never an identity one.
 *
 * Visual language: the tombstone row the deleted-message state already uses
 * (muted fill, hairline border, meta type) — a hidden message and a deleted
 * one are both "content not shown", and the thread should read them with one
 * grammar. The "Show" affordance is brand text inside the same row, not a
 * second control: one tap target, one meaning.
 */
export function MutedMessageCollapse({
  spacingTop,
  marginBottom,
  onReveal,
}: MutedMessageCollapseProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <AnimatedPressable
      onPress={onReveal}
      activeOpacity={0.7}
      scaleValue={0.985}
      accessibilityRole="button"
      accessibilityLabel={t('mutedWords.collapseA11y')}
      style={[styles.row, { marginTop: spacingTop, marginBottom }]}
    >
      <AppIcon name="eyeOff" size="xs" color="textMuted" accessible={false} />
      <Text style={styles.hiddenText}>{t('mutedWords.messageHidden')}</Text>
      <Text style={styles.showText}>{t('mutedWords.show')}</Text>
    </AnimatedPressable>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    // Tombstone shell (ChatMessageItem's deleted-row grammar): the same fill,
    // hairline and radius a deleted message carries, sized to its own text.
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: Space.xs,
      maxWidth: '78%',
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm - 1,
      borderRadius: Radius.chat,
      borderBottomLeftRadius: Radius.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
    },
    hiddenText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      fontStyle: 'italic',
    },
    showText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.brand,
    },
  });