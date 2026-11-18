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
import React, { memo } from 'react';
import { View, StyleSheet, type StyleProp, type ViewStyle, type TextStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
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
  const askedFor = concept
    ? ConceptAliasMap[concept]
    : isHouseGlyphName(name)
      ? (name as string)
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

  if (!isOffsetNeeded && !style && !isAccessible && !indicatorDot) {
    return iconElement;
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
      {iconElement}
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
