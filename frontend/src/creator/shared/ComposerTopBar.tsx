/**
 * ComposerTopBar — the one standard composer top-bar chrome template.
 *
 * Reverse-engineered grammar (IG story composer / Snap preview / Depop
 * listing composer; evidence: .flagship/oct26-chrome-audit,
 * .flagship/oct13-snapchat/04-capture-review.xml): a transparent overlay
 * bar floating over the canvas on the Scrim.top gradient.
 *
 *   Default:      Back (X) + dirty pip · ghost context actions · Undo ·
 *                 Redo — grouped centre | trailing actions · primary pill
 *   Selection:    Done — centre · Undo · More (overflow)
 *   Multi-select: Done · "N selected" badge · Select all
 *
 * One geometry contract, shared by every control in the bar:
 *   - Glyph buttons declare a Control.hit (44pt) box and reach the 48pt
 *     preferred target through HitSlop.around(Control.hit) — the derived
 *     remainder, not a hand-written slop.
 *   - Glyphs render at Control.icon (22pt = IconSize.standard).
 *   - The primary CTA draws Control.chrome (36pt) of pill chrome with a
 *     64pt min-width (m3_btn_dialog_btn_min_width is named in all four
 *     reference resource tables) and reaches 48pt via HitSlop.chrome.
 *   - Secondary affordances (save draft, audio, select-all) are ghost:
 *     a transparent box carrying a scrim glyph — legibility comes from
 *     the scrim, not from a backplate.
 *
 * The bar recedes during active layer manipulation: the parent passes a
 * Reanimated `chromeFadeStyle` (animated opacity) and `isManipulating`,
 * which gates pointer events while the chrome is dimmed. That gate is
 * part of the chrome contract (E1) — wrappers must pass both through.
 */
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  type ViewStyle,
} from 'react-native';
import Reanimated, { type useAnimatedStyle } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { AppIcon } from '../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../controls/CreatorGlyph';
import {
  Control,
  FontFamily,
  HitSlop,
  IconGrammar,
  PressScale as PressFeedback,
  Scrim,
  Space,
  ZIndex,
} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import type { ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AnimatedPressable } from '../../components/AnimatedPressable';

// ── Geometry constants ───────────────────────────────────────────────

/** The bar band: a Control.row target band plus Space.xs of air — the
 *  52pt both composers already drew. */
const BAR_HEIGHT = Control.row + Space.xs; // 52

/** Glyph buttons draw a Control.hit box; the slop derives the remainder
 *  up to the 48pt preferred target every reference APK names. */
const CHROME_HIT_SLOP = HitSlop.around(Control.hit); // 2 → 48pt total

/** The primary pill draws Control.chrome of visible chrome; the slop
 *  lifts it to the same 48pt target. */
const PILL_HIT_SLOP = HitSlop.chrome; // 6 → 48pt total

/** Disabled chrome glyph opacity — the quiet state both composers now
 *  agree on. */
const DISABLED_OPACITY = 0.3;

// ── Shared styles ────────────────────────────────────────────────────

export const composerChromeStyles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: ZIndex.sticky,
  },
  bar: {
    height: BAR_HEIGHT,
    paddingHorizontal: Space.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  /** Ghost icon control — transparent box, scrim glyph, no backplate. */
  iconButton: {
    minWidth: Control.hit,
    height: Control.hit,
    paddingHorizontal: Space.xs,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: RadiusRoleValue.pillAvatar,
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  /** Centre slot — context actions sit left of the undo/redo pair. */
  centerGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    flex: 1,
    justifyContent: 'center',
  },
  rightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  /** Centred cell between Done and the right cluster (selection modes). */
  center: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    flex: 1,
    justifyContent: 'center',
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  doneText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
  },
  selectionBadge: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    borderRadius: RadiusRoleValue.pillAvatar,
  },
  selectionBadgeText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.body.size,
  },
  /** Primary publish/next CTA — brand pill, 36pt drawn chrome inside the
   *  48pt reach. 64pt min-width is the button minimum every reference
   *  resource table names (m3_btn_dialog_btn_min_width). */
  primaryPill: {
    height: Control.chrome,
    minWidth: 64,
    paddingHorizontal: Space.md,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: RadiusRoleValue.pillAvatar,
  },
  primaryPillText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
  },
  /** Dirty pip tucked under the trailing edge of the back glyph. */
  unsavedDot: {
    width: Space.xsSm,
    height: Space.xsSm,
    borderRadius: RadiusRoleValue.pillAvatar,
    marginLeft: -Space.xs,
    marginTop: Space.xsSm,
  },
  autosaveStatus: {
    position: 'absolute',
    top: Space.xxs,
    right: Space.xxs,
  },
});

// ── Primitives ───────────────────────────────────────────────────────

export interface ComposerIconButtonProps {
  onPress?: () => void;
  disabled?: boolean;
  busy?: boolean;
  /** Merged over the ghost box (disabled opacity, etc.). */
  style?: ViewStyle;
  /** Accessibility label — required; every chrome control is named. */
  label: string;
  hint?: string;
  children: React.ReactNode;
}

/** The standard ghost chrome button: transparent Control.hit box, shared
 *  hit-slop, shared a11y grammar, shared press scale. */
export function ComposerIconButton({
  onPress,
  disabled,
  busy,
  style,
  label,
  hint,
  children,
}: ComposerIconButtonProps) {
  return (
    <AnimatedPressable
      onPress={onPress}
      disabled={disabled}
      style={style ? [composerChromeStyles.iconButton, style] : composerChromeStyles.iconButton}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy }}
      hitSlop={CHROME_HIT_SLOP}
    >
      {children}
    </AnimatedPressable>
  );
}

/** The quiet autosave affordance: a 12pt spinner while a save is in
 *  flight and — where the composer tracks a save timestamp — a brief
 *  check after it lands. Silent by design: no toast, no motion. */
export function ComposerAutosaveAffordance({
  isSaving,
  showSavedCheck,
  colors,
}: {
  isSaving: boolean;
  showSavedCheck?: boolean;
  colors: ThemeColors;
}) {
  if (!isSaving && !showSavedCheck) return null;
  return (
    <View
      style={composerChromeStyles.autosaveStatus}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {isSaving
        ? <ActivityIndicator size={12} color={colors.scrimTextSecondary} />
        : <AppIcon name="checkmark-circle" size="micro" color="scrimTextSecondary" decorative />}
    </View>
  );
}

// ── The template ─────────────────────────────────────────────────────

export type ComposerTopBarMode = 'default' | 'selection' | 'multiSelect';

export interface ComposerTopBarProps {
  colors: ThemeColors;
  /** Top safe-area inset (padding above the bar). */
  topInset: number;
  /** Reanimated animated opacity — fades the chrome during manipulation. */
  chromeFadeStyle: ReturnType<typeof useAnimatedStyle>;
  /** Whether the chrome ignores touches (layer being dragged). */
  isManipulating: boolean;
  /** Which chrome grammar to render. */
  mode: ComposerTopBarMode;

  // ── Default mode ──
  /** Back affordance (truthful back — offers to save draft if dirty). */
  onBack?: () => void;
  /** Drives the dirty pip beside the back glyph. */
  isDirty?: boolean;
  /** Ghost context controls left of the undo/redo pair (save draft,
   *  audio mute, autosave indicator). Already-wrapped ComposerIconButton
   *  children — the template supplies position, not treatment. */
  contextActions?: React.ReactNode;
  /** Context controls left of the primary pill (e.g. instant cut). */
  trailingActions?: React.ReactNode;

  // ── Undo/redo pair (default mode; undo also in selection mode) ──
  onUndo?: () => void;
  canUndo?: boolean;
  undoLabel?: string | null;
  onRedo?: () => void;
  canRedo?: boolean;
  redoLabel?: string | null;

  // ── Selection + multi-select modes ──
  /** Done — exits the active selection mode. */
  onDone?: () => void;
  /** Accessibility hint for Done (mode-specific copy). */
  doneHint?: string;
  /** Overflow ("More") — selection mode. */
  onOverflow?: () => void;

  // ── Multi-select mode ──
  multiSelectCount?: number;
  onSelectAll?: () => void;

  // ── Primary CTA ──
  primaryLabel?: string;
  primaryHint?: string;
  primaryDisabled?: boolean;
  onPrimary?: () => void;
}

export function ComposerTopBar({
  colors,
  topInset,
  chromeFadeStyle,
  isManipulating,
  mode,
  onBack,
  isDirty = false,
  contextActions,
  trailingActions,
  onUndo,
  canUndo = false,
  undoLabel,
  onRedo,
  canRedo = false,
  redoLabel,
  onDone,
  doneHint,
  onOverflow,
  multiSelectCount = 0,
  onSelectAll,
  primaryLabel,
  primaryHint,
  primaryDisabled = false,
  onPrimary,
}: ComposerTopBarProps) {
  const { t } = useAppTranslation('creator');

  const doneButton = onDone ? (
    <ComposerIconButton
      onPress={onDone}
      label={t('common:buttons.done')}
      hint={doneHint}
    >
      <Text style={[composerChromeStyles.doneText, { color: colors.scrimTextPrimary }]}>
        {t('common:buttons.done')}
      </Text>
    </ComposerIconButton>
  ) : null;

  const undoButton = onUndo ? (
    <ComposerIconButton
      onPress={onUndo}
      disabled={!canUndo}
      style={{ opacity: canUndo ? 1 : DISABLED_OPACITY }}
      label={t('composer.undo')}
      hint={undoLabel ? t('composer.undoNamed', { label: undoLabel }) : t('composer.undoHint')}
    >
      <CreatorGlyph name="undo" size={IconGrammar.standard} color={colors.scrimTextPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
    </ComposerIconButton>
  ) : null;

  const redoButton = onRedo ? (
    <ComposerIconButton
      onPress={onRedo}
      disabled={!canRedo}
      style={{ opacity: canRedo ? 1 : DISABLED_OPACITY }}
      label={t('composer.redo')}
      hint={redoLabel ? t('composer.redoNamed', { label: redoLabel }) : t('composer.redoHint')}
    >
      <CreatorGlyph name="redo" size={IconGrammar.standard} color={colors.scrimTextPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
    </ComposerIconButton>
  ) : null;

  const overflowButton = onOverflow ? (
    <ComposerIconButton
      onPress={onOverflow}
      label={t('composer.moreOptions')}
      hint={t('composer.moreOptionsHint')}
    >
      {/* The bar already draws its authored undo and redo here; the overflow control is the same
          control family at the same optical size, so it draws the authored noun too, at the weight
          this bar carries (AGENTS.md §4 icon grammar). */}
      <CreatorGlyph name="more" size={IconGrammar.standard} color={colors.scrimTextPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
    </ComposerIconButton>
  ) : null;

  const primaryButton = onPrimary && primaryLabel ? (
    <AnimatedPressable
      onPress={onPrimary}
      disabled={primaryDisabled}
      style={[composerChromeStyles.primaryPill, { backgroundColor: colors.brand, opacity: primaryDisabled ? 0.5 : 1 }]}
      accessibilityRole="button"
      accessibilityLabel={primaryLabel}
      accessibilityHint={primaryHint}
      accessibilityState={{ disabled: primaryDisabled }}
      scaleValue={PressFeedback.tap}
      hitSlop={PILL_HIT_SLOP}
    >
      <Text style={[composerChromeStyles.primaryPillText, { color: colors.textInverse }]}>{primaryLabel}</Text>
    </AnimatedPressable>
  ) : null;

  return (
    <Reanimated.View
      style={[composerChromeStyles.container, { paddingTop: topInset }, chromeFadeStyle]}
      pointerEvents={isManipulating ? 'none' : 'auto'}
    >
      <LinearGradient
        colors={Scrim.top.colors}
        locations={Scrim.top.locations}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={composerChromeStyles.bar}>
        <View style={composerChromeStyles.row}>
          {mode === 'multiSelect' ? (
            /* Multi-select: Done · "N selected" · Select all */
            <>
              {doneButton}
              <View style={composerChromeStyles.center}>
                <View style={[composerChromeStyles.selectionBadge, { backgroundColor: colors.brand }]}>
                  <Text style={[composerChromeStyles.selectionBadgeText, { color: colors.textInverse }]}>
                    {t('composer.selectedCount', { count: multiSelectCount })}
                  </Text>
                </View>
              </View>
              <View style={composerChromeStyles.right}>
                {onSelectAll ? (
                  <ComposerIconButton
                    onPress={onSelectAll}
                    label={t('composer.selectAll')}
                    hint={t('composer.selectAllHint')}
                  >
                    <AppIcon name="checkmark-done-outline" size="standard" color="scrimTextPrimary" decorative />
                  </ComposerIconButton>
                ) : null}
                {primaryButton}
              </View>
            </>
          ) : mode === 'selection' ? (
            /* Selection: Done · Undo · More — undo stays reachable while
               a layer is selected; hiding it forces the user to deselect
               just to revert the last edit. */
            <>
              {doneButton}
              <View style={composerChromeStyles.center} />
              <View style={composerChromeStyles.right}>
                {undoButton}
                {overflowButton}
                {primaryButton}
              </View>
            </>
          ) : (
            /* Default: Back · context actions · Undo · Redo | trailing · primary */
            <>
              <View style={composerChromeStyles.leftGroup}>
                {onBack ? (
                  <ComposerIconButton
                    onPress={onBack}
                    label={t('composer.closeEditor')}
                    hint={t('composer.closeEditorHint')}
                  >
                    <AppIcon concept="close" size="standard" color="scrimTextPrimary" decorative />
                  </ComposerIconButton>
                ) : null}
                {isDirty ? (
                  <View style={[composerChromeStyles.unsavedDot, { backgroundColor: colors.scrimTextPrimary }]} />
                ) : null}
              </View>

              <View style={composerChromeStyles.centerGroup}>
                {contextActions}
                {undoButton}
                {redoButton}
              </View>

              <View style={composerChromeStyles.rightGroup}>
                {trailingActions}
                {primaryButton}
              </View>
            </>
          )}
        </View>
      </View>
    </Reanimated.View>
  );
}
