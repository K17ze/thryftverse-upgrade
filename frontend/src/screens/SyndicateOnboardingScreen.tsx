import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Reanimated, {
  SlideInRight,
  SlideOutLeft,
  FadeIn,
  FadeOut,
} from 'react-native-reanimated';

import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { Space, Radius, Stroke, LetterSpacing } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { haptics } from '../utils/haptics';
import { useReducedMotion } from '../hooks/useReducedMotion';

type NavT = NativeStackNavigationProp<RootStackParamList>;

// Co-Own specific educational slides — not generic explainer content.
const SLIDES = [
  {
    icon: 'layers-outline' as const,
    title: 'Own a piece of something desirable',
    body: 'Co-Own lets you buy units of fashion, luxury, and collectable items. You own a real fraction of the item, not the item itself.',
  },
  {
    icon: 'cart-outline' as const,
    title: 'Buy units at your own pace',
    // Contract truth: new assets settle in 1ZE only (the create endpoint
    // accepts settlementMode 'ONEZE' exclusively); the fee is a fixed 1%.
    body: 'Browse available items, see the unit price, and buy as many units as you want. Settlement is in 1ZE. A 1% fee applies.',
  },
  {
    icon: 'trade' as const,
    title: 'Sell when you are ready',
    body: 'List your units for sale at market price or set a limit. Buyers must match your offer for the trade to fill. Liquidity is not guaranteed.',
  },
  {
    icon: 'checkmark-circle-outline' as const,
    title: 'Trust and protection',
    body: 'Issuers are verified sellers. Authenticity, buyer protection, and storage information are shown on each item. Risks are clearly disclosed.',
  },
];

export default function CoOwnOnboardingScreen() {
  const navigation = useNavigation<NavT>();
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const [index, setIndex] = React.useState(0);

  const slide = SLIDES[index];
  const isLast = index === SLIDES.length - 1;

  const handleNext = () => {
    if (isLast) {
      haptics.tap();
      navigation.replace('CoOwnHub');
      return;
    }
    haptics.selection();
    setIndex((prev) => Math.min(prev + 1, SLIDES.length - 1));
  };

  const handleBack = () => {
    if (index === 0) {
      navigation.goBack();
      return;
    }
    haptics.selection();
    setIndex((prev) => Math.max(prev - 1, 0));
  };

  const handleSkip = () => {
    haptics.tap();
    navigation.replace('CoOwnHub');
  };

  const slideEnter = reducedMotion
    ? FadeIn.duration(Motion.duration.instant)
    : SlideInRight.springify().damping(20).stiffness(200);
  const slideExit = reducedMotion
    ? FadeOut.duration(Motion.duration.instant)
    : SlideOutLeft.springify().damping(20).stiffness(200);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Header */}
      <View style={styles.headerRow}>
        {index > 0 ? (
          <AnimatedPressable
            onPress={handleBack}
            style={[styles.headerBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
            scaleValue={0.92}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel="Previous slide"
            accessibilityHint="Go back to the previous Co-Own introduction slide"
          >
            <AppIcon concept="back" variant="filled" size="standard" color="textPrimary" decorative />
          </AnimatedPressable>
        ) : (
          <AnimatedPressable
            onPress={() => navigation.goBack()}
            style={[styles.headerBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
            scaleValue={0.92}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <AppIcon concept="close" size="standard" color="textPrimary" decorative />
          </AnimatedPressable>
        )}
        <Text style={[styles.progressLabel, { color: colors.textMuted }]}>
          {index + 1} of {SLIDES.length}
        </Text>
        <AnimatedPressable
          onPress={handleSkip}
          scaleValue={0.96}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel="Skip onboarding"
        >
          <Text style={[styles.skipText, { color: colors.textSecondary }]}>Skip</Text>
        </AnimatedPressable>
      </View>

      {/* Hero slide */}
      <View style={styles.hero}>
        <Reanimated.View
          key={slide.title}
          entering={slideEnter}
          exiting={slideExit}
          style={styles.heroSlide}
        >
          <AppIcon name={slide.icon} size="display" color="brand" style={styles.slideIcon} decorative />

          {/* Welcome badge — shown only on the first slide */}
          {index === 0 && (
            <View style={[styles.welcomeBadge, { backgroundColor: colors.brandSubtle }]}>
              <Text style={[styles.welcomeBadgeText, { color: colors.brand }]}>Co-Own investing</Text>
            </View>
          )}

          <Text style={[styles.title, { color: colors.textPrimary }]}>{slide.title}</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>{slide.body}</Text>

          {/* First-slide checklist — what you'll learn */}
          {index === 0 && (
            <View style={[styles.checklist, { borderColor: colors.border }]}>
              <Text style={[styles.checklistTitle, { color: colors.textSecondary }]}>What you'll learn</Text>
              {[
                'How Co-Own fractional ownership works',
                'Buying and selling units at your pace',
                'Trust, protection, and risk disclosure',
              ].map((item, i) => (
                <View key={i} style={styles.checklistItem}>
                  <AppIcon name="shieldCheck" size="xs" color="brand" decorative />
                  <Text style={[styles.checklistText, { color: colors.textSecondary }]}>{item}</Text>
                </View>
              ))}
            </View>
          )}
        </Reanimated.View>
      </View>

      {/* Footer */}
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, Space.lg) }]}>
        <View style={styles.dotsRow}>
          {SLIDES.map((_, dotIdx) => (
            <View
              key={`dot_${dotIdx}`}
              style={[
                styles.dot,
                { backgroundColor: dotIdx === index ? colors.brand : colors.surfaceAlt },
                dotIdx === index && styles.dotActive,
              ]}
            />
          ))}
        </View>

        <AnimatedPressable
          style={[styles.primaryBtn, { backgroundColor: colors.brand }]}
          onPress={handleNext}
          scaleValue={0.97}
          hapticFeedback="medium"
          accessibilityRole="button"
          accessibilityLabel={isLast ? 'Enter Co-Own hub' : 'Next slide'}
        >
          <Text style={[styles.primaryBtnText, { color: colors.background }]}>
            {isLast ? 'Enter Co-Own' : 'Next'}
          </Text>
          <AppIcon concept="forward" variant="filled" size="sm" color="background" decorative />
        </AnimatedPressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: Space.lg,
  },
  headerRow: {
    paddingTop: Space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.wide + 0.18,
  },
  headerBtn: {
    width: Space.xl + Space.sm,
    height: Space.xl + Space.sm,
    borderRadius: Radius.xxl,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  hero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroSlide: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  slideIcon: {
    marginBottom: Space.md,
  },
  title: {
    marginTop: Space.lg,
    fontSize: TypographyV2.display.size,
    fontFamily: TypographyV2.display.fontFamily,
    letterSpacing: LetterSpacing.tight - 0.38,
    textAlign: 'center',
    lineHeight: TypographyV2.display.lineHeight,
  },
  welcomeBadge: {
    marginTop: Space.md,
    paddingHorizontal: Space.sm + 2,
    paddingVertical: Space.xs / 2 + 1,
    borderRadius: Radius.full,
  },
  welcomeBadgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps - 0.02,
    textTransform: 'uppercase',
  },
  body: {
    marginTop: Space.sm,
    fontSize: TypographyV2.bodyCopy.size,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    textAlign: 'center',
    paddingHorizontal: Space.md,
  },
  checklist: {
    marginTop: Space.lg,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    gap: Space.sm,
    alignSelf: 'stretch',
    maxWidth: Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + 16,
  },
  checklistTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textTransform: 'uppercase',
    letterSpacing: LetterSpacing.caps - 0.02,
    marginBottom: Space.xs / 2,
  },
  checklistItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  checklistText: {
    flex: 1,
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    lineHeight: TypographyV2.metaCopy.lineHeight,
  },
  footer: {
    paddingTop: Space.lg,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs + 3,
    marginBottom: Space.lg,
  },
  dot: {
    width: Space.xs / 2 + 2,
    height: Space.xs / 2 + 2,
    borderRadius: Radius.sm,
  },
  dotActive: {
    width: Space.lg,
  },
  primaryBtn: {
    borderRadius: Radius.lg,
    paddingVertical: Space.smMd,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
  },
  primaryBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
});
