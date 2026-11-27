/**
 * CaptureToolsSheet — bottom sheet containing the secondary camera tools.
 *
 * The default camera chrome shows only the essential capture controls
 * (Close, Flash, Gallery, Shutter, Flip, mode switch, zoom indicator).
 * Everything else lives here, behind a "Tools" button in the top bar:
 *
 *   - Timer (Off / 3s / 5s / 10s) — selectable chips
 *   - Grid overlay toggle
 *   - Hands-free capture toggle
 *   - Speed mode selector (0.3× / 1× / 2× / 3×)
 *   - Green screen (opens GreenScreenSheet)
 *   - Camera effects (expands to show CameraEffectBar inline)
 *   - Multi-capture toggle
 *
 * Each row is a 44pt+ touch target with an icon, label, and toggle/value.
 * Haptics fire on every interaction. Uses SheetContainer for the animated
 * bottom-sheet presentation (slide-up spring + backdrop fade).
 *
 * Per AGENTS.md §4: flat canvas, spacing, and hairlines — no card-on-card.
 * Per AGENTS.md §11: truthful UI — every toggle reflects real state.
 * Per AGENTS.md §13: 44pt touch targets, selected state uses shape.
 */
import React, { useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE, type CreatorGlyphName } from '../../controls/CreatorGlyph';
import {
  Space,
  Radius,
  FontFamily,
  Control } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { IconGrammar } from '../../../theme/designTokens';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { SheetContainer } from '../../shared/CreatorAnimations';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { CreatorSegmentControl } from '../../controls/CreatorSegmentControl';
import { useHaptic } from '../../../hooks/useHaptic';
import { CameraEffectBar, cameraEffectLabelKey } from './CameraEffectBar';
import type { CameraEffectId } from '../../core/camera/cameraEffects';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { isCapabilitySupported } from '../../capabilities/registry';

// ── Types ──────────────────────────────────────────────────────────

export type TimerOption = 0 | 3 | 5 | 10;

export interface CaptureToolsSheetProps {
  visible: boolean;
  onClose: () => void;
  // ── Timer ──
  timerOption: TimerOption;
  onTimerChange: (option: TimerOption) => void;
  // ── Grid ──
  showGrid: boolean;
  onToggleGrid: () => void;
  // ── Framing mode (brackets + crosshair) ──
  // Per AGENTS.md §4: brackets/crosshair are opt-in for ordinary capture.
  // Visual Search always shows framing guides regardless of this toggle.
  framingMode: boolean;
  onToggleFramingMode: () => void;
  // ── Live camera effects ──
  activeEffect: CameraEffectId;
  onEffectChange: (effect: CameraEffectId) => void;
  // ── Hands-free ──
  handsFreeMode: boolean;
  onToggleHandsFree: () => void;
  // ── Speed ──
  speedMode: string;
  onSpeedChange: (value: string) => void;
  // ── Green screen ──
  greenScreenActive: boolean;
  onOpenGreenScreen: () => void;
  // ── Multi-capture ──
  multiCaptureMode: boolean;
  onToggleMultiCapture: () => void;
  multiCaptureCount: number;
  hasCapturedUri: boolean;
  // ── Photobooth (N-shot strip) ──
  photoboothMode: boolean;
  onTogglePhotobooth: () => void;
  // ── Boomerang (forward+reverse clip) ──
  boomerangMode: boolean;
  onToggleBoomerang: () => void;
  // ── Layout mode (grid collage capture) ──
  layoutSize: number | null;
  onLayoutChange: (size: number | null) => void;
  // ── Mode gating ──
  isVisualSearch: boolean;
  // ── Recording state (disables some tools while recording) ──
  isRecording: boolean;
  /** Hide video-only tools until native video capture is fully contracted. */
  videoCaptureEnabled?: boolean;
}

// ── Constants ──────────────────────────────────────────────────────

// Timer values; 'Off' is localized at render time via toolsTimerOff —
// duration labels ('3s', …) are universal numerals, not copy.
const TIMER_OPTIONS: Array<{ label: string | null; value: TimerOption }> = [
  { label: null, value: 0 },
  { label: '3s', value: 3 },
  { label: '5s', value: 5 },
  { label: '10s', value: 10 },
];

const SPEED_MODES = [
  { label: '0.3×', value: '0.3' },
  { label: '0.5×', value: '0.5' },
  { label: '1×', value: '1' },
  { label: '2×', value: '2' },
  { label: '3×', value: '3' },
];

// Layout grid sizes offered in the camera (IG `LAYOUT` grammar: 2×2,
// 3×3, 4×4 — the payload schema and every renderer accept up to 8,
// but denser grids read as noise at capture-guide scale).
const LAYOUT_SIZES = [2, 3, 4] as const;

// Menu/tool rows share the one named 48pt row box (Depop's
// `simple_list_item_height` = 52dp and `category_list_item_height` = 48dp
// straddle it; the token is the value all four references publish).
const ROW_HEIGHT = Control.row;
const ROW_ICON_SIZE = IconGrammar.standard;

// ── Component ──────────────────────────────────────────────────────

export function CaptureToolsSheet({
  visible,
  onClose,
  timerOption,
  onTimerChange,
  showGrid,
  onToggleGrid,
  framingMode,
  onToggleFramingMode,
  activeEffect,
  onEffectChange,
  handsFreeMode,
  onToggleHandsFree,
  speedMode,
  onSpeedChange,
  greenScreenActive,
  onOpenGreenScreen,
  multiCaptureMode,
  onToggleMultiCapture,
  multiCaptureCount,
  hasCapturedUri,
  photoboothMode,
  onTogglePhotobooth,
  boomerangMode,
  onToggleBoomerang,
  layoutSize,
  onLayoutChange,
  isVisualSearch,
  isRecording,
  videoCaptureEnabled = true }: CaptureToolsSheetProps): React.ReactElement {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const styles = useSheetStyles();

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  const handleTimerSelect = useCallback(
    (option: TimerOption) => {
      haptic.selection();
      onTimerChange(option);
    },
    [haptic, onTimerChange],
  );

  const handleGridToggle = useCallback(() => {
    onToggleGrid();
  }, [onToggleGrid]);

  const handleFramingModeToggle = useCallback(() => {
    onToggleFramingMode();
  }, [onToggleFramingMode]);

  const handleHandsFreeToggle = useCallback(() => {
    onToggleHandsFree();
  }, [onToggleHandsFree]);

  const handleSpeedChange = useCallback(
    (value: string) => {
      onSpeedChange(value);
    },
    [onSpeedChange],
  );

  const handleGreenScreenOpen = useCallback(() => {
    onOpenGreenScreen();
  }, [onOpenGreenScreen]);

  const handleMultiCaptureToggle = useCallback(() => {
    onToggleMultiCapture();
  }, [onToggleMultiCapture]);

  const handlePhotoboothToggle = useCallback(() => {
    onTogglePhotobooth();
  }, [onTogglePhotobooth]);

  const handleBoomerangToggle = useCallback(() => {
    onToggleBoomerang();
  }, [onToggleBoomerang]);

  const handleLayoutSelect = useCallback(
    (size: number | null) => {
      onLayoutChange(size);
    },
    [onLayoutChange],
  );

  // Tools that are not applicable in visual-search mode
  const showMultiCapture = !isVisualSearch;
  const showHandsFree = !isVisualSearch && videoCaptureEnabled;
  const showPhotobooth = !isVisualSearch;
  const showBoomerang = !isVisualSearch && videoCaptureEnabled;
  const showLayout = !isVisualSearch;
  // Gate dormant tools by the capability registry — the registry is the
  // single source of truth for which capabilities have verified edit,
  // viewer, export, and backend support. Green screen and speed control
  // are 'hidden' because their output paths are incomplete.
  const showGreenScreen = isCapabilitySupported('greenScreen');
  const showSpeed = isCapabilitySupported('speedControl');
  const activeEffectLabel = t(`camera.${cameraEffectLabelKey(activeEffect)}`);

  return (
    <SheetContainer visible={visible} onClose={handleClose} maxHeight={0.85}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ── Header ──────────────────────────────────────────────── */}
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('camera.toolsTitle')}</Text>
          <AnimatedPressable
            onPress={handleClose}
            style={styles.closeBtn}
            accessibilityLabel={t('camera.toolsClose')}
            accessibilityHint={t('camera.toolsCloseHint')}
          >
            <AppIcon concept="close" size="standard" color="textSecondary" decorative />
          </AnimatedPressable>
        </View>

        {/* ── Timer ───────────────────────────────────────────────── */}
        <View style={styles.section}>
          <View style={styles.rowLabelWrap}>
            <CreatorGlyph name="timer" size={IconGrammar.standard} color={colors.textSecondary} strokeWidth={IONICONS_MATCH_STROKE} />
            <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{t('camera.toolsTimer')}</Text>
          </View>
          <View style={styles.chipRow}>
            {TIMER_OPTIONS.map((opt) => {
              const isActive = timerOption === opt.value;
              const label = opt.label ?? t('camera.toolsTimerOff');
              return (
                <AnimatedPressable
                  key={opt.value}
                  onPress={() => handleTimerSelect(opt.value)}
                  style={[
                    styles.chip,
                    ...(isActive ? [{
                      backgroundColor: colors.brandSubtle,
                      borderRadius: Radius.full }] : []),
                  ]}
                  accessibilityLabel={`${t('camera.toolsTimer')} ${label}`}
                  accessibilityHint={t('camera.toolsTimerHint')}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isActive }}
                >
                  <Text
                    style={[
                      styles.chipText,
                      {
                        color: isActive ? colors.brand : colors.textSecondary },
                    ]}
                  >
                    {label}
                  </Text>
                </AnimatedPressable>
              );
            })}
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />

        {/* ── Grid ────────────────────────────────────────────────── */}
        <ToggleRow
          icon="grid-outline"
          label={t('camera.toolsGrid')}
          active={showGrid}
          onPress={handleGridToggle}
          colors={colors}
          styles={styles}
        />

        {/* ── Framing mode (brackets + crosshair) ──────────────────── */}
        {/* Opt-in for ordinary Poster/Look capture. Visual Search always
            shows framing guides, so the toggle is hidden in that mode. */}
        {!isVisualSearch ? (
          <ToggleRow
            icon="crop-outline"
            glyph="safe-zone"
            label={t('camera.toolsFramingGuide')}
            active={framingMode}
            onPress={handleFramingModeToggle}
            colors={colors}
            styles={styles}
          />
        ) : null}

        {/* Effects are powerful but secondary. Keeping the picker in Tools
            preserves a clean viewfinder and leaves the capture-mode selector
            as the only persistent text navigation above the shutter. */}
        {!isVisualSearch ? (
          <View style={styles.effectSection}>
            <View style={styles.effectHeader}>
              <View style={styles.rowLabelWrap}>
                <CreatorGlyph name="filter" size={IconGrammar.standard} color={colors.textSecondary} strokeWidth={IONICONS_MATCH_STROKE} />
                <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{t('camera.toolsEffects')}</Text>
              </View>
              <Text style={[styles.effectValue, { color: activeEffect === 'none' ? colors.textMuted : colors.brand }]}>
                {activeEffectLabel}
              </Text>
            </View>
            <CameraEffectBar
              activeEffect={activeEffect}
              onSelectEffect={onEffectChange}
              disabled={isRecording}
            />
          </View>
        ) : null}

        {/* ── Hands-free ──────────────────────────────────────────── */}
        {showHandsFree && (
          <ToggleRow
            icon="hand-right-outline"
            label={t('camera.toolsHandsFree')}
            active={handsFreeMode}
            onPress={handleHandsFreeToggle}
            colors={colors}
            styles={styles}
            disabled={isRecording}
          />
        )}

        {/* ── Speed ───────────────────────────────────────────────── */}
        {showSpeed && (
          <View style={styles.section}>
            <View style={styles.rowLabelWrap}>
              <CreatorGlyph name="speed-curve" size={IconGrammar.standard} color={colors.textSecondary} strokeWidth={IONICONS_MATCH_STROKE} />
              <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{t('camera.toolsSpeed')}</Text>
            </View>
            <View style={styles.segmentWrap}>
              <CreatorSegmentControl
                segments={SPEED_MODES.map((s) => ({ label: s.label, value: s.value }))}
                value={speedMode}
                onChange={handleSpeedChange}
                testID="capture-tools-speed-control"
              />
            </View>
          </View>
        )}

        {/* ── Green screen ────────────────────────────────────────── */}
        {showGreenScreen && (
          <NavRow
            icon="color-fill"
            label={t('camera.toolsGreenScreen')}
            value={greenScreenActive ? t('camera.toolsOn') : t('camera.toolsOff')}
            active={greenScreenActive}
            onPress={handleGreenScreenOpen}
            colors={colors}
            styles={styles}
            disabled={isRecording}
          />
        )}

        {/* ── Multi-capture ───────────────────────────────────────── */}
        {showMultiCapture && (
          <ToggleRow
            icon="albums"
            label={t('camera.toolsMultiCapture')}
            description={
              multiCaptureMode
                ? t('camera.toolsPhotosSelected', {
                    count: multiCaptureCount + (hasCapturedUri ? 1 : 0) })
                : undefined
            }
            active={multiCaptureMode}
            onPress={handleMultiCaptureToggle}
            colors={colors}
            styles={styles}
          />
        )}

        {/* ── Photobooth (N-shot strip) ──────────────────────────── */}
        {showPhotobooth && (
          <ToggleRow
            icon="copy-outline"
            label={t('camera.toolsPhotobooth')}
            description={t('camera.toolsPhotoboothHint')}
            active={photoboothMode}
            onPress={handlePhotoboothToggle}
            colors={colors}
            styles={styles}
            disabled={isRecording}
          />
        )}

        {/* ── Boomerang (forward+reverse clip) ────────────────────── */}
        {showBoomerang && (
          <ToggleRow
            icon="infinite-outline"
            label={t('camera.toolsBoomerang')}
            description={t('camera.toolsBoomerangHint')}
            active={boomerangMode}
            onPress={handleBoomerangToggle}
            colors={colors}
            styles={styles}
            disabled={isRecording}
          />
        )}

        {/* ── Layout mode (grid collage capture) ──────────────────── */}
        {showLayout && (
          <View style={styles.section}>
            <View style={styles.rowLabelWrap}>
              <AppIcon concept="dashboard" size="standard" color="textSecondary" decorative />
              <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{t('camera.toolsLayout')}</Text>
            </View>
            <View style={styles.chipRow}>
              <AnimatedPressable
                onPress={() => handleLayoutSelect(null)}
                style={[
                  styles.chip,
                  ...(layoutSize === null ? [{
                    backgroundColor: colors.brandSubtle,
                    borderRadius: Radius.full }] : []),
                ]}
                accessibilityLabel={`${t('camera.toolsLayout')} ${t('camera.toolsTimerOff')}`}
                accessibilityHint={t('camera.toolsLayoutHint')}
                accessibilityRole="button"
                accessibilityState={{ selected: layoutSize === null }}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: layoutSize === null ? colors.brand : colors.textSecondary },
                  ]}
                >
                  {t('camera.toolsTimerOff')}
                </Text>
              </AnimatedPressable>
              {LAYOUT_SIZES.map((size) => {
                const isActive = layoutSize === size;
                const label = `${size}×${size}`;
                return (
                  <AnimatedPressable
                    key={size}
                    onPress={() => handleLayoutSelect(size)}
                    style={[
                      styles.chip,
                      ...(isActive ? [{
                        backgroundColor: colors.brandSubtle,
                        borderRadius: Radius.full }] : []),
                    ]}
                    accessibilityLabel={`${t('camera.toolsLayout')} ${label}`}
                    accessibilityHint={t('camera.toolsLayoutHint')}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: isActive ? colors.brand : colors.textSecondary },
                      ]}
                    >
                      {label}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>
          </View>
        )}
      </ScrollView>
    </SheetContainer>
  );
}

// ── ToggleRow (inline component for simple on/off rows) ────────────

interface ToggleRowProps {
  icon: string;
  /** Purpose-built creator glyph — wins over `icon` when set. */
  glyph?: CreatorGlyphName;
  label: string;
  description?: string;
  active: boolean;
  onPress: () => void;
  colors: ThemeColors;
  styles: ReturnType<typeof useSheetStyles>;
  disabled?: boolean;
}

function ToggleRow({
  icon,
  glyph,
  label,
  description,
  active,
  onPress,
  colors,
  styles,
  disabled }: ToggleRowProps): React.ReactElement {
  return (
    <AnimatedPressable
      onPress={onPress}
      style={styles.toggleRow}
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled: disabled || undefined }}
      disabled={disabled}
    >
      <View style={styles.rowLabelWrap}>
        {glyph ? (
          <CreatorGlyph
            name={glyph}
            size={IconGrammar.standard}
            color={active ? colors.brand : colors.textSecondary}
            strokeWidth={IONICONS_MATCH_STROKE}
            selected={active}
          />
        ) : (
          <AppIcon
            name={icon}
            size="standard"
            color={active ? 'brand' : 'textSecondary'}
            focused={active}
            decorative
          />
        )}
        <View style={styles.rowTextWrap}>
          <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{label}</Text>
          {description ? (
            <Text style={[styles.rowHint, { color: colors.textMuted }]} numberOfLines={1}>
              {description}
            </Text>
          ) : null}
        </View>
      </View>
      {/* Toggle switch — truthful state indicator */}
      <View
        style={[
          styles.toggleTrack,
          { backgroundColor: active ? colors.brand : colors.surfaceAlt },
        ]}
      >
        <View
          style={[
            styles.toggleThumb,
            { backgroundColor: active ? colors.surface : colors.textMuted },
            active && styles.toggleThumbActive,
          ]}
        />
      </View>
    </AnimatedPressable>
  );
}

// ── NavRow (inline component for rows that navigate/open sub-sheets) ──

interface NavRowProps {
  icon: string;
  label: string;
  value: string;
  active: boolean;
  onPress: () => void;
  colors: ThemeColors;
  styles: ReturnType<typeof useSheetStyles>;
  disabled?: boolean;
}

function NavRow({
  icon,
  label,
  value,
  active,
  onPress,
  colors,
  styles,
  disabled }: NavRowProps): React.ReactElement {
  const { t } = useAppTranslation('creator');
  return (
    <AnimatedPressable
      onPress={onPress}
      style={styles.navRow}
      accessibilityLabel={label}
      accessibilityHint={t('camera.toolsOpenHint', { label })}
      accessibilityRole="button"
      disabled={disabled}
    >
      <View style={styles.rowLabelWrap}>
        <AppIcon
          name={icon}
          size="standard"
          color={active ? 'brand' : 'textSecondary'}
          focused={active}
          decorative
        />
        <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{label}</Text>
      </View>
      <View style={styles.navRight}>
        <Text style={[styles.navValue, { color: colors.textSecondary }]} numberOfLines={1}>
          {value}
        </Text>
        <AppIcon concept="forward" size="sm" color="textMuted" decorative />
      </View>
    </AnimatedPressable>
  );
}

// ── Styles ─────────────────────────────────────────────────────────

function useSheetStyles() {
  return React.useMemo(
    () =>
      StyleSheet.create({
        content: {
          paddingHorizontal: Space.md,
          paddingBottom: Space.lg },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingVertical: Space.sm,
          marginBottom: Space.xs },
        title: {
          fontFamily: FontFamily.semibold,
          fontSize: TypographyV2.screenTitle.size },
        closeBtn: {
          width: Control.hit,
          height: Control.hit,
          borderRadius: Radius.full,
          alignItems: 'center',
          justifyContent: 'center' },
        // ── Sections ──
        section: {
          paddingVertical: Space.sm },
        effectSection: {
          paddingTop: Space.sm,
          paddingBottom: Space.xs },
        effectHeader: {
          minHeight: ROW_HEIGHT,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between' },
        effectValue: {
          fontFamily: FontFamily.medium,
          fontSize: TypographyV2.meta.size },
        // ── Toggle rows ──
        toggleRow: {
          minHeight: ROW_HEIGHT,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingVertical: Space.sm },
        navRow: {
          minHeight: ROW_HEIGHT,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingVertical: Space.sm },
        rowLabelWrap: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.sm,
          flex: 1 },
        rowTextWrap: {
          flex: 1,
          gap: Space.xxs },
        rowLabel: {
          fontFamily: FontFamily.medium,
          fontSize: TypographyV2.body.size },
        rowHint: {
          fontFamily: FontFamily.regular,
          fontSize: TypographyV2.meta.size },
        // ── Toggle switch ──
        toggleTrack: {
          width: 44,
          height: 26,
          borderRadius: Radius.full,
          padding: Space.xxs,
          justifyContent: 'center' },
        toggleThumb: {
          width: 22,
          height: 22,
          borderRadius: Radius.full },
        toggleThumbActive: {
          alignSelf: 'flex-end' },
        // ── Nav row right side ──
        navRight: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.xs },
        navValue: {
          fontFamily: FontFamily.regular,
          fontSize: TypographyV2.meta.size },
        // ── Timer chips ──
        chipRow: {
          flexDirection: 'row',
          gap: Space.sm,
          marginTop: Space.sm },
        chip: {
          paddingHorizontal: Space.sm,
          paddingVertical: Space.xs,
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: Control.hit },
        chipText: {
          fontFamily: FontFamily.medium,
          fontSize: TypographyV2.meta.size },
        // ── Speed segment ──
        segmentWrap: {
          marginTop: Space.sm },
        // ── Divider ──
        divider: {
          height: StyleSheet.hairlineWidth,
          marginVertical: Space.xs } }),
    [],
  );
}
