/**
 * OverflowMenu — floating overflow menu for the Creator Studio top bar.
 *
 * Extracted from CreatorStudioShell.tsx as part of the component split.
 * Contains the OverflowItem sub-component and the main OverflowMenu
 * component that renders undo/redo, preview, mention/look/stickers,
 * layers, templates, drafts, and settings actions.
 *
 * @module OverflowMenu
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Space, Radius, Typography, Elevation, Control, ZIndex } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { CreatorGlyph, IONICONS_MATCH_STROKE, type CreatorGlyphName } from '../controls/CreatorGlyph';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AnimatedPressable } from '../../components/AnimatedPressable';

// ── Overflow menu item ─────────────────────────────────────────────
// Canonical overflow row used by the Studio overflow menu, the Poster
// composer overflow sheet, and the Look composer overflow menu.
// Supports both Ionicons (icon) and CreatorGlyph (glyph) so creative
// tools that use custom SVG glyphs in the rail also show their glyph
// in the overflow menu — not a silently-dropped fallback.
// When `colors` is provided, text/icon use theme tokens; otherwise the
// row renders white-on-dark (poster/look full-bleed chrome).

export interface OverflowItemProps {
  icon: string;
  glyph?: CreatorGlyphName;
  label: string;
  colors?: ThemeColors;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  selected?: boolean;
}

export const OverflowItem = React.memo(function OverflowItem({
  icon,
  glyph,
  label,
  colors: propColors,
  onPress,
  disabled = false,
  danger = false,
  selected = false }: OverflowItemProps) {
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');
  const { colors: themeColors } = useAppTheme();
  const colors = propColors ?? themeColors;
  const contentColor = disabled
    ? colors.textMuted
    : danger
      ? colors.dangerText
      : colors.textPrimary;
  return (
    <AnimatedPressable
      onPress={() => {
        if (disabled) return;
        haptic.selection();
        onPress();
      }}
      disabled={disabled}
      style={[styles.overflowItem, disabled ? { opacity: 0.4 } : {}]}
      accessibilityLabel={label}
      accessibilityHint={t('overflowMenu.itemHint')}
      accessibilityRole="menuitem"
      accessibilityState={selected ? { selected: true } : disabled ? { disabled: true } : undefined}
      
    >
      {glyph ? (
        <CreatorGlyph name={glyph} size={IconSize.lg} color={contentColor} strokeWidth={IONICONS_MATCH_STROKE} selected={selected} />
      ) : (
        <AppIcon name={icon} size={IconSize.lg} color={contentColor} opticalCenter={true} accessible={false} />
      )}
      <Text style={[styles.overflowItemText, { color: contentColor }]}>
        {label}
      </Text>
      {selected && (
        <AppIcon name="check" size={IconSize.md} color={contentColor} opticalCenter={true} accessible={false} />
      )}
    </AnimatedPressable>
  );
});

// ── Overflow menu props ────────────────────────────────────────────
export interface OverflowMenuProps {
  visible: boolean;
  onClose: () => void;
  /** Top offset for the menu position (typically insets.top + 52) */
  top: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onPreview: () => void;
  onMention: () => void;
  isLook: boolean;
  onLook: () => void;
  onStickers: () => void;
  onLayers: () => void;
  onTemplates: () => void;
  onDrafts: () => void;
  onSettings: () => void;
  /** Whether the safe-zone overlay is currently visible */
  safeZoneVisible: boolean;
  /** Toggle the safe-zone overlay on the canvas */
  onToggleSafeZone: () => void;
}

// ── Component ──────────────────────────────────────────────────────
export function OverflowMenu({
  visible,
  onClose,
  top,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onPreview,
  onMention,
  isLook,
  onLook,
  onStickers,
  onLayers,
  onTemplates,
  onDrafts,
  onSettings,
  safeZoneVisible,
  onToggleSafeZone }: OverflowMenuProps) {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();

  if (!visible) return null;

  return (
    // The scrim has to be the menu's SIBLING, not its ancestor. A Pressable is an
    // accessibility element that groups its children, so wrapping the menu in the
    // scrim made VoiceOver announce the whole menu as one "Close menu" button —
    // Undo, Redo, Preview, Layers, Templates, Drafts and Settings were unreachable.
    // Modal isolation also belongs on the wrapper: its siblings are the composer
    // chrome the menu covers, whereas the menu itself has no siblings to hide.
    <View style={styles.overflowBackdrop} accessibilityViewIsModal>
      <AnimatedPressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityLabel={t('overflowMenu.closeA11y')}
        accessibilityRole="button"
        accessibilityHint={t('overflowMenu.closeHint')}
      />
      <View
        style={[
          styles.overflowMenu,
          {
            backgroundColor: colors.surfaceElevated,
            borderColor: colors.border,
            top,
            right: 12 },
        ]}
        accessibilityRole="menu"
      >
        <OverflowItem
          icon="arrow-undo"
          glyph="undo"
          label={t('overflowMenu.undo')}
          disabled={!canUndo}
          colors={colors}
          onPress={onUndo}
        />
        <OverflowItem
          icon="arrow-redo"
          glyph="redo"
          label={t('overflowMenu.redo')}
          disabled={!canRedo}
          colors={colors}
          onPress={onRedo}
        />
        <View style={[styles.overflowDivider, { backgroundColor: colors.border }]} />
        <OverflowItem
          icon="eye-outline"
          label={t('overflowMenu.preview')}
          colors={colors}
          onPress={onPreview}
        />
        <OverflowItem
          icon={safeZoneVisible ? 'scan-circle-outline' : 'scan-outline'}
          glyph="safe-zone"
          selected={safeZoneVisible}
          label={safeZoneVisible ? t('overflowMenu.safeZoneOn') : t('overflowMenu.safeZone')}
          colors={colors}
          onPress={onToggleSafeZone}
        />
        <OverflowItem
          icon="at-outline"
          label={t('overflowMenu.mention')}
          colors={colors}
          onPress={onMention}
        />
        {isLook ? (
          <OverflowItem
            icon="shirt-outline"
            label={t('overflowMenu.look')}
            colors={colors}
            onPress={onLook}
          />
        ) : (
          <OverflowItem
            icon="happy-outline"
            label={t('overflowMenu.stickers')}
            colors={colors}
            onPress={onStickers}
          />
        )}
        <View style={[styles.overflowDivider, { backgroundColor: colors.border }]} />
        <OverflowItem
          icon="layers-outline"
          glyph="layers"
          label={t('overflowMenu.layers')}
          colors={colors}
          onPress={onLayers}
        />
        <OverflowItem
          icon="grid-outline"
          label={t('overflowMenu.templates')}
          colors={colors}
          onPress={onTemplates}
        />
        <OverflowItem
          icon="document-text-outline"
          label={t('draftList.title')}
          colors={colors}
          onPress={onDrafts}
        />
        <View style={[styles.overflowDivider, { backgroundColor: colors.border }]} />
        <OverflowItem
          icon="settings-outline"
          label={t('overflowMenu.settings')}
          colors={colors}
          onPress={onSettings}
        />
      </View>
    </View>
  );
}

export default OverflowMenu;

// ── Styles ─────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  overflowBackdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: ZIndex.dropdown }, // menu stratum: above sticky chrome, below modal sheets
  overflowMenu: {
    position: 'absolute',
    minWidth: 220,
    // A menu that floats above the page is the named elevatedPanel shape
    // (16) — not the content-block radius — and casts the floating shadow.
    borderRadius: Radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: Space.xs,
    ...Elevation.floating },
  overflowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smMd,
    minHeight: Control.row },
  overflowItemText: {
    flex: 1,
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.bodyStrong.size },
  overflowDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Space.xs } });
