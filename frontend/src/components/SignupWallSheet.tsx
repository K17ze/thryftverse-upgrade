import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { BottomSheet } from './BottomSheet';
import { AppIcon } from './common/AppIcon';
import { AnimatedPressable } from './AnimatedPressable';
import { useAppTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/ThemeContext';
import { Control, DockConstants, FontFamily, LetterSpacing, Radius, Space } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import type { SignupAction } from '../hooks/useSignupWall';

/**
 * Action-specific copy for the soft signup wall. Each entry pairs a short
 * title (the action the user attempted) with a single-sentence value
 * proposition — never a hard sell. The icon is a quiet visual anchor, not
 * decoration.
 */
const ACTION_COPY: Record<
  SignupAction,
  { title: string; body: string; icon: string }
> = {
  save_item: {
    title: 'Save items',
    body: 'Create a free account to save items to your closet and revisit them anytime.',
    icon: 'bookmark-outline' },
  follow_seller: {
    title: 'Follow sellers',
    body: 'Sign up to follow your favourite sellers and see their new listings first.',
    icon: 'person-add-outline' },
  message_seller: {
    title: 'Message sellers',
    body: 'Sign up to ask sellers questions and negotiate offers.',
    icon: 'chatbubble-outline' },
  place_bid: {
    title: 'Place bids',
    body: 'Sign up to bid on auctions and win the items you love.',
    icon: 'trending-up-outline' },
  purchase: {
    title: 'Buy items',
    body: 'Sign up to purchase items securely with buyer protection on every order.',
    icon: 'cart-outline' },
  create_listing: {
    title: 'List items',
    body: 'Sign up to sell your own items and reach thousands of buyers.',
    icon: 'bag-handle-outline' } };

interface SignupWallSheetProps {
  visible: boolean;
  action: SignupAction | null;
  onDismiss: () => void;
  onSignUp: () => void;
}

/**
 * Soft signup wall — a bottom sheet that slides up when a guest user
 * attempts an account-bound action (save, follow, message, bid, buy,
 * create listing).
 *
 * Design principles (AGENTS.md §4):
 * - "Maybe later" is equally prominent to "Sign up" — never a tiny link.
 * - One sentence of value proposition, not a marketing paragraph.
 * - Uses the existing BottomSheet engine (spring entrance, reduced-motion
 *   aware, swipe-to-dismiss).
 * - No new colors or typography — existing design tokens only.
 */
export function SignupWallSheet({
  visible,
  action,
  onDismiss,
  onSignUp }: SignupWallSheetProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const copy = action ? ACTION_COPY[action] : null;

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      snapPoint={0.44}
      variant="system"
    >
      {copy ? (
        <View style={styles.content}>
          <AppIcon
            name={copy.icon}
            size="xl"
            color="brand"
            style={styles.icon}
            decorative
          />

          <Text style={styles.title} maxFontSizeMultiplier={1.2}>
            {copy.title}
          </Text>

          <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {copy.body}
          </Text>

          <AnimatedPressable
            style={styles.signUpBtn}
            activeOpacity={0.9}
            onPress={onSignUp}
            accessibilityRole="button"
            accessibilityLabel="Sign up"
            accessibilityHint="Opens the sign-up screen"
          >
            <Text style={styles.signUpText} maxFontSizeMultiplier={1.2}>
              Sign up
            </Text>
          </AnimatedPressable>

          <AnimatedPressable
            style={styles.laterBtn}
            activeOpacity={0.8}
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel="Maybe later"
            accessibilityHint="Dismisses this prompt and continues browsing"
          >
            <Text style={styles.laterText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              Maybe later
            </Text>
          </AnimatedPressable>
        </View>
      ) : null}
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    content: {
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.lg },
    icon: {
      marginBottom: Space.md },
    title: {
      fontSize: TypographyV2.screenTitle.size,
      lineHeight: TypographyV2.screenTitle.lineHeight,
      fontFamily: FontFamily.bold,
      letterSpacing: TypographyV2.screenTitle.letterSpacing,
      color: colors.textPrimary,
      textAlign: 'center',
      marginBottom: Space.sm },
    body: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
      textAlign: 'center',
      marginBottom: Space.lg },
    // The dominant action is the component Design.md:213 publishes — brand fill,
    // body-strong label, `{rounded.full}`, 52px — so its height and its label now read
    // the tokens that own them instead of a literal 52 and a body/bold label.
    // The companion keeps the 48pt box it already drew (`Control.row`, the same value
    // `DockConstants.secondaryButtonHeight` states for a dock's quiet button). Design.md:219
    // publishes a quiet button at 44px and `ButtonGeometry.sm` is 36; which one this
    // action is is registered in Design.md as an open decision needing a device pass,
    // so it is left at its measured value rather than moved on a guess.
    signUpBtn: {
      backgroundColor: colors.brand,
      height: DockConstants.primaryButtonHeight,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      width: '100%',
      marginBottom: Space.sm },
    signUpText: {
      color: colors.textInverse,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing },
    laterBtn: {
      height: Control.row,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      width: '100%' },
    laterText: {
      color: colors.textSecondary,
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.medium },
});
