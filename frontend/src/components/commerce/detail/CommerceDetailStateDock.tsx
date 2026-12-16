import React, { useState } from 'react';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { View, StyleSheet, Text, ActivityIndicator, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useAppTheme } from '../../../theme/ThemeContext';
import { CommerceLayout, Control, DockConstants, Elevation, PressScale, Radius, Space, Stroke, ZIndex } from '../../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../../theme/typography.v2';
import { Motion } from '../../../theme/motionTokens';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { CachedImage } from '../../CachedImage';
import { AnimatedPressable } from '../../AnimatedPressable';
import { COMMERCE_DETAIL_COMPACT_WIDTH } from './types';
import type { CommerceDetailDockLayout } from './types';

const COMPACT_STACK_THRESHOLD = COMMERCE_DETAIL_COMPACT_WIDTH;

// Per spec 05 §4 the dock already stacks on compact widths to prevent
// label truncation; the same defence applies to large accessibility
// text. Above this font scale the action row claims a full-width row
// so the primary CTA can never be squeezed past the screen edge.
// Mirrors the transaction surface's fontScale > 1.2 breakpoint.
const DOCK_STACK_FONT_SCALE = 1.2;

/**
 * Sticky state/action dock — the bottom dock that holds the current
 * actionable value and one primary action (at most one secondary).
 *
 * Per spec 02:
 *   - the dock contains the current actionable value or state;
 *   - one primary action;
 *   - at most one secondary action;
 *   - blocked state must include a valid next step.
 *
 * Per spec 03 (Co-Own rights-incomplete): do not render a large passive
 * warning card. Render: title "Trading unavailable", subtitle "Complete
 * rights disclosure", action "Review rights". The dock opens the rights
 * sheet.
 *
 * Per spec 04 (Auction terminal): one result state, one next valid
 * action.
 *
 * Per spec 05 §4 (dock geometry):
 *   - layout: 'inline' | 'stacked' | 'auto';
 *   - auto: inline on sufficient width, stacked on compact widths;
 *   - prevent button labels from truncating;
 *   - keep visible controls from becoming giant pills;
 *   - preserve 44–48pt hit targets.
 *
 * Per spec 05 §5 (restrained radii):
 *   - primary commerce action: medium radius (Radius.md = 8);
 *   - secondary: quiet text or outlined control;
 *   - no radius 24 for every action by default.
 *
 * The dock is the only persistent chrome at the bottom of the page. It
 * never covers the last content row because screens add bottom padding
 * equal to dock height + safe area.
 */
export interface CommerceDetailStateDockAction {
  label: string;
  onPress: () => void;
  /** When true, the action renders in the brand fill (primary). Default true. */
  primary?: boolean;
  /** When true, the action is disabled and shows a truthful disabled state. */
  disabled?: boolean;
  /** Optional loading state for async actions. */
  loading?: boolean;
  /** When true, the dock owns the commitment haptic (medium, synchronous
   * on press). Defaults to true for the primary action and false for the
   * secondary. Screens must not pre-fire their own haptic for actions
   * where the dock owns commitment. */
  commitment?: boolean;
  accessibilityLabel?: string;
}

export interface CommerceDetailStateDockProps {
  /** Optional value line rendered on the left (price / current bid / state). */
  value?: string;
  /** Optional original price shown with strikethrough above the current
   *  value. Used for discounted items (Depop/eBay pattern). */
  originalValue?: string;
  /** Optional subordinate conversion line rendered directly under the
   *  value (e.g. the local-currency equivalent of a 1ZE amount). It is
   *  demoted to a quiet caption so the value pair never competes at one
   *  size or widens the cluster enough to push the CTA off-screen. */
  valueEquivalent?: string;
  /** Optional label under the value (e.g. "Current bid"). */
  valueLabel?: string;
  /** Optional state badge rendered on the left in place of value (e.g.
   * "Sold", "Cancelled", "Trading unavailable"). */
  stateBadge?: React.ReactNode;
  /** Optional subtitle under the value/state (e.g. "Complete rights
   * disclosure"). Used for blocked-state explanation. */
  subtitle?: string;
  /** Optional product thumbnail rendered on the left edge. Anchors the
   *  user to the product when they've scrolled past the hero image. */
  thumbnailUri?: string;
  /** Optional shipping hint shown below the price (e.g. "+ £3.99 shipping"
   *  or "Free shipping"). */
  shippingHint?: string;
  /** Optional low-stock indicator shown near the primary CTA (e.g.
   *  "Only 2 left"). Only pass when real inventory data is available —
   *  the dock never fabricates stock counts. */
  lowStockHint?: string;
  /** When true, renders a buyer protection strip above the dock. Only
   *  render when protection is actually available. */
  showProtectionStrip?: boolean;
  /** Optional quiet single-line notice (risk/trust disclosure) rendered
   *  directly above the action row so it stays visible with the
   *  commitment action. No card, no badge chrome. */
  notice?: React.ReactNode;
  /** Detected commerce tier for category-adaptive trust strip copy. */
  commerceTier?: 'standard' | 'authenticated_luxury' | 'specialist' | 'brokered';
  /** Primary action (max 1). Required when no blocked state is shown. */
  primaryAction?: CommerceDetailStateDockAction;
  /** Secondary action (max 1). */
  secondaryAction?: CommerceDetailStateDockAction;
  /** When true, the dock uses the elevated surface fill. */
  elevated?: boolean;
  /** Optional bottom inset override. Defaults to safe area inset. */
  bottomInset?: number;
  /** Dock layout strategy. Defaults to `auto`.
   *
   * Per spec 05 §4:
   *   - inline: actions sit on the right of the value cluster.
   *   - stacked: actions sit below the value cluster, full width.
   *   - auto: inline on sufficient width (>= 360), stacked on compact.
   */
  layout?: CommerceDetailDockLayout;
}

export function CommerceDetailStateDock({
  value,
  originalValue,
  valueEquivalent,
  valueLabel,
  stateBadge,
  subtitle,
  thumbnailUri,
  shippingHint,
  lowStockHint,
  showProtectionStrip = false,
  notice,
  commerceTier,
  primaryAction,
  secondaryAction,
  elevated = false,
  bottomInset,
  layout = 'auto' }: CommerceDetailStateDockProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const haptic = useHaptic();
  const { t: tt } = useAppTranslation('listing');
  const { width: screenWidth, fontScale } = useWindowDimensions();
  const safeBottom = bottomInset ?? insets.bottom;
  const [primaryLabelWidth, setPrimaryLabelWidth] = useState<number | null>(null);

  // Dock surface fill — used for the container background across
  // light/dark and elevated/non-elevated states.
  const dockBackground = elevated ? colors.surfaceElevated : colors.background;

  // Per spec 05 §4: auto stacks on compact widths to prevent label
  // truncation and giant pill overflow.
  const hasSecondary = !!secondaryAction;
  const primaryIsEmphasized = primaryAction?.primary !== false;
  const shouldStack =
    layout === 'stacked' ||
    (layout === 'auto' && hasSecondary && screenWidth < COMPACT_STACK_THRESHOLD) ||
    (layout === 'auto' && fontScale > DOCK_STACK_FONT_SCALE);

  // Haptic ownership: the dock fires the commitment haptic (medium,
  // synchronous on press) only for actions that declare commitment.
  // Default: the primary action commits, the secondary does not.
  const handlePress = (action: CommerceDetailStateDockAction, isPrimary: boolean) => {
    if (action.disabled || action.loading) return;
    if (action.commitment ?? isPrimary) haptic.medium();
    action.onPress();
  };

  // Per AGENTS.md §4 (No card-on-card composition): the buyer protection
  // strip is flattened into the TOP section of the dock's single coherent
  // surface. It shares the dock background; a hairline divider separates
  // it from the action row below instead of a second surface/background.
  const content = (
    <View
      style={[
        styles.container,
        {
          backgroundColor: dockBackground,
          paddingBottom: Math.max(safeBottom + Space.xs, Space.sm),
          borderTopColor: colors.border },
      ]}
    >
      {/* ── Trust strip (top section of the unified dock) ──
          Flattened into the dock surface — no separate surface; a hairline
          borderBottom divides it from the action row.
          Copy is tier-adaptive and descriptive, not a service promise. */}
      {(() => {
        if (stateBadge) return null;
        if (commerceTier === 'brokered') {
          return (
            <View
              style={[styles.protectionStrip, { borderBottomColor: colors.borderSubtle }]}
            >
              <AppIcon
                concept="eye"
                size={IconSize.sm}
                color={colors.textSecondary}
                decorative
              />
              <Text style={[styles.protectionText, { color: colors.textSecondary }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {tt('detail.dock.tierBrokered')}
              </Text>
            </View>
          );
        }
        if (commerceTier === 'authenticated_luxury') {
          return (
            <View
              style={[styles.protectionStrip, { borderBottomColor: colors.borderSubtle }]}
            >
              <AppIcon
                name="checkmark-circle-outline"
                size={IconSize.sm}
                color={colors.successText}
                decorative
              />
              <Text style={[styles.protectionText, { color: colors.textSecondary }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {tt('detail.dock.tierLuxury')}
              </Text>
            </View>
          );
        }
        if (commerceTier === 'specialist') {
          return (
            <View
              style={[styles.protectionStrip, { borderBottomColor: colors.borderSubtle }]}
            >
              <AppIcon
                name="ribbon-outline"
                size={IconSize.sm}
                color={colors.textSecondary}
                decorative
              />
              <Text style={[styles.protectionText, { color: colors.textSecondary }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {tt('detail.dock.tierSpecialist')}
              </Text>
            </View>
          );
        }
        if (showProtectionStrip) {
          return (
            <View
              style={[styles.protectionStrip, { borderBottomColor: colors.borderSubtle }]}
            >
              {/* Buyer protection wears the protection-program shield
                  (Depop ic_buyer_protection / ic_shield) — the same mark the
                  trust dossier and the trust tail carry — so it stops sharing
                  the generic check-circle the authentication strip uses. */}
              <AppIcon
                name="protection" variant="filled"
                size={IconSize.sm}
                color={colors.successText}
                decorative
              />
              <Text style={[styles.protectionText, { color: colors.textSecondary }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {tt('detail.dock.buyerProtection')}
              </Text>
            </View>
          );
        }
        return null;
      })()}
      {/* ── Quiet notice line (risk/trust disclosure) ──
          Single caption line directly above the action row so the
          disclosure stays visible with the commitment action. No card,
          no badge — flat on the dock surface. */}
      {notice ? (
        <View style={styles.noticeRow}>
          {notice}
        </View>
      ) : null}
      <View style={shouldStack ? styles.rowStacked : styles.row}>
        <View style={styles.valueCluster}>
          {/* Product thumbnail — anchors the user to the product when
              they've scrolled past the hero. Small, quiet, no border.
              Per AGENTS.md: visible containment must have meaning. The
              thumbnail is informational, not a container. */}
          {/* Product thumbnail — only in stacked layout to prevent squishing price in horizontal dock */}
          {shouldStack && thumbnailUri && !stateBadge ? (
            <CachedImage
              uri={thumbnailUri}
              style={styles.thumbnail}
              contentFit="cover"
            />
          ) : null}
          <View style={styles.valueTextCluster}>
            {stateBadge}
            {originalValue && !stateBadge ? (
              <Text
                style={[styles.originalValue, { color: colors.textMuted }]}
                accessibilityRole="text"
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
              >
                {originalValue}
              </Text>
            ) : null}
            {value ? (
              /* The dock's dominant figure — the actionable price. The
                 financial ceiling bounds OS growth; the existing
                 adjustsFontSizeToFit/0.7 floor remains the shrink guard,
                 so a very long value still fits instead of ellipsising. */
              <Text
                style={[styles.value, { color: colors.textPrimary }]}
                accessibilityRole="text"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
              >
                {value}
              </Text>
            ) : null}
            {valueEquivalent ? (
              <Text
                style={[styles.valueEquivalent, { color: colors.textMuted }]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
              >
                {valueEquivalent}
              </Text>
            ) : null}
            {valueLabel ? (
              <Text
                style={[styles.valueLabel, { color: colors.textSecondary }]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
              >
                {valueLabel}
              </Text>
            ) : null}
            {subtitle ? (
              <Text
                style={[styles.subtitle, { color: colors.textSecondary }]}
                numberOfLines={2}
                maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
              >
                {subtitle}
              </Text>
            ) : null}
            {shippingHint && !stateBadge ? (
              <Text
                style={[styles.shippingHint, { color: colors.textMuted }]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
              >
                {shippingHint}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={shouldStack ? styles.actionClusterStacked : styles.actionCluster}>
          {/* ── Low-stock indicator ──
              Subtle warning text shown above the primary CTA when real
              inventory data indicates low stock. Only rendered when the
              caller passes a truthful count — the dock never fabricates
              stock. Positioned within the action cluster so it sits
              directly beside/above the Buy Now button. */}
          {lowStockHint && !stateBadge ? (
            <Text
              style={[styles.lowStockHint, { color: colors.warningText }]}
              numberOfLines={1}
              accessibilityRole="text"
              maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            >
              {lowStockHint}
            </Text>
          ) : null}
          {secondaryAction ? (
            <AnimatedPressable
              onPress={() => handlePress(secondaryAction, false)}
              disabled={secondaryAction.disabled || secondaryAction.loading}
              scaleValue={PressScale.tap}
              activeOpacity={0.85}
              style={[
                shouldStack ? styles.secondaryActionStacked : styles.secondaryAction,
                secondaryAction.disabled && styles.disabled,
              ]}
              accessibilityLabel={secondaryAction.accessibilityLabel ?? secondaryAction.label}
              accessibilityRole="button"
              accessibilityState={{
                disabled: secondaryAction.disabled,
                busy: secondaryAction.loading }}
            >
              {secondaryAction.loading ? (
                <ActivityIndicator size="small" color={colors.textPrimary} />
              ) : (
                <Text
                  style={[
                    styles.secondaryActionText,
                    {
                      color: secondaryAction.disabled
                        ? colors.textMuted
                        : colors.textSecondary },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                  maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                >
                  {secondaryAction.label}
                </Text>
              )}
            </AnimatedPressable>
          ) : null}
          {primaryAction ? (
            <AnimatedPressable
              onPress={() => handlePress(primaryAction, true)}
              disabled={primaryAction.disabled || primaryAction.loading}
              scaleValue={PressScale.tap}
              activeOpacity={0.85}
              style={[
                shouldStack ? styles.primaryActionStacked : styles.primaryAction,
                {
                  backgroundColor: primaryAction.disabled
                    ? colors.surfaceAlt
                    : primaryIsEmphasized
                      ? colors.brand
                      : colors.background,
                  borderColor: colors.border,
                  borderWidth: primaryIsEmphasized ? 0 : Stroke.standard },
                primaryAction.loading && primaryLabelWidth != null
                  ? { minWidth: primaryLabelWidth + Space.xl * 2 }
                  : null,
                primaryAction.disabled && styles.disabled,
              ]}
              accessibilityLabel={primaryAction.accessibilityLabel ?? primaryAction.label}
              accessibilityRole="button"
              accessibilityState={{
                disabled: primaryAction.disabled,
                busy: primaryAction.loading }}
            >
              {primaryAction.loading ? (
                <ActivityIndicator
                  size="small"
                  color={primaryIsEmphasized ? colors.textInverse : colors.textPrimary}
                />
              ) : (
                <Text
                  style={[
                    styles.primaryActionText,
                    {
                      color: primaryAction.disabled
                        ? colors.textMuted
                        : primaryIsEmphasized
                          ? colors.textInverse
                          : colors.textPrimary },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                  maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                  onLayout={(e) => {
                    const w = e.nativeEvent.layout.width;
                    if (w > 0) setPrimaryLabelWidth(w);
                  }}
                >
                  {primaryAction.label}
                </Text>
              )}
            </AnimatedPressable>
          ) : null}
        </View>
      </View>
    </View>
  );

  if (reducedMotion) {
    return <View style={styles.wrapper}>{content}</View>;
  }

  // Single FadeIn entry transition — no spring. The dock fades in over
  // 280ms when the Buy Now section becomes active.
  return (
    <Animated.View style={styles.wrapper} entering={FadeIn.duration(Motion.duration.slow)}>
      {content}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: ZIndex.sticky },
  // ── Buyer protection strip ──
  // Flattened into the dock surface with a hairline divider.
  protectionStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 1,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth },
  protectionText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  container: {
    width: '100%',
    minWidth: 0,
    paddingHorizontal: Space.md,
    paddingTop: DockConstants.dockTopPadding,
    borderTopWidth: StyleSheet.hairlineWidth,
    // Per Design.md Elevation.floating: the dock is a genuinely floating
    // surface separating persistent action from scroll content.
    // Spec: 8px offset, 0.12 opacity, 16px radius.
    ...Elevation.floating },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.md,
    minHeight: Control.row },
  // Per spec 05 §4: stacked layout — value cluster on top, actions
  // below in a full-width row. Prevents label truncation on compact
  // widths while preserving 44–48pt hit targets.
  rowStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: Space.sm,
    minHeight: Control.hit },
  valueCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    // The value cluster must yield space to the action cluster: it
    // grows into whatever remains and shrinks below its intrinsic
    // width so a long price can never push the CTA off the right
    // edge. The action cluster stays flexShrink:0 — the primary
    // action is never squeezed.
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0 },
  // Text cluster inside the value cluster — holds value, label, subtitle.
  // Needed so the thumbnail sits to the left and text stacks vertically.
  // flex:1 bounds the text width so numberOfLines + adjustsFontSizeToFit
  // on the value can actually take effect.
  valueTextCluster: {
    flexDirection: 'column',
    gap: Space.xxs,
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0 },
  // Product thumbnail — tokenized via CommerceLayout.dockThumbnailSize.
  // Radius.md (8px) matches the primary action radius for visual coherence.
  thumbnail: {
    width: CommerceLayout.dockThumbnailSize,
    height: CommerceLayout.dockThumbnailSize,
    borderRadius: Radius.md,
    flexShrink: 0 },
  value: {
    // Per Design.md: price-list (20px) is the correct size for dock
    // values. price-large (28px) is reserved for checkout totals.
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'] },
  // Subordinate conversion line — the fiat/1ZE equivalent demoted
  // beneath the primary value. Same quiet caption grammar as the
  // shipping hint.
  valueEquivalent: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] },
  // Strikethrough original price — quiet, muted, shown above current
  // value when a discount is active. Depop/eBay pattern.
  originalValue: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    textDecorationLine: 'line-through',
    fontVariant: ['tabular-nums'] },
  valueLabel: {
    // Per Design.md trust/commerce card micro spec: captionElevated
    // (13px) for trust copy and metadata labels. The value label
    // ("Current bid", "Your listing") is a metadata label that
    // benefits from slightly larger size for legibility in the dock.
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  actionCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    flexShrink: 0 },
  // Stacked action cluster: full-width row, twin CTA split per Design.md
  // dock micro spec — secondary takes 40%, primary the remainder, 8px gap.
  actionClusterStacked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    flexGrow: 1 },
  // Per Design.md button-primary spec: full-pill (Radius.full), 52px
  // height, brand fill, body-strong typography. The dock micro spec
  // confirms: "Primary CTA: full-pill." Primary action uses full-pill
  // treatment for clear hierarchy. The previous 8px rectangle looked
  // weak and non-premium.
  primaryAction: {
    minHeight: DockConstants.primaryButtonHeight,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: DockConstants.primaryActionMinWidth },
  // Stacked primary: flexes to consume available width so the label
  // never truncates on compact widths.
  primaryActionStacked: {
    minHeight: DockConstants.primaryButtonHeight,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    flexShrink: 1 },
  primaryActionText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // Per Design.md: secondary is a quiet text control, not a full
  // outlined button. Reduces visual noise so the primary action
  // dominates. Secondary action is a text link to reduce visual
  // competition.
  secondaryAction: {
    minHeight: DockConstants.secondaryButtonHeight,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  secondaryActionStacked: {
    minHeight: DockConstants.secondaryButtonHeight,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    flexBasis: '40%',
    flexShrink: 0 },
  secondaryActionText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: PressScale.tap }] },
  // Disabled state — opacity reduction per research: "Use opacity
  // reduction (40%), avoid graying out (can be confused with secondary
  // actions)."
  disabled: {
    opacity: 0.4 },
  subtitle: {
    // Per Design.md trust/commerce card micro spec: captionElevated
    // (13px) for trust copy and state explanations. The subtitle
    // ("Complete rights disclosure", "This item has been sold") is
    // contextual copy that benefits from the slightly larger size.
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  // Shipping hint — quiet, muted, shown below the price when shipping
  // context is available. Shipping cost shown inline with price for
  // transparency.
  shippingHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  // ── Quiet notice line ──
  // Single-line disclosure slot above the action row. No card, no
  // badge — flat on the dock surface.
  noticeRow: {
    paddingBottom: Space.xsSm },
  // ── Low-stock indicator ──
  // Subtle warning text shown above the primary CTA when real inventory
  // data indicates low stock. 12sp, warning color, single line — quiet
  // urgency that doesn't disrupt the dock layout.
  lowStockHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing } });
