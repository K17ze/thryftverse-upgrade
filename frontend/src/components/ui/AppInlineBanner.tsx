/**
 * AppInlineBanner — the shared inline status banner (Design.md "Inline status
 * banner micro spec", GAP-CMP-04).
 *
 * One component, five severity variants (info · success · warning · error ·
 * recommendation — the same closed variant family the reference systems name as
 * one `banner` component). It is the persistent status surface: transient
 * messages stay toasts, blocking ones stay sheets. It renders only from an
 * evidenced cause supplied by its consumer — never from a frontend default, and
 * never without copy.
 *
 * ── Placement grammars ─────────────────────────────────────────────────────
 * The three placements are not invented shapes; each is the exact geometry a
 * set of shipped banners already renders, named here so one primitive carries
 * all three:
 *
 *   'edge'   full-bleed head-of-section strip, surfaceAlt fill, bottom
 *            hairline borderSubtle.
 *            Source: components/chat/ChatBlockedBanner.tsx,
 *                    components/chat/ChatSafetyBanner.tsx.
 *   'ruled'  line status row, no fill, top+bottom hairline borderSubtle,
 *            regular-family body text.
 *            Source: components/catalogImport/ExtractionStatusBanner.tsx.
 *   'inset'  contained status card in the content flow: marginH md, radius
 *            Radius.md, full hairline in the severity border, subtle fill.
 *            Source: components/commerce/detail/CommerceDetailOfflineBanner.tsx,
 *                    components/commerce/detail/CommerceDetailFreshnessBanner.tsx,
 *                    components/checkout/CheckoutPartialDataBanner.tsx,
 *                    components/coown/CoOwnOfflineBanner.tsx.
 *
 * ── What consumers supply ──────────────────────────────────────────────────
 * Copy, severity, cause-derived action, and (optionally) the subject glyph.
 * Consumers never pass colours: the severity→token table below is the single
 * place severity is rendered. Copy is supplied as `message` (single block) or
 * `title` + `detail` (the inset pair). A banner with no copy renders nothing —
 * fail-closed per AGENTS.md §11.
 *
 * Icon ownership: the primitive owns the severity *default* glyph; a consumer
 * that has a subject-specific glyph (a blocked chat → lock, offline →
 * cloud-offline, a refresh failure → refresh-circle) passes `icon` /
 * `iconConcept`. Glyph sizes stay inside the inline-band the current consumers
 * render today (xs 14pt for edge/inset, compact 18pt for ruled rows). The
 * micro spec's 20pt leading glyph is a *restyle* change and belongs to the
 * render-backed pass — moving the band is then a one-line change of this
 * table, not a hunt across feature files.
 *
 * ── Extraction normalizations (no restyle pass claimed) ────────────────────
 * This component reproduces the sources' geometry exactly except four points,
 * each flagged for visual review when the surfaces are rendered (AGENTS.md §8
 * — extraction must not restyle):
 *   1. Checkout inset paddingVertical Space.smPlus → Space.sm (the other three
 *      inset consumers already share sm; checkout was the outlier).
 *   2. Checkout border Stroke.hairline (0.5pt) → StyleSheet.hairlineWidth
 *      (one hairline expression per grammar).
 *   3. CoOwnOffline title→detail gap Space.xxs → Space.xs / 4 (1px tighter).
 *   4. CoOwnOffline detail numberOfLines 1 → 2 (long "last synced" labels
 *      reflow instead of truncating).
 * Accessibility unification is an intentional improvement, not a restyle:
 * every banner now announces (role="alert" + polite live region, except a
 * whole-banner tap target which keeps role="button" with its composed label),
 * and every banner text carries maxFontSizeMultiplier — previously only the
 * chat banners did.
 *
 * Success and recommendation severities are reserved rows of the table: the
 * variant family is closed and named now so the next banner doesn't hand-
 * draw a sixth surface. No consumer renders them yet.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, FontFamily, HitSlop, Radius, Space, Stroke } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { IconSize, type IconConcept, type IoniconsGlyphName, type SemanticIconName } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';

export type AppInlineBannerSeverity = 'info' | 'success' | 'warning' | 'error' | 'recommendation';
export type AppInlineBannerPlacement = 'edge' | 'ruled' | 'inset';

export interface AppInlineBannerAction {
  label: string;
  onPress: () => void;
  /** Truthful disabled state (AGENTS.md §13). */
  disabled?: boolean;
  accessibilityHint?: string;
  /**
   * 'link'   — trailing inline text action inside the body paragraph (the
   *            chat unblock grammar).
   * 'button' — compact outlined action at the row end (the checkout grammar).
   * 'whole'  — the banner itself is the tap target for recovery (the
   *            refresh-failed grammar); keeps role="button" + composed label.
   */
  kind?: 'link' | 'button' | 'whole';
}

export interface AppInlineBannerProps {
  severity: AppInlineBannerSeverity;
  placement: AppInlineBannerPlacement;
  /** Lead line of the title/detail pair (inset grammar). */
  title?: string;
  /** Second line under the title. */
  detail?: string;
  /** Single-block copy — the edge/ruled grammar, or an inset with no title. */
  message?: string;
  /** Copy carrying amounts/counts draws tabular figures (checkout grammar). */
  numeric?: boolean;
  action?: AppInlineBannerAction;
  /** Subject-specific glyph override; omit → the severity default below. */
  icon?: SemanticIconName | IoniconsGlyphName;
  iconConcept?: IconConcept;
  /** Filled pair member (a consumer that renders a filled glyph today). */
  iconFilled?: boolean;
  /** Band override for the leading glyph; omit → the placement default. */
  iconSize?: 'xs' | 'sm' | 'compact';
  /** Live-polite announcement for state changes arriving in place. Default true. */
  announce?: boolean;
}

// Severity defaults are house glyphs; consumers override with the subject.
const SEVERITY_DEFAULT_GLYPH: Record<AppInlineBannerSeverity, IoniconsGlyphName> = {
  info: 'information-circle-outline',
  success: 'checkmark-circle-outline',
  warning: 'alert-circle-outline',
  error: 'alert-circle',
  // bulb, not sparkles: the gate bans the AI/magic metaphor (AGENTS.md §38.2)
  // and names bulb-outline as the concept='sparkle' glyph.
  recommendation: 'bulb-outline',
};

// The inline glyph band the migrated consumers render today.
const PLACEMENT_ICON_BAND: Record<AppInlineBannerPlacement, 'xs' | 'sm' | 'compact'> = {
  edge: 'xs',
  ruled: 'compact',
  inset: 'xs',
};

// Line clamps as extracted: chat strips clamp at 2, ruled status rows wrap
// freely, the checkout inset message clamps at 3.
const PLACEMENT_LINES: Record<AppInlineBannerPlacement, number | undefined> = {
  edge: 2,
  ruled: undefined,
  inset: 3,
};

interface ResolvedSurface {
  fill: string | null;
  border: string;
  /** Leading glyph ink. */
  leadingInk: string;
  /** Primary text ink (edge/ruled body, inset title or untitled message). */
  primaryInk: string;
  /** Detail-line ink (inset only). */
  detailInk: string;
}

function severityText(severity: AppInlineBannerSeverity, colors: ThemeColors): string {
  switch (severity) {
    case 'warning':
      return colors.warningText;
    case 'error':
      return colors.dangerText;
    case 'success':
      return colors.successText;
    case 'recommendation':
      return colors.brand;
    case 'info':
    default:
      return colors.textSecondary;
  }
}

function severitySubtle(severity: AppInlineBannerSeverity, colors: ThemeColors): string {
  switch (severity) {
    case 'warning':
      return colors.warningSubtle;
    case 'error':
      return colors.dangerSubtle;
    case 'success':
      return colors.successSubtle;
    case 'recommendation':
      return colors.brandSubtle;
    case 'info':
    default:
      return colors.surfaceAlt;
  }
}

function severityBorder(severity: AppInlineBannerSeverity, colors: ThemeColors): string {
  switch (severity) {
    case 'warning':
      return colors.warningBorder;
    case 'error':
      return colors.dangerBorder;
    case 'success':
      return colors.successBorder;
    case 'recommendation':
      return colors.brandBorder;
    case 'info':
    default:
      return colors.border;
  }
}

function resolveSurface(
  severity: AppInlineBannerSeverity,
  placement: AppInlineBannerPlacement,
  colors: ThemeColors,
): ResolvedSurface {
  if (placement === 'edge') {
    // Chat strips: neutral fill regardless of severity; emphasis lives in the
    // glyph and text ink. Extracted from ChatBlockedBanner / ChatSafetyBanner.
    return severity === 'info'
      ? { fill: colors.surfaceAlt, border: colors.borderSubtle, leadingInk: colors.textMuted, primaryInk: colors.textSecondary, detailInk: colors.textMuted }
      : { fill: colors.surfaceAlt, border: colors.borderSubtle, leadingInk: severityText(severity, colors), primaryInk: severityText(severity, colors), detailInk: colors.textSecondary };
  }
  if (placement === 'ruled') {
    // Line status rows: the row stays quiet (textSecondary); severity shows
    // only in the glyph. Extracted from ExtractionStatusBanner.
    return {
      fill: null,
      border: colors.borderSubtle,
      leadingInk: severity === 'info' ? colors.textMuted : severityText(severity, colors),
      primaryInk: colors.textSecondary,
      detailInk: colors.textMuted,
    };
  }
  // inset
  if (severity === 'info') {
    // Extracted from CommerceDetailFreshnessBanner "Updating": surfaceAlt with
    // the plain border, title textSecondary, detail textMuted.
    return { fill: colors.surfaceAlt, border: colors.border, leadingInk: colors.textSecondary, primaryInk: colors.textSecondary, detailInk: colors.textMuted };
  }
  return {
    fill: severitySubtle(severity, colors),
    border: severityBorder(severity, colors),
    leadingInk: severityText(severity, colors),
    primaryInk: severityText(severity, colors),
    detailInk: colors.textSecondary,
  };
}

export function AppInlineBanner({
  severity,
  placement,
  title,
  detail,
  message,
  numeric = false,
  action,
  icon,
  iconConcept,
  iconFilled,
  iconSize,
  announce = true,
}: AppInlineBannerProps) {
  const { colors } = useAppTheme();

  // Fail-closed: a banner with no copy describes no cause.
  if (!title && !message) return null;

  const surface = resolveSurface(severity, placement, colors);
  const band = iconSize ?? PLACEMENT_ICON_BAND[placement];
  const wholeAction = action?.kind === 'whole' ? action : null;
  // A link action nests in a text paragraph — it needs a message or a detail
  // line to live in. A title-only banner has no paragraph: use 'button'.
  const linkAction = !wholeAction && action?.kind === 'link' ? action : null;
  const buttonAction = !wholeAction && action?.kind === 'button' ? action : null;

  const containerInk =
    placement === 'edge'
      ? { backgroundColor: colors.surfaceAlt, borderBottomColor: colors.borderSubtle }
      : placement === 'ruled'
        ? { borderColor: colors.borderSubtle }
        : { backgroundColor: surface.fill ?? colors.surfaceAlt, borderColor: surface.border };

  const body = (
    <>
      {title ? (
        <Text
          style={[BODY_STYLE[placement].title, { color: surface.primaryInk }]}
          numberOfLines={placement === 'inset' ? 1 : 2}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {title}
        </Text>
      ) : null}
      {title && detail ? (
        <Text
          style={[BODY_STYLE[placement].detail, { color: surface.detailInk }]}
          numberOfLines={2}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {detail}
          {linkAction ? linkText(linkAction, colors) : null}
        </Text>
      ) : null}
      {!title ? (
        <Text
          style={[BODY_STYLE[placement].message, numeric && styles.numeric, { color: surface.primaryInk }]}
          numberOfLines={PLACEMENT_LINES[placement]}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {message}
          {linkAction ? linkText(linkAction, colors) : null}
        </Text>
      ) : null}
    </>
  );

  const children = (
    <>
      <AppIcon
        name={iconConcept ? undefined : (icon ?? SEVERITY_DEFAULT_GLYPH[severity])}
        concept={iconConcept}
        size={IconSize[band]}
        color={surface.leadingInk}
        variant={iconFilled ? 'filled' : undefined}
        decorative
      />
      {body}
      {buttonAction ? (
        <Pressable
          style={[styles.actionBox, { borderColor: surface.border, backgroundColor: colors.surface }]}
          onPress={buttonAction.onPress}
          disabled={buttonAction.disabled}
          hitSlop={{
            top: HitSlop.around(IconSize.compact),
            bottom: HitSlop.around(IconSize.compact),
            left: HitSlop.around(IconSize.compact),
            right: HitSlop.around(IconSize.compact),
          }}
          accessibilityRole="button"
          accessibilityLabel={buttonAction.label}
          accessibilityHint={buttonAction.accessibilityHint}
          accessibilityState={buttonAction.disabled ? { disabled: true } : undefined}
        >
          <Text style={[styles.actionText, { color: surface.primaryInk }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {buttonAction.label}
          </Text>
        </Pressable>
      ) : null}
    </>
  );

  if (wholeAction) {
    // The composed label reads exactly as the shipped refresh-failed banner
    // labelled itself: title, then the action sentence.
    const spokenLabel = [title, wholeAction.label].filter(Boolean).join('. ');
    return (
      <Pressable
        onPress={wholeAction.onPress}
        disabled={wholeAction.disabled}
        style={({ pressed }) => [ROW_GEOMETRY[placement], containerInk, pressed && !wholeAction.disabled && { opacity: 0.85 }]}
        accessibilityRole="button"
        accessibilityLabel={spokenLabel ? `${spokenLabel}.` : undefined}
        accessibilityHint={wholeAction.accessibilityHint}
        accessibilityState={wholeAction.disabled ? { disabled: true } : undefined}
      >
        {children}
      </Pressable>
    );
  }

  return (
    <View
      style={[ROW_GEOMETRY[placement], containerInk]}
      accessibilityRole="alert"
      accessibilityLiveRegion={announce ? 'polite' : undefined}
    >
      {children}
    </View>
  );
}

function linkText(action: NonNullable<AppInlineBannerProps['action']>, colors: ThemeColors) {
  return (
    <>
      {' '}
      <Text
        style={[styles.linkAction, { color: colors.textPrimary }]}
        onPress={action.onPress}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
      >
        {action.label}
      </Text>
    </>
  );
}

// ── Geometry ─────────────────────────────────────────────────────────────────
// Every number below is a transcription of an existing render, per the header
// table. Optical exceptions carry their reason inline (§29).
const ROW_GEOMETRY: Record<AppInlineBannerPlacement, ViewStyle> = {
  edge: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    // optical: chat rows read 5pt between glyph and text — `Space.xs + 1`
    // is the shipped value, not a rounding of the scale.
    gap: Space.xs + 1,
    paddingHorizontal: Space.md,
    // optical: 7pt keeps the text baseline inside a 16pt line box against
    // the bottom hairline — shipped value from ChatBlocked/ChatSafety.
    paddingVertical: Space.sm - 1,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  ruled: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  inset: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginHorizontal: Space.md,
    marginTop: Space.sm,
  },
};

const BODY_STYLE: Record<AppInlineBannerPlacement, { message: TextStyle; title: TextStyle; detail: TextStyle }> = {
  edge: {
    // The chat body Text sets no letterSpacing — meta's value is not applied
    // here because the shipped render does not apply it. Preserved verbatim.
    message: { flex: 1, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, fontFamily: TypographyV2.meta.fontFamily },
    title: { flex: 1, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, fontFamily: TypographyV2.meta.fontFamily },
    detail: { flex: 1, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, fontFamily: TypographyV2.meta.fontFamily },
  },
  ruled: {
    message: {
      flex: 1,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
    title: {
      flex: 1,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
    detail: {
      flex: 1,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
  },
  inset: {
    message: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.medium,
    },
    title: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.label.letterSpacing,
    },
    detail: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
  },
};

const styles = StyleSheet.create({
  // Checkout's message copy carries amounts — tabular figures (extracted).
  numeric: {
    fontVariant: ['tabular-nums'],
  },
  linkAction: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontWeight: '600',
  },
  // Registered in controlBoxContract.test.ts: a compact outlined action box
  // inside a padded inset banner — chromeCompact 32 is the checkout grammar.
  actionBox: {
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xs + 1, // optical: 5pt keeps the label centred in the 32pt box — shipped value
    borderRadius: RadiusRoleValue.compactControl,
    borderWidth: Stroke.standard,
    minHeight: Control.chromeCompact,
    justifyContent: 'center',
  },
  actionText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
  },
});

export default AppInlineBanner;
