/**
 * AppIcon — Authoritative Flagship Icon Primitive for Thryftverse
 *
 * Core Capabilities:
 * 1. Semantic Token Sizing: Maps 'micro' | 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero' | 'display'
 *    to strictly normalized optical scales.
 * 2. Semantic Icon Registry: Supports high-level semantic names ('heart', 'cart', 'search',
 *    'lock', etc.) with automatic outline vs filled state mapping.
 * 3. Optical Centering: Applies centroid balancing for asymmetrical glyphs (play, chevrons, send).
 * 4. Theme Resolution: Direct support for theme color keys ('textPrimary', 'brand', 'danger', etc.)
 *    with automatic dark/light mode switching.
 * 5. Full Accessibility: Standardized screen-reader accessibility labeling.
 */
import React, { memo, useEffect, useRef } from 'react';
import { View, StyleSheet, type StyleProp, type ViewStyle, type TextStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  IconSize,
  ICON_STATUS_MIN_SIZE,
  IconOpticalOffset,
  IconColorRoleMap,
  SemanticIconMap,
  ConceptAliasMap,
  getIconName,
  isStatusRequestName,
  resolveIconName,
  type IconSizeKey,
  type IoniconsGlyphName,
  type SemanticIconName,
  type SemanticIconDef,
  type IconConcept,
  type IconColorRole,
} from '../../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Radius, Stroke } from '../../theme/designTokens';
import { Motion } from '../../theme/motionTokens';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { HOUSE_GLYPHS, HOUSE_STATUS_NOUNS, isHouseGlyphName } from './HouseGlyphs';

export interface AppIconProps {
  /**
   * Semantic icon concept ('search', 'cart', 'heart', etc.) resolved via the
   * icon registry — the preferred way to specify an icon. When provided this
   * takes precedence over `name`.
   */
  concept?: IconConcept;
  /**
   * Semantic icon name ('heart', 'cart', 'search', 'lock', etc.)
   * OR any standard Ionicons glyph name ('heart-outline', 'bag-handle', etc.).
   * Ignored when `concept` is provided.
   */
  name?: SemanticIconName | IoniconsGlyphName;
  /**
   * Optical size token ('micro' | 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero' | 'display')
   * or explicit numeric point size. Defaults to 'md' (20pt).
   */
  size?: IconSizeKey | number;
  /**
   * Theme color token key ('textPrimary' | 'brand' | 'danger' | 'textMuted', etc.)
   * or raw color string (#hex, rgba). Defaults to 'textPrimary'.
   *
   * `color` is the justified escape hatch — Gestalt's `CUSTOM(color,
   * justification)`. Where the color is a statement about state or meaning,
   * prefer `colorRole`, which resolves through the closed role set.
   */
  color?: keyof ThemeColors | string;
  /**
   * Semantic color role ('brand' | 'inverse' | 'disabled' | 'danger' | ...) —
   * the Gestalt `zx1.p` model: an icon's color is a role resolved through the
   * theme, not a value. When set, this wins over `color`; setting both is dead
   * code the icon-grammar audit flags.
   */
  colorRole?: IconColorRole;
  /**
   * State variant: 'outline' (default) vs 'filled' (active/selected state).
   * On semantic names and `concept`s it picks the registry's outline/filled
   * slot; on a raw Ionicons name, `variant='filled'` resolves through the
   * state-grammar pair table (`resolveIconName`), so `'heart-outline'` renders
   * `'heart'` when a real filled partner exists.
   */
  variant?: 'outline' | 'filled';
  /**
   * Declares the icon's toggle state — the Coinbase `[-{active|inactive}]`
   * grammar: `true` renders the filled pair member, `false` the outline one.
   * Unlike `variant`, setting it explicitly resolves raw glyph names in both
   * directions (`name='flash' focused={false}` → `'flash-outline'`), which is
   * what the tab bar and every like/save toggle use. Wins over `variant` only
   * when true — `focused={false}` still honours an explicit `variant='filled'`.
   */
  focused?: boolean;
  /**
   * Whether to apply optical centroid compensation (true by default).
   */
  opticalCenter?: boolean;
  /**
   * Optional container style.
   */
  style?: StyleProp<ViewStyle | TextStyle>;
  /**
   * Optional style applied directly to the inner Ionicons glyph (Text).
   * Use for text-shadow / contrast that cannot reach the glyph via `style`
   * (which targets the wrapper View).
   */
  glyphStyle?: StyleProp<TextStyle>;
  /**
   * The glyph carries no meaning on its own — the label belongs to the control
   * it sits inside. `decorative` declares that intent explicitly; it is what a
   * trailing chevron, a disclosure caret, a status dot or a row's leading icon
   * all are.
   *
   * Hiding is now the primitive's default posture rather than opt-in: a glyph
   * announces itself to screen readers only when it carries a label
   * (`accessibilityLabel`) or is explicitly marked `accessible`. Before this,
   * hiding required `decorative`, so the call sites that never declared intent
   * — including every `accessible={false}` site, which the prop docs always
   * described as "not accessible" — left the private-use codepoint exposed at
   * `importantForAccessibility='auto'`, and TalkBack read it out loud inside
   * an already-labelled button (the defect the N4 milestone documented at
   * `accessible={false}` sites). The wrapped render path below already hid
   * every non-accessible child via `no-hide-descendants`; this makes the bare
   * glyph path agree with it. `decorative` is kept as explicit documentation
   * of intent and still resolves identically — it can never hide a labelled
   * glyph, because an explicit label always wins.
   */
  decorative?: boolean;
  /**
   * Status dot composed onto the icon's top-end corner — the Gestalt
   * Indicator: presence without a count (an unread signal, a "new" mark). It
   * is decoration for the icon that carries it, so it never announces itself
   * to screen readers; any meaning belongs in the icon's (or its control's)
   * own label.
   */
  indicator?: boolean;
  /**
   * Color of the `indicator` dot — a theme key or raw color. Defaults to
   * 'danger', the unread/attention role.
   */
  indicatorColor?: keyof ThemeColors | string;
  /**
   * Accessibility label for screen readers.
   */
  accessibilityLabel?: string;
  /**
   * Whether the icon is standalone accessible. Defaults to true when
   * `accessibilityLabel` is set; `false` explicitly keeps the glyph out of
   * the accessibility tree (the same posture `decorative` declares).
   */
  accessible?: boolean;
  /**
   * Optional testID.
   */
  testID?: string;
}

// ============================================================================
// THE STATE-CHANGE TRANSITION
// ============================================================================
/**
 * A state-bearing icon changes face when the user acts: `heart-outline` becomes
 * `heart` because they pressed Save. Those are two different pictures in the font, and
 * with nothing between them the mark the user just caused blinks into existence.
 *
 * AGENTS.md §17 lists "watch icon state transition" as encouraged motion and §27.9
 * classifies like/save/follow as S1 — visual state change, no haptic. The reference
 * trees do this with compiled animation: the extracted apps ship 25–52 animated-vector
 * drawables and 242–1,013 `objectAnimator` elements each
 * (.flagship/metrics/reference-icon-assets-wave66.json). This app animated two icon
 * files, and its creator control already transitions its selected backplate
 * (creator/controls/CreatorIconButton.tsx:136) while the shared one cut. That is the
 * §4 "inconsistent primitives" defect, so it is closed here, in the shared primitive,
 * where 52 state-declaring call sites reach it instead of each screen compensating.
 *
 * Timing and amplitude come from the published system, not invented here. Design.md
 * `interaction-physics.selection-change` (:208) publishes "State fill/icon change is
 * immediate or 120-180ms", and Design.md's Look action-row spec (:702) publishes the
 * committed-state glyph as "outline → filled … spring scale 1.2 → 1.0 over
 * `Duration.fast`". So: the peak is applied at the state change and released back to
 * rest on `Motion.spring.settle` — `motionTokens.ts`'s no-overshoot spring (damping 24,
 * stiffness 240, §27.3), the same spring AppIconButton's press-release already returns
 * on. §27.9 puts like/save/follow at S1 — a visual state change with no celebration —
 * which is why this releases on `settle` rather than `success` and why nothing here
 * pulses or bounces.
 *
 * One amplitude is an addition rather than a published value, and §29 requires it to be
 * documented:
 *   0.78 — a 22% opacity dip at the peak. The published rule covers scale only, but a
 *          font glyph swaps between two different outlines, and without a dip the cut
 *          still reads as a flicker. Below ~0.70 it stops reading as a state change and
 *          starts reading as a flicker; it has not been looked at on a device.
 * The open question this file cannot answer without a render is whether 1.2 is right on
 * a tab-bar glyph: Design.md:702 publishes it for a like/save action, and the same
 * state mechanism serves nine tab-bar asks. If the device says the tab icons are too
 * loud, the fix is to split the published rule by significance tier (§27.9 S0/S1) and
 * change the spec, not to give this component a private number.
 *
 * What this deliberately does not do — a scope, not an oversight:
 *   - It reaches only a *declared live state* (`focused`), the prop this file documents
 *     as what "the tab bar and every like/save toggle use". A static `variant="filled"`
 *     glyph cannot change face at runtime, so it is never wrapped: the ~2,400 static
 *     glyphs and their 195 fixed-filled asks keep the exact code path and cost they had.
 *   - The house-drawn family returns earlier in this component (the `isHouseGlyphName`
 *     branch) and is untouched: its selected state is described there as the same
 *     drawing at a different weight, so any transition for it belongs to that owner.
 *     Recorded as open in .flagship/editor-creator-audit.md.
 *   - Nothing animates on first paint (§16): the effect skips its first run, so a list
 *     mounting forty saved cards does not animate forty hearts.
 */
const STATE_SWAP_SCALE_PEAK = 1.2;
const STATE_SWAP_OPACITY_DIP = 0.78;

const AnimatedGlyphBox = Reanimated.createAnimatedComponent(View);

interface StateSwapBoxProps {
  /** The resolved glyph name. Its identity changing IS the state change. */
  faceKey: string;
  children: React.ReactNode;
}

function StateSwapBox({ faceKey, children }: StateSwapBoxProps) {
  const reduceMotion = useReducedMotion();
  const settle = useSharedValue(0);
  const firstPaint = useRef(true);

  useEffect(() => {
    // First paint is not a state change.
    if (firstPaint.current) {
      firstPaint.current = false;
      return;
    }
    if (reduceMotion) {
      // Design.md:209 — reduced motion takes the instant state, so the face still
      // changes and nothing travels.
      settle.value = 0;
      return;
    }
    // The peak arrives with the state change itself; only the release is animated,
    // and it releases on the no-overshoot settle so nothing bounces (§17).
    settle.value = 1;
    settle.value = withSpring(0, Motion.spring.settle);
  }, [faceKey, reduceMotion, settle]);

  const animatedStyle = useAnimatedStyle(() => {
    const t = settle.value;
    if (t === 0) return {};
    return {
      opacity: 1 - (1 - STATE_SWAP_OPACITY_DIP) * t,
      transform: [{ scale: 1 + (STATE_SWAP_SCALE_PEAK - 1) * t }],
    };
  });

  // The box is layout-neutral: no padding, no size, no radius. It exists so the
  // swap has something to animate, and it stays out of the accessibility tree
  // because the glyph or the control it sits inside already carries the label.
  return (
    <AnimatedGlyphBox
      style={animatedStyle}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {children}
    </AnimatedGlyphBox>
  );
}

export const AppIcon = memo(function AppIcon({
  concept,
  name,
  size = 'md',
  color = 'textPrimary',
  colorRole,
  variant = 'outline',
  focused,
  opticalCenter = true,
  style,
  glyphStyle,
  decorative,
  indicator = false,
  indicatorColor = 'danger',
  accessibilityLabel,
  accessible,
  testID,
}: AppIconProps) {
  const { colors } = useAppTheme();

  // 1. Resolve numeric point size
  const resolvedSize: number =
    typeof size === 'number'
      ? size
      : IconSize[size] ?? IconSize.md;

  // 1a. A status noun is a claim about an object — "this is protected", "this is
  // verified" — and the mark carrying the claim is only worth drawing where it can be
  // read. Three measurements agree on where that is (the full numbers are recorded at
  // components/common/HouseGlyphs.tsx:531 and in theme/iconTokens.ts): the reference
  // apps author their status nouns at 21–24dp and 16dp and almost never at 12dp or
  // 14dp; this product's three authored families agree to 0.02pt only from 16pt up;
  // and the house ladder cannot reach its own 1.35pt floor below ~15.4pt. So a
  // request under ICON_STATUS_MIN_SIZE is answered at that size rather than drawn
  // unreadable. The 21 call sites that asked for 12pt or 14pt were corrected to ask
  // for IconSize.sm instead, so this bound is the backstop, not the mechanism the
  // layout is written against.
  // A suffixed platform name (`search-outline`, `bag-outline`) still asks for
  // the object, not the style: the house layer owns the object, and its
  // outline/filled pair is the style. Stripping the suffix lets every
  // `-outline` call site of a house noun render the house drawing without
  // touching hundreds of call sites — the resolver is the source of truth for
  // which family answers, so the answer stays one family.
  const baseGlyphName = typeof name === 'string'
    ? name.replace(/-(outline|filled|sharp)$/, '')
    : name;
  const askedFor = concept
    ? // A concept that is itself a house noun (`bell`, `message`, `search`,
      // `bag`, `offer`, …) is answered by the house layer directly — the same
      // door the `name` path below uses. Without this, concept="bell" resolved
      // through ConceptAliasMap to the Ionicons word `notifications` and the
      // house `bell` drawing sat unused (icon audit: the highest-visibility
      // fall-through was the HomeHeader bell). Concepts that are NOT house
      // nouns still route through ConceptAliasMap (e.g. `cart` → `bag`).
      isHouseGlyphName(concept)
        ? (concept as string)
        : ConceptAliasMap[concept]
    : isHouseGlyphName(name)
      ? (name as string)
      : isHouseGlyphName(baseGlyphName)
        ? (baseGlyphName as string)
        : undefined;
  // A status claim is held to the size floor whether this product drew the glyph or the shared family
  // did. `askedFor` is only defined for a concept or a house noun, so on its own it cannot see a raw
  // platform name — which is how the 269 measured usages of state chrome (offline cloud, alert
  // circle, confirm check) sat outside the rule that exists to keep a claim readable. The drawing
  // stays where it is: houseNounGlyphs.test.tsx is right that a universal idea must not be
  // house-drawn. The standard does not have to travel with the drawing.
  const isStatusNoun =
    (askedFor !== undefined && (HOUSE_STATUS_NOUNS as readonly string[]).includes(askedFor)) ||
    isStatusRequestName(askedFor) ||
    isStatusRequestName(name);
  const drawnSize = isStatusNoun ? Math.max(ICON_STATUS_MIN_SIZE, resolvedSize) : resolvedSize;

  // 2. Resolve color — a stated role outranks a raw value, the way a Gestalt
  // `p` is the whole color field rather than an overload of it.
  const resolvedColor: string = colorRole
    ? (colors[IconColorRoleMap[colorRole]] as string)
    : typeof color === 'string' && color in colors
      ? (colors[color as keyof ThemeColors] as string)
      : color;

  const resolvedIndicatorColor: string =
    typeof indicatorColor === 'string' && indicatorColor in colors
      ? (colors[indicatorColor as keyof ThemeColors] as string)
      : indicatorColor;

  // 3. Resolve glyph name
  const effectiveVariant = focused ? 'filled' : variant;

  // 3a. A noun this product drew is answered by the house layer before the
  // borrowed family is consulted. Whichever way a surface asked — by concept or
  // by name — the same noun gets the same drawing, and its selected state is the
  // same drawing at a different weight rather than a different picture.
  // `opticalCenter` does not apply here: these were composed on the grid, so
  // their mass is already where it was placed.
  const isAccessible = accessible ?? Boolean(accessibilityLabel);
  // A glyph is presentational unless it declares otherwise: the control it
  // sits inside owns the label. Hiding is the default posture, not the
  // `decorative` opt-in it used to be — see the `decorative` prop docs for
  // the PUA-codepoint defect this closes and the wrapped path's existing
  // `no-hide-descendants` behaviour it aligns with. An explicit label (or
  // `accessible`) always wins, so `decorative` can never mute a labelled
  // glyph.
  const hiddenFromAccessibility = !isAccessible;

  // A composed indicator dot — the Gestalt Indicator, decoration for the icon
  // that carries it. Never announces itself; meaning lives on the icon's or
  // the control's label.
  const showIndicator = Boolean(indicator);
  const dotSize = Math.max(6, Math.round(drawnSize * 0.3));
  const indicatorDot = showIndicator ? (
    <View
      style={[
        styles.indicator,
        {
          width: dotSize,
          height: dotSize,
          // A circle is a named shape (`Radius.full`), not halved arithmetic.
          borderRadius: Radius.full,
          backgroundColor: resolvedIndicatorColor,
          borderColor: colors.surface,
        },
      ]}
      accessible={false}
      accessibilityElementsHidden={true}
      importantForAccessibility="no-hide-descendants"
      testID={testID ? `${testID}-indicator` : undefined}
    />
  ) : null;

  if (askedFor && isHouseGlyphName(askedFor)) {
    const glyph = HOUSE_GLYPHS[askedFor][effectiveVariant]({
      size: drawnSize,
      color: resolvedColor,
      knockout: colors.textInverse,
      style,
      decorative,
      accessible,
      accessibilityLabel,
      testID,
    });
    if (!indicatorDot) {
      return glyph;
    }
    return (
      // Neutral wrapper: the glyph keeps its own accessibility declaration and
      // the dot hides itself — the box is layout only.
      <View style={styles.container}>
        {glyph}
        {indicatorDot}
      </View>
    );
  }

  let resolvedGlyph: string;

  if (concept) {
    // Preferred path — semantic concept from the icon registry.
    resolvedGlyph = getIconName(concept, effectiveVariant === 'filled');
  } else if (name) {
    // Legacy path — semantic name from iconTokens or raw Ionicons glyph.
    if (name in SemanticIconMap) {
      const semanticDef = (SemanticIconMap as Record<string, SemanticIconDef>)[name];
      resolvedGlyph = semanticDef?.[effectiveVariant] ?? name;
    } else {
      // Raw Ionicons name. With no declared state the name passes through
      // untouched — resting call sites keep their glyph. Once state IS
      // declared (`focused` set, or `variant='filled'`) the name resolves
      // through the state-grammar pair table: the outline member at rest,
      // the filled one when active. Before the pair table existed a state
      // prop on a raw name was a silent no-op — the dead `variant='filled'`
      // sites the R5 audit (§4d) counted were reaching for exactly this.
      const stateDeclared = focused !== undefined || variant === 'filled';
      resolvedGlyph = stateDeclared
        ? resolveIconName(name, { active: effectiveVariant === 'filled' })
        : name;
    }
  } else {
    resolvedGlyph = 'help-outline';
  }

  // 4. Resolve optical centroid offset
  const offset = opticalCenter ? IconOpticalOffset[resolvedGlyph] : undefined;
  const isOffsetNeeded = offset && (offset.x !== 0 || offset.y !== 0);

  const iconElement = (
    <Ionicons
      name={resolvedGlyph as any}
      size={drawnSize}
      color={resolvedColor}
      style={glyphStyle}
      testID={testID}
      accessibilityElementsHidden={hiddenFromAccessibility}
      importantForAccessibility={hiddenFromAccessibility ? 'no-hide-descendants' : 'auto'}
    />
  );

  // A declared live state is the only path that can change face at runtime, so it is
  // the only path that carries the transition. Every other glyph returns the element
  // it always returned, with no extra node and no animated value.
  const glyphElement = focused === undefined ? (
    iconElement
  ) : (
    <StateSwapBox faceKey={resolvedGlyph}>{iconElement}</StateSwapBox>
  );

  if (!isOffsetNeeded && !style && !isAccessible && !indicatorDot) {
    return glyphElement;
  }

  const offsetTransform = isOffsetNeeded
    ? [{ translateX: offset.x * (drawnSize / 24) }, { translateY: offset.y * (drawnSize / 24) }]
    : undefined;

  return (
    <View
      style={[
        styles.container,
        offsetTransform ? { transform: offsetTransform } : undefined,
        style,
      ]}
      accessible={isAccessible}
      accessibilityRole={isAccessible ? 'image' : undefined}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={isAccessible ? 'yes' : 'no-hide-descendants'}
    >
      {glyphElement}
      {indicatorDot}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  indicator: {
    position: 'absolute',
    top: -1,
    right: -1,
    // A thin surface ring keeps the dot legible over imagery — the same
    // separation the badge pill gets on AppIconButton.
    borderWidth: Stroke.standard,
  },
});
