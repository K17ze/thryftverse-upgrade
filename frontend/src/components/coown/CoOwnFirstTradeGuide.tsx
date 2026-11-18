import React, { useState, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, HitSlop, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppButton } from '../ui/AppButton';
import { haptics } from '../../utils/haptics';
import { BottomSheet } from '../BottomSheet';
import { IconSize } from '../../theme/iconTokens';

// ── Types ────────────────────────────────────────────────────────────────────

export interface CoOwnFirstTradeGuideProps {
  visible: boolean;
  onClose: () => void;
  onComplete: () => void;
  onContinueToTrade?: () => void;
}

interface GuideStep {
  icon: React.ComponentProps<typeof AppIcon>['name'];
  title: string;
  body: string;
  keyTakeaway?: string;
}

// ── Guide content ────────────────────────────────────────────────────────────

const GUIDE_STEPS: GuideStep[] = [
  {
    icon: 'pie-chart-outline',
    title: 'What you own',
    body: 'Each instrument has a finite number of asset-specific units. Your settled units and ownership percentage are recorded against that instrument; 1ZE is the currency used to place and settle orders.',
    keyTakeaway: 'Asset units are ownership; 1ZE is settlement currency',
  },
  {
    icon: 'cart-outline',
    title: 'How buying works',
    body: 'Choose a quantity and review the protected price, maximum 1ZE reservation, fees, and estimated result before submitting. An accepted order may fill fully, partially, or remain open.',
    keyTakeaway: 'Review the maximum reservation before submitting',
  },
  {
    icon: 'trade',
    title: 'How selling works',
    body: 'Only settled, unreserved units can be offered for sale. A limit order fills only when compatible demand is available, so an exit can take time or may not fill at your chosen price.',
    keyTakeaway: 'An exit is not guaranteed',
  },
  {
    icon: 'warning-outline',
    title: 'Liquidity & risk',
    body: 'Co-Own units are not cash. Prices can move, market data can become stale, and thin markets may use an auction or request-for-quote flow. Only commit value you can afford to hold.',
    keyTakeaway: 'Only invest what you can afford to hold',
  },
  {
    icon: 'lock-closed-outline',
    title: 'Rights & custody',
    body: 'Read the instrument dossier for its recorded provenance, custody, insurance, valuation, transfer limits, and current rights version. If required rights remain incomplete, trading stays disabled.',
    keyTakeaway: 'Rights are instrument-specific and versioned',
  },
];

// ── Component ────────────────────────────────────────────────────────────────

export function CoOwnFirstTradeGuide({
  visible,
  onClose,
  onComplete,
  onContinueToTrade,
}: CoOwnFirstTradeGuideProps) {
  const { colors } = useAppTheme();
  const [currentStep, setCurrentStep] = useState(0);
  const scrollRef = useRef<ScrollView>(null);

  const isLastStep = currentStep === GUIDE_STEPS.length - 1;
  const step = GUIDE_STEPS[currentStep];
  const stepIconColor = currentStep === 3 ? colors.warningText : colors.textPrimary;

  const handleNext = useCallback(() => {
    if (isLastStep) {
      haptics.success();
      onComplete();
      return;
    }
    haptics.tap();
    setCurrentStep((prev) => prev + 1);
    scrollRef.current?.scrollTo({ x: 0, y: 0, animated: false });
  }, [isLastStep, onComplete]);

  const handleBack = useCallback(() => {
    if (currentStep === 0) {
      onClose();
      return;
    }
    setCurrentStep((prev) => prev - 1);
    scrollRef.current?.scrollTo({ x: 0, y: 0, animated: false });
  }, [currentStep, onClose]);

  const handleSkip = useCallback(() => {
    haptics.tap();
    onClose();
  }, [onClose]);

  const handleContinueToTrade = useCallback(() => {
    haptics.press();
    onComplete();
    onContinueToTrade?.();
  }, [onComplete, onContinueToTrade]);

  // Reset to first step when reopened
  React.useEffect(() => {
    if (visible) setCurrentStep(0);
  }, [visible]);

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.85} scrollable={false}>
        <View style={styles.content}>

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={[styles.headerIcon, { backgroundColor: colors.brandSubtle }]}>
                <AppIcon name="school-outline" size="compact" color="brand" decorative />
              </View>
              <View>
                <Text style={[styles.title, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.25}>Before your first order</Text>
                <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                  Ownership, settlement and exit in five steps
                </Text>
              </View>
            </View>
            <Pressable
              onPress={handleSkip}
              hitSlop={HitSlop.around(IconSize.compact)}
              accessibilityRole="button"
              accessibilityLabel="Skip guide"
            >
              <Text style={[styles.skipText, { color: colors.textMuted }]}>Skip</Text>
            </Pressable>
          </View>

          {/* Progress dots */}
          <View style={styles.progressRow}>
            {GUIDE_STEPS.map((_, i) => (
              <View
                key={i}
                style={[
                  styles.progressDot,
                  { backgroundColor: i <= currentStep ? colors.brand : colors.border },
                  i === currentStep && styles.progressDotActive,
                ]}
              />
            ))}
          </View>

          {/* Step content */}
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={[styles.stepCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={styles.stepIconWrap}>
                <AppIcon name={step.icon} size="hero" color={stepIconColor} decorative />
              </View>
              <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>{step.title}</Text>
              <Text style={[styles.stepBody, { color: colors.textSecondary }]}>
                {step.body}
              </Text>

              {step.keyTakeaway && (
                <View style={[styles.takeawayBox, { backgroundColor: colors.brandSubtle, borderColor: colors.brandBorder }]}>
                  <AppIcon concept="sparkle" size="xs" color="brand" decorative />
                  <Text style={[styles.takeawayText, { color: colors.textPrimary }]}>
                    {step.keyTakeaway}
                  </Text>
                </View>
              )}

              {/* Recap summary on the last step */}
              {isLastStep && (
                <View style={[styles.recapBox, { backgroundColor: colors.brandSubtle, borderColor: colors.brandBorder }]}>
                  <Text style={[styles.recapTitle, { color: colors.textPrimary }]}>Quick recap</Text>
                  {GUIDE_STEPS.filter((s) => s.keyTakeaway).map((s, i) => (
                    <View key={i} style={styles.recapRow}>
                      <AppIcon name="protection" variant="filled" size={IconSize.sm} color="brand" decorative />
                      <Text style={[styles.recapItem, { color: colors.textSecondary }]}>
                        {s.keyTakeaway}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Step counter */}
            <Text style={[styles.stepCounter, { color: colors.textMuted }]}>
              Step {currentStep + 1} of {GUIDE_STEPS.length}
            </Text>
          </ScrollView>

          {/* Footer */}
          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            <Pressable
              style={({ pressed }) => [
                styles.backBtn,
                { borderColor: colors.border },
                pressed && styles.backBtnPressed,
              ]}
              onPress={handleBack}
              accessibilityRole="button"
              accessibilityLabel={currentStep === 0 ? 'Close guide' : 'Previous step'}
            >
              <AppIcon concept="back" variant="filled" size="sm" color="textSecondary" decorative />
              <Text style={[styles.backBtnText, { color: colors.textSecondary }]}>
                {currentStep === 0 ? 'Close' : 'Back'}
              </Text>
            </Pressable>

            {isLastStep ? (
              <View style={styles.footerRight}>
                {onContinueToTrade && (
                  <AppButton
                    title="Start trading"
                    icon={<AppIcon concept="forward" variant="filled" size="sm" color="textInverse" decorative />}
                    variant="primary"
                    size="md"
                    onPress={handleContinueToTrade}
                    style={styles.continueBtn}
                    accessibilityLabel="Complete guide and start trading"
                  />
                )}
                <AppButton
                  title="Close guide"
                  variant={onContinueToTrade ? 'secondary' : 'primary'}
                  size="md"
                  onPress={handleNext}
                  style={styles.gotItBtn}
                  accessibilityLabel="Close guide"
                />
              </View>
            ) : (
              <AppButton
                title="Next"
                icon={<AppIcon concept="forward" variant="filled" size="sm" color="textInverse" decorative />}
                variant="primary"
                size="md"
                onPress={handleNext}
                accessibilityLabel="Next step"
              />
            )}
          </View>
        </View>
    </BottomSheet>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  content: {
    paddingBottom: Space.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    flex: 1,
    paddingRight: Space.sm,
  },
  headerIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.xxs,
  },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    marginBottom: Space.xxs,
  },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  skipText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    marginTop: Space.xs,
  },
  progressRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm,
  },
  progressDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.sm,
  },
  progressDotActive: {
    width: 20,
    borderRadius: Radius.sm,
  },
  scroll: {
    paddingHorizontal: Space.md,
  },
  scrollContent: {
    paddingBottom: Space.lg,
  },
  stepCard: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.lg,
    alignItems: 'center',
    gap: Space.md,
  },
  stepIconWrap: {
    width: 64,
    height: 64,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    textAlign: 'center',
  },
  stepBody: {
    fontSize: TypographyV2.bodyCopy.size,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    textAlign: 'center',
  },
  takeawayBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: Space.xs,
  },
  takeawayText: {
    flex: 1,
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    lineHeight: TypographyV2.metaCopy.lineHeight,
  },
  recapBox: {
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    marginTop: Space.sm,
    gap: Space.sm,
  },
  recapTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginBottom: Space.xxs,
  },
  recapRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
  },
  recapItem: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  stepCounter: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    marginTop: Space.md,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row,
  },
  backBtnPressed: {
    opacity: 0.6,
  },
  backBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  footerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  continueBtn: {
    // AppButton handles its own sizing
  },
  gotItBtn: {
    // AppButton handles its own sizing
  },
});
