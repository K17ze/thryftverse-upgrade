import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle, DimensionValue } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  Easing,
  cancelAnimation,
  FadeIn } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useHaptic } from '../../hooks/useHaptic';
import { useReducedMotion } from '../../hooks/useReducedMotion';

import { Space, Radius, Stroke} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import {
  StateVariant,
  Domain,
  IconConcept,
  StateCopyContext,
  getStateCopy,
  resolveStateCopy,
  genericStateCopy,
} from './stateCopyRegistry';

/**
 * Map semantic icon concepts (from the state copy registry) to concrete
 * Ionicons outline glyphs. Keeps one icon family / optical band per surface
 * (AGENTS §4 icon grammar). Concepts decouple copy from glyph names so the
 * registry never imports vector-icon internals.
 */
const ICON_CONCEPT_GLYPHS: Record<IconConcept, string> = {
  search: 'search-outline',
  camera: 'camera-outline',
  chat: 'chatbubble-outline',
  bookmark: 'bookmark-outline',
  archive: 'archive-outline',
  store: 'storefront-outline',
  chart: 'bar-chart-outline',
  bag: 'bag-outline',
  tag: 'pricetag-outline',
  star: 'star-outline',
  bell: 'notifications-outline',
  wifi: 'wifi-outline',
  lock: 'lock-closed-outline',
  clock: 'time-outline',
  image: 'image-outline',
  sync: 'sync-outline',
  alert: 'alert-circle-outline',
  refresh: 'refresh-outline',
  back: 'chevron-back-outline',
};

export interface FlagshipStateProps {
  variant: StateVariant;
  /**
   * Context for contextual copy resolution. When provided, the component
   * resolves screen-specific first-use / cleared / error-adjacent copy from
   * the registry (preserving working context such as the active query or
   * missing permission). Explicit title/subtitle/actionLabel props still win.
   */
  context?: StateCopyContext;
  /** Legacy domain key. Used when `context` is not supplied. */
  domain?: Domain;
  /** @deprecated use `context` + registry `headline`. */
  title?: string;
  /** @deprecated use `context` + registry `body`. */
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: string;
  /** Icon concept for the state glyph / primary action. */
  actionIcon?: IconConcept;
  /** Optional secondary action (e.g. "Go back") shown below the primary. */
  secondaryActionLabel?: string;
  /** @deprecated alias for `secondaryActionLabel`. */
  secondaryAction?: string;
  onSecondaryAction?: () => void;
  /**
   * Optional skeleton layout to render in place of the generic loading
   * shimmer when `variant === 'loading'`. Pass one of the composed skeleton
   * layouts (e.g. `<FeedSkeleton />`, `<ProductDetailSkeleton />`) so the
   * loading state matches the final screen geometry exactly — no layout
   * shift when data resolves. Per AGENTS §27.4 and 2026 skeleton research:
   * skeletons work best for predictable layouts (feeds, lists, profiles).
   */
  skeleton?: React.ReactNode;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /**
   * The caller's recovery action is in flight. While true the primary action
   * is non-re-entrant: it no-ops, announces `accessibilityState.busy`, freezes
   * its press scale and swaps its label for the loading shimmer. Defaults to
   * `false`, so the existing call sites keep their current behaviour.
   */
  busy?: boolean;
  /**
   * Wave-38 (2026-11-04): section-scaled density. The full surface fills an
   * area; `compact` renders the same state as a row inside an existing flow —
   * a tab tray gap, a picker page, a list-section gap, a bottom-sheet slot.
   * The references draw exactly this split: Pinterest declares
   * `EmptyStateSectionView`/`EmptyStateBannerView` beside the full
   * `PinterestEmptyStateLayout`, and scales placeholders to their container
   * (`BasePlaceholderLoadingLayout` → `TabBarPlaceholderLoadingLayout`);
   * eBay has `EmptySectionCardKt` and container-shaped empties
   * (`NoItemsAvailableBottomSheet`/`…Dialog`) next to its full
   * `RetryableErrorScreen` (`.flagship/rea-20261104/CROSS-REFERENCE-20261104.md`).
   * Compact keeps the same copy resolution, state model, glyphs, action
   * non-re-entrancy and cooldown as the full surface — only geometry scales:
   * the 24 pt icon band (AGENTS §4) instead of xl, `bodyStrong`/`meta` type,
   * a left-aligned row instead of a centred stack.
   */
  compact?: boolean;
}

const DEFAULT_ICONS: Record<StateVariant, string> = {
  loading: 'sync-outline',
  empty: 'image-outline',
  error: 'alert-circle-outline',
  offline: 'cloud-offline-outline',
  unavailable: 'lock-closed-outline',
  partial: 'alert-outline',
  conflict: 'refresh-outline' };

const AnimatedLinearGradient = Reanimated.createAnimatedComponent(LinearGradient);

/**
 * Press cooldown for recovery actions. A retry is a server-state mutation, so
 * the UI mirrors `queryClient.ts`'s failure cap rather than relying on the
 * user to press gently: two presses closer than this fire once.
 */
export const RETRY_COOLDOWN_MS = 600;

/**
 * FlagshipState — the canonical loading / empty / error / offline / unavailable
 * / partial / conflict surface for Thryftverse.
 *
 * Design principles (AGENTS §14, §27.4):
 *   - loading uses a skeleton-style shimmer, not a generic centred spinner;
 *   - empty/error/offline get a restrained icon circle, clear title, helpful
 *     subtitle, and a recovery action with the correct haptic level;
 *   - partial shows what loaded and offers retry for the rest;
 *   - conflict signals server-side change and offers refresh;
 *   - error/offline/partial/conflict retry fires a medium haptic (action commit);
 *   - reduced motion collapses the shimmer to a static placeholder.
 *
 * Copy resolution: when `context` is provided, screen-specific first-use /
 * cleared / error-adjacent copy is pulled from the state copy registry
 * (preserving working context such as the active query or a missing
 * permission). When only `domain` is provided, legacy domain copy is used.
 * Explicit title/subtitle/actionLabel props always win. See
 * stateCopyRegistry.ts and TERMINOLOGY.md.
 */
export function FlagshipState({
  variant,
  context,
  domain,
  title,
  subtitle,
  actionLabel,
  onAction,
  icon,
  actionIcon,
  secondaryActionLabel,
  secondaryAction,
  onSecondaryAction,
  skeleton,
  children,
  style,
  compact,
  busy = false }: FlagshipStateProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const reducedMotionEnabled = useReducedMotion();

  // ── Non-re-entrancy ─────────────────────────────────────────────────────
  // A recovery action is a mutation against server state, not a local UI
  // event, so a double-tap must not fire two retries. The `busy` prop lets
  // the owner with a real mutation state drive the phase; the internal
  // cooldown is the floor for the ~45 screens that pass no state yet. Branch
  // order mirrors `common/AppIconButton.tsx`: refuse first, then haptic,
  // then the handler.
  const lastFiredAt = React.useRef(0);
  const cooldownTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [coolingDown, setCoolingDown] = React.useState(false);

  React.useEffect(() => () => {
    if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
  }, []);

  const isActionBusy = busy || coolingDown;

  // ── Copy resolution ─────────────────────────────────────────────────────
  // Priority: explicit props > context-aware registry copy > legacy domain
  // copy > generic copy. Context (screen + empty/error reason) selects the
  // refined, anti-generic messages; domain is the legacy fallback. A surface
  // that names neither still gets the shared wording, and that wording now
  // comes from the catalogues in the language the app is running in — the
  // component no longer holds its own English fallbacks.
  const contextCopy = context ? resolveStateCopy(variant, context) : undefined;
  const domainCopy = !context && domain ? getStateCopy(domain, variant) : undefined;
  const registryCopy = contextCopy ?? domainCopy;
  const fallbackCopy = registryCopy ?? genericStateCopy(variant);
  const resolvedHeadline = title ?? fallbackCopy.headline ?? fallbackCopy.title ?? '';
  const resolvedBody = subtitle ?? fallbackCopy.body ?? fallbackCopy.subtitle ?? '';
  const resolvedActionLabel = actionLabel ?? fallbackCopy.actionLabel;
  const resolvedSecondaryActionLabel =
    secondaryActionLabel ?? secondaryAction ?? registryCopy?.secondaryAction ?? registryCopy?.secondaryActionLabel;
  // State glyph: explicit `icon` > concept from `actionIcon` prop > concept
  // from registry copy > variant default.
  const resolvedConcept = actionIcon ?? registryCopy?.actionIcon;
  const resolvedIconName = icon ?? (resolvedConcept ? ICON_CONCEPT_GLYPHS[resolvedConcept] : undefined);

  // ── Loading: skeleton layout or skeleton shimmer ────────────────────────
  // When a `skeleton` prop is provided, render it in place of the generic
  // shimmer so the loading state matches the final screen geometry exactly
  // (no layout shift when data resolves). Per AGENTS §27.4 and 2026 skeleton
  // research: skeletons work best for predictable layouts (feeds, lists,
  // profiles). The generic shimmer remains the fallback for unpredictable
  // or short-load surfaces.
  if (variant === 'loading') {
    if (skeleton) {
      return (
        <View style={[styles.skeletonWrap, style]} accessibilityLiveRegion="polite">
          {skeleton}
        </View>
      );
    }
    if (compact) {
      // Compact loading: an inline shimmer beside the line it belongs to.
      return (
        <View style={[styles.compactRow, style]} accessibilityLiveRegion="polite">
          <LoadingShimmer colors={colors} reduced={reducedMotionEnabled} variant="inline" />
          <View style={styles.compactCopy}>
            <Text style={[styles.compactTitle, { color: colors.textPrimary }]}>
              {resolvedHeadline}
            </Text>
            {resolvedBody ? (
              <Text style={[styles.compactSub, { color: colors.textMuted }]}>{resolvedBody}</Text>
            ) : null}
          </View>
        </View>
      );
    }
    return (
      <View style={[styles.center, style]} accessibilityLiveRegion="polite">
        <LoadingShimmer colors={colors} reduced={reducedMotionEnabled} />
        <Text style={[styles.loadingText, { color: colors.textMuted }]}>
          {resolvedHeadline}
        </Text>
        {resolvedBody ? (
          <Text style={[styles.loadingSub, { color: colors.textMuted }]}>
            {resolvedBody}
          </Text>
        ) : null}
      </View>
    );
  }

  const effectiveIcon = resolvedIconName ?? DEFAULT_ICONS[variant];
  const isErrorish = variant === 'error' || variant === 'offline' || variant === 'partial' || variant === 'conflict';

  const handleAction = () => {
    // Non-re-entrant: refuse while the owner's mutation is in flight or the
    // 600ms cooldown is still running. Mirrors AppIconButton's
    // `if (disabled || loading) return;` guard before any side effect.
    if (isActionBusy) return;
    const now = Date.now();
    if (now - lastFiredAt.current < RETRY_COOLDOWN_MS) return;
    lastFiredAt.current = now;
    setCoolingDown(true);
    if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    cooldownTimer.current = setTimeout(() => {
      cooldownTimer.current = null;
      setCoolingDown(false);
    }, RETRY_COOLDOWN_MS);

    // Recovery actions commit a real retry — medium haptic per AGENTS §13.
    if (isErrorish) {
      haptic.medium();
    } else {
      haptic.light();
    }
    onAction?.();
  };

  const handleSecondary = () => {
    haptic.light();
    onSecondaryAction?.();
  };

  const enter = reducedMotionEnabled ? undefined : FadeIn.duration(Motion.transitions.listItem.duration);

  if (compact) {
    // Compact density: the same state model, copy resolution, non-re-entrant
    // action and cooldown as the full surface, drawn as a row inside the
    // caller's flow — 24 pt icon band, bodyStrong/meta type, left-aligned
    // (see the `compact` prop docs for the reference grammar).
    return (
      <Reanimated.View
        entering={enter}
        style={[styles.compactRow, style]}
        accessibilityLiveRegion={isErrorish ? 'assertive' : 'polite'}
      >
        <AppIcon name={effectiveIcon} size="lg" color={isErrorish ? 'dangerText' : 'textMuted'} decorative />
        <View style={styles.compactCopy}>
          <Text style={[styles.compactTitle, { color: colors.textPrimary }]} accessibilityRole="header">
            {resolvedHeadline}
          </Text>
          {resolvedBody ? (
            <Text style={[styles.compactSub, { color: colors.textSecondary }]}>{resolvedBody}</Text>
          ) : null}
          {resolvedActionLabel && onAction && (
            <AnimatedPressable
              onPress={handleAction}
              scaleValue={0.98}
              disableAnimation={isActionBusy}
              hapticFeedback="none"
              accessibilityRole="button"
              accessibilityLabel={resolvedActionLabel}
              accessibilityState={{ busy: isActionBusy }}
              accessibilityHint={isErrorish ? 'Tries loading this again' : undefined}
              style={styles.compactActionBtn}
            >
              {isActionBusy ? (
                <LoadingShimmer colors={colors} reduced={reducedMotionEnabled} variant="inline" />
              ) : (
                <Text style={[styles.compactAction, { color: colors.textPrimary }]}>
                  {resolvedActionLabel}
                </Text>
              )}
            </AnimatedPressable>
          )}
        </View>
      </Reanimated.View>
    );
  }

  return (
    <Reanimated.View
      entering={enter}
      style={[styles.center, style]}
      accessibilityLiveRegion={isErrorish ? 'assertive' : 'polite'}
    >
      <Reanimated.View
        entering={enter}
        style={styles.iconSlot}
      >
        <AppIcon
          name={effectiveIcon}
          size="xl"
          color={isErrorish ? 'dangerText' : 'textMuted'}
          decorative
        />
      </Reanimated.View>
      <Reanimated.Text
        entering={enter}
        style={[styles.title, { color: colors.textPrimary }]}
        accessibilityRole="header"
      >
        {resolvedHeadline}
      </Reanimated.Text>
      {resolvedBody ? (
        <Reanimated.Text
          entering={enter}
          style={[styles.subtitle, { color: colors.textSecondary }]}
        >
          {resolvedBody}
        </Reanimated.Text>
      ) : null}
      {resolvedActionLabel && onAction && (
        <Reanimated.View entering={enter}>
          <AnimatedPressable
            onPress={handleAction}
            scaleValue={0.97}
            disableAnimation={isActionBusy}
            hapticFeedback="none"
            accessibilityRole="button"
            accessibilityLabel={resolvedActionLabel}
            accessibilityState={{ busy: isActionBusy }}
            accessibilityHint={isErrorish ? 'Tries loading this again' : undefined}
            style={[styles.actionBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
          >
            {isActionBusy ? (
              <LoadingShimmer colors={colors} reduced={reducedMotionEnabled} variant="inline" />
            ) : (
              <Text style={[styles.actionText, { color: colors.textPrimary }]}>{resolvedActionLabel}</Text>
            )}
          </AnimatedPressable>
        </Reanimated.View>
      )}
      {resolvedSecondaryActionLabel && onSecondaryAction && (
        <Reanimated.View entering={enter}>
          <AnimatedPressable
            onPress={handleSecondary}
            scaleValue={0.98}
            hapticFeedback="none"
            accessibilityRole="button"
            accessibilityLabel={resolvedSecondaryActionLabel}
            style={styles.secondaryBtn}
          >
            <Text style={[styles.secondaryText, { color: colors.textSecondary }]}>
              {resolvedSecondaryActionLabel}
            </Text>
          </AnimatedPressable>
        </Reanimated.View>
      )}
      {children}
    </Reanimated.View>
  );
}

// ── Loading shimmer ──────────────────────────────────────────────────────────
// A compact skeleton-style indicator: three stacked shimmering bars that
// resemble a loading content block. Replaces the generic ActivityIndicator
// per AGENTS §14 ("Do not use a generic centred spinner for every state")
// and §27.4 (flagship loading = skeleton matching final silhouette + shimmer).
//
// ShimmerBar is extracted as a memoized component so the inline style objects
// that the old `bar()` closure created on every render are eliminated
// (research doc §5: "561 inline style objects … each is a potential re-render
// trigger on a memoized child").
const ShimmerBar = React.memo(function ShimmerBar({
  width,
  height,
  borderRadius,
  marginTop,
  surfaceColor,
  reduced,
  shimmerStyle }: {
  width: DimensionValue;
  height: number;
  borderRadius: number;
  marginTop: number;
  surfaceColor: string;
  reduced: boolean;
  shimmerStyle: ReturnType<typeof useAnimatedStyle>;
}) {
  return (
    <View
      style={[
        shimmerBarStyles.base,
        {
          width,
          height,
          borderRadius,
          backgroundColor: surfaceColor,
          marginTop },
      ]}
    >
      {reduced ? null : (
        <Reanimated.View style={[StyleSheet.absoluteFill, shimmerStyle]}>
          <AnimatedLinearGradient
            colors={['transparent', 'rgba(255,255,255,0.06)', 'transparent']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={[StyleSheet.absoluteFill, shimmerBarStyles.gradient]}
          />
        </Reanimated.View>
      )}
    </View>
  );
});

export function LoadingShimmer({
  colors,
  reduced,
  variant = 'block' }: {
  colors: ReturnType<typeof useAppTheme>['colors'];
  reduced: boolean;
  /** `inline` is the single-bar form used inside an action button. */
  variant?: 'block' | 'inline';
}) {
  const shimmerX = useSharedValue(-1);

  React.useEffect(() => {
    if (reduced) {
      cancelAnimation(shimmerX);
      shimmerX.value = -1;
      return;
    }
    shimmerX.value = withRepeat(
      withSequence(
        withTiming(1, { duration: Motion.transitions.shimmer.duration, easing: Easing.inOut(Easing.ease) }),
        withTiming(-1, { duration: Motion.duration.instant })
      ),
      -1,
      false
    );
  }, [reduced, shimmerX]);

  const shimmerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shimmerX.value * 120 }] }));

  if (variant === 'inline') {
    return (
      <View style={styles.inlineShimmer}>
        <ShimmerBar
          width={56}
          height={10}
          borderRadius={Radius.sm}
          marginTop={0}
          surfaceColor={colors.border}
          reduced={reduced}
          shimmerStyle={shimmerStyle}
        />
      </View>
    );
  }

  return (
    <View style={styles.shimmerBlock}>
      <View style={[styles.shimmerGlyph, { backgroundColor: colors.surfaceAlt }]}>
        <AppIcon concept="image" size="standard" color="textMuted" decorative />
      </View>
      <ShimmerBar
        width="55%"
        height={12}
        borderRadius={Radius.sm}
        marginTop={12}
        surfaceColor={colors.surfaceAlt}
        reduced={reduced}
        shimmerStyle={shimmerStyle}
      />
      <ShimmerBar
        width="80%"
        height={10}
        borderRadius={Radius.sm}
        marginTop={8}
        surfaceColor={colors.surfaceAlt}
        reduced={reduced}
        shimmerStyle={shimmerStyle}
      />
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.xl,
    paddingHorizontal: Space.md },
  /** Skeleton wrapper — fills the available space so the skeleton layout
   *  controls its own geometry (matching the final screen). No centring;
   *  the skeleton is the content, not a placeholder indicator. */
  skeletonWrap: {
    flex: 1 },
  loadingText: {
    marginTop: Space.md,
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  loadingSub: {
    marginTop: Space.xs,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    textAlign: 'center' },
  shimmerBlock: {
    alignItems: 'center',
    width: 180 },
  /** Reserves the same row height as the action label it replaces. */
  inlineShimmer: {
    minWidth: 56,
    alignItems: 'center',
    justifyContent: 'center' },
  shimmerGlyph: {
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  iconSlot: {
    alignItems: 'center',
    marginBottom: Space.md },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    textAlign: 'center',
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    marginBottom: Space.xs },
  subtitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center',
    letterSpacing: TypographyV2.body.letterSpacing,
    lineHeight: TypographyV2.body.lineHeight,
    marginBottom: Space.md,
    maxWidth: 280 },
  actionBtn: {
    paddingHorizontal: Space.lg,
    paddingVertical: Space.smMd,
    borderRadius: Radius.xl,
    borderWidth: Stroke.standard },
  actionText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  secondaryBtn: {
    marginTop: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs },
  secondaryText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // ── compact density (wave-38) — the same state, drawn inside a flow ──
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md },
  compactCopy: { flex: 1 },
  compactTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  compactSub: {
    marginTop: Space.xs,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  compactActionBtn: {
    // Sized by padding, not by a declared box — the same action grammar as
    // the full surface above (padding-derived, no minHeight debt).
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smMd },
  compactAction: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing } });

const shimmerBarStyles = StyleSheet.create({
  base: {
    overflow: 'hidden' },
  gradient: {
    width: 240 } });
