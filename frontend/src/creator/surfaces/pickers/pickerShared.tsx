import React, {
  useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import {
  Space,
  Radius,
  Typography,
  Stroke,
  Elevation,
  HitSlop, Control, ChromeGeometry, ButtonGeometry, FeedLayout } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import {
  useAppTheme,
  type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { SheetScrollView as KeyboardAwareScrollView } from '../../shared/SheetScrollView';
import { SheetContainer } from '../../shared/CreatorAnimations';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useSheetContentWidth } from '../../shared/sheetChrome';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { Motion } from '../../../theme/motionTokens';
import { withAlpha } from '../../../utils/color';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  interpolate,
  Extrapolation } from 'react-native-reanimated';

export function PickerShell({ title, onClose, children, compact }: { title: string; onClose: () => void; children: React.ReactNode; compact?: boolean }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const sheetContentWidth = useSheetContentWidth();
  const styles = React.useMemo(() => createStyles(colors, sheetContentWidth), [colors, sheetContentWidth]);
  return (
    <SheetContainer visible={true} onClose={onClose} compact={compact}>
      <KeyboardAwareScrollView contentContainerStyle={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={{ maxHeight: '100%' }}>
        <View style={styles.header}>
          <AnimatedPressable onPress={onClose} style={styles.closeBtn} accessibilityLabel={t('stickers.shared.closeA11y')} accessibilityHint={t('stickers.shared.closeHint')} hitSlop={HitSlop.around(Control.hit)}>
            <AppIcon concept="close" size="standard" color="textSecondary" decorative />
          </AnimatedPressable>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
          <View style={styles.headerSpacer} />
        </View>
        {children}
      </KeyboardAwareScrollView>
    </SheetContainer>
  );
}

export { baseLayer } from '../../core/projectStore/composition/baseLayer';

/**
 * Picker thumbnails are utility tiles, not product media: their job is to be
 * scannable at a glance, so the count is fixed by the picker's own design rather
 * than by the window ladder that governs product feeds. What must not vary is the
 * gutter model — every picker in this family measures its tiles the same way from
 * the width it was actually given, which is why this is a function and not a
 * per-picker arithmetic expression repeated at each call site.
 */
export const PICKER_GRID_COLUMNS = 3;

/** Gif previews need more width each to be readable, so this picker is one column
 *  sparser than the rest of the family. Named for the same reason: it is a deliberate
 *  density decision belonging to this tool, not a number left in JSX. */
export const GIF_GRID_COLUMNS = 2;

/** Tile edge for a picker grid of `contentWidth`. Same edge/gutter model as the
 *  published FeedLayout.tileWidth, applied to the sheet's content width. */
export function pickerTileWidth(contentWidth: number, columns: number = PICKER_GRID_COLUMNS): number {
  return FeedLayout.tileWidth(contentWidth, columns);
}

/**
 * The reverse question to `pickerTileWidth`: a picker whose tiles must stay
 * tappable has a size floor and asks how many columns fit. Same edge inset and
 * same gutter as the published grid model, so a picker's density calculation is
 * not a private formula restated at each call site (the sticker browser's own
 * version used the same edge inset but a half-width gutter, so its column count
 * and its rendered gutters described different grids).
 */
export function pickerColumnsFor(contentWidth: number, minTileWidth: number, maxColumns: number): number {
  const usable = contentWidth - FeedLayout.gridEdgeMargin * 2;
  const fit = Math.floor((usable + FeedLayout.gridGap) / (minTileWidth + FeedLayout.gridGap));
  return Math.max(1, Math.min(maxColumns, fit));
}

// HSL → HEX converter for the spectrum color picker
export function hslToHex(h: number, s: number, l: number): string {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lNorm - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}
// ── PermissionDeniedState — spring entrance with retry CTA ──
export function PermissionDeniedState({
  title,
  message,
  ctaLabel,
  onCta,
  colors,
  styles }: {
  title: string;
  message: string;
  ctaLabel: string;
  onCta: () => void;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  const { t } = useAppTranslation('creator');
  const reduceMotion = useReducedMotion();
  const entranceSV = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (!reduceMotion) {
      // Per §5.14: entrance uses timing (ease-out), not spring.
      entranceSV.value = withDelay(Motion.stagger.slow, withTiming(1, { duration: Motion.duration.slow, easing: Motion.easing.entrance }));
    }
  }, [reduceMotion, entranceSV]);

  const entranceStyle = useAnimatedStyle(() => ({
    opacity: entranceSV.value,
    transform: [{ translateY: interpolate(entranceSV.value, [0, 1], [20, 0], Extrapolation.CLAMP) }] }));

  return (
    <Reanimated.View style={[styles.mediaPermissionState, entranceStyle]}>
      <Text style={[styles.mediaPermissionTitle, { color: colors.textPrimary }]}>
        {title}
      </Text>
      <Text style={[styles.mediaPermissionText, { color: colors.textSecondary }]}>
        {message}
      </Text>
      <AnimatedPressable
        onPress={onCta}
        style={[styles.mediaPermissionBtn, { backgroundColor: colors.brand }]}
        accessibilityLabel={ctaLabel}
        accessibilityHint={t('stickers.shared.actionHint')}
        
      >
        <Text style={[styles.mediaPermissionBtnText, { color: colors.textInverse }]}>{ctaLabel}</Text>
      </AnimatedPressable>
    </Reanimated.View>
  );
}
/* A sticker payload carries a ground and an ink, and the three renderers that draw a
 * sticker — the composer's layer components, the draft export in
 * `modules/thryft-media-export`, and the published render in
 * `backend/api/src/lib/media/compositionRenderer.ts` — paint the two values the document
 * carries. These lists are therefore document data, not app chrome: a theme token name is
 * not a colour, and `'colors.antiqueGold'` in a swatch row is a swatch React Native cannot
 * paint, a ground `stickerInkFor` (pickers/stickerInk.ts:51) cannot measure against — it
 * falls back to the scrim ink — and a saved frame the backend cannot bake. Where a picker
 * genuinely wants a theme colour it must resolve it at the call site and write the resolved
 * value into the payload; nothing here may hold a token name. */
export const TEXT_COLORS = ['#ffffff', '#000000', '#9b0202', '#215634', '#06489A', '#C9A46A', '#8A6A3F', '#6B3245', '#E06666', '#B85566'];
export const RAINBOW_GRADIENT = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000'] as const;
export const DEFAULT_STICKER_BG_COLOR = '#C9A46A';

// Content constant: the text-sticker preview stage mimics the dark document
// canvas in both themes, so it must not track the app background.
export const TEXT_PREVIEW_STAGE_BG = '#0d0d0d';
export const SHAPE_COLORS = ['#ffffff', '#000000', '#9b0202', '#215634', '#06489A', '#C9A46A', '#E06666', '#7B68EE'];
// ── Styles ─────────────────────────────────────────────────────────

export function createStyles(
  colors: ThemeColors,
  contentWidth: number,
  columns: number = PICKER_GRID_COLUMNS,
) {
  const THUMB_SIZE = pickerTileWidth(contentWidth, columns);
  return StyleSheet.create({
    ...createHeaderStyles(colors),
    ...createSelectionPreviewStyles(colors),
    ...createMediaGridStyles(colors, THUMB_SIZE),
    ...createSearchResultStyles(colors),
    ...createTextPickerStyles(colors),
    ...createMediaPickerStyles(colors),
    ...createChipStyles(colors),
    ...createPreviewStyles(colors),
  });
}

// ── Section builders (pure extraction from createStyles) ─────────────

function createHeaderStyles(colors: ThemeColors) {
  return StyleSheet.create({
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Space.md, paddingVertical: Space.sm },
    title: { flex: 1, textAlign: 'center', fontFamily: TypographyV2.sectionTitle.fontFamily, fontSize: TypographyV2.sectionTitle.size, color: colors.textPrimary },
    closeBtn: { width: Control.hit, height: Control.hit, justifyContent: 'center', alignItems: 'center' },
    headerSpacer: { width: 44, height: 44 },
    doneBtn: { width: Control.hit, height: Control.hit, justifyContent: 'center', alignItems: 'center' },
    doneBtnText: { fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size },
    albumPickerDropdown: {
      marginHorizontal: Space.md,
      marginBottom: Space.xs },
    albumPickerItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      height: 48 },
    albumPickerItemText: {
      fontFamily: Typography.family.medium,
      fontSize: TypographyV2.body.size,
      flex: 1 },
    albumPickerItemCount: {
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.caption.size,
      color: colors.textMuted },
    // ── Category tabs ──
    categoryTabRow: {
      flexDirection: 'row',
      paddingHorizontal: Space.md,
      position: 'relative',
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    categoryTabIndicator: {
      position: 'absolute',
      bottom: 0,
      height: 2 },
    categoryTab: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Space.md,
      zIndex: 1 },
    categoryTabLabel: {
      fontFamily: Typography.family.medium,
      fontSize: TypographyV2.body.size },
    // ── Limited-access banner ──
    limitedAccessBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderWidth: StyleSheet.hairlineWidth,
      marginHorizontal: Space.md,
      marginBottom: Space.sm,
      borderRadius: Radius.sm },
    limitedAccessText: {
      flex: 1,
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.meta.size },
  });
}

function createSelectionPreviewStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Selection preview rail ──
    selectionPreviewRail: {
      paddingVertical: Space.sm },
    selectionPreviewScroll: {
      paddingHorizontal: Space.md,
      gap: Space.xs },
    selectionPreviewItem: {
      width: 56,
      height: 56,
      borderRadius: Radius.sm,
      overflow: 'hidden' },
    selectionPreviewItemSelected: {
      borderWidth: Stroke.emphasis,
      borderColor: colors.brand },
    selectionPreviewThumb: {
      width: '100%',
      height: '100%' },
    selectionPreviewOrder: {
      position: 'absolute',
      top: -6,
      left: -6,
      width: 20,
      height: 20,
      borderRadius: Radius.full,
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 2 },
    selectionPreviewOrderText: {
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      fontWeight: '700' },
    selectionPreviewRemove: {
      position: 'absolute',
      top: -6,
      right: -6,
      width: 20,
      height: 20,
      borderRadius: Radius.full,
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 2 },
  });
}

function createMediaGridStyles(colors: ThemeColors, THUMB_SIZE: number) {
  return StyleSheet.create({
    // ── Media grid ──
    mediaGridContent: { paddingHorizontal: Space.md, paddingBottom: Space.xl },
    mediaCameraHero: {
      width: '100%',
      aspectRatio: 2,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
      justifyContent: 'center',
      alignItems: 'center',
      gap: Space.xs,
      marginBottom: Space.xs },
    mediaCameraHeroLabel: {
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontSize: TypographyV2.bodyStrong.size,
      color: colors.textPrimary },
    mediaGridCell: {
      width: THUMB_SIZE,
      height: THUMB_SIZE,
      borderRadius: Radius.sm,
      overflow: 'hidden',
      justifyContent: 'center',
      alignItems: 'center' },
    mediaGridThumb: {
      width: '100%',
      height: '100%' },
    mediaGridVideoBadge: {
      position: 'absolute',
      bottom: Space.xs,
      left: Space.xs,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
      backgroundColor: colors.mediaOverlayScrim,
      paddingHorizontal: Space.xs,
      paddingVertical: Space.xxs,
      borderRadius: Radius.sm },
    mediaGridDuration: {
      color: colors.scrimTextPrimary,
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.medium },
    mediaGridSelectedOverlay: {
      ...StyleSheet.absoluteFill,
      borderWidth: Stroke.emphasis,
      borderRadius: Radius.sm },
    mediaGridSelectionBadge: {
      position: 'absolute',
      top: 6,
      right: 6,
      width: 16,
      height: 16,
      borderRadius: Radius.full,
      justifyContent: 'center',
      alignItems: 'center' },
    mediaEmptyState: {
      paddingVertical: Space.xxl,
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.xl },
    mediaEmptyTitle: {
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      fontSize: TypographyV2.sectionTitle.size,
      fontWeight: TypographyV2.sectionTitle.weight,
      color: colors.textPrimary },
    mediaEmptySubtitle: {
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size,
      color: colors.textSecondary,
      textAlign: 'center' },
    mediaEmptyLink: {
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontSize: TypographyV2.bodyStrong.size,
      color: colors.brand,
      marginTop: Space.xs },
    mediaPermissionState: {
      paddingVertical: Space.xxl + Space.lg,
      alignItems: 'center',
      gap: Space.md,
      paddingHorizontal: Space.xl },
    mediaPermissionTitle: {
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      fontSize: TypographyV2.sectionTitle.size,
      fontWeight: TypographyV2.sectionTitle.weight,
      color: colors.textPrimary },
    mediaPermissionText: {
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size,
      color: colors.textSecondary,
      textAlign: 'center' },
    mediaPermissionBtn: {
      width: '100%',
      height: 52,
      borderRadius: Radius.full,
      justifyContent: 'center',
      alignItems: 'center',
      marginTop: Space.md },
    mediaPermissionBtnText: {
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontSize: TypographyV2.bodyStrong.size,
      color: colors.textInverse },
  });
}

function createSearchResultStyles(colors: ThemeColors) {
  return StyleSheet.create({
    searchRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Space.md, paddingVertical: Space.sm, gap: Space.sm },
    searchIcon: {},
    searchInput: {
      flex: 1, borderWidth: Stroke.standard, borderColor: colors.border, borderRadius: Radius.md,
      paddingHorizontal: Space.md, paddingVertical: Space.sm, fontSize: TypographyV2.body.size, color: colors.textPrimary },
    // ── Product picker source tabs ──
    resultList: { paddingHorizontal: Space.md, paddingBottom: Space.xl },
    resultRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingVertical: Space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    resultThumb: { width: 40, height: 40, borderRadius: Radius.sm, backgroundColor: colors.surfaceAlt, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
    resultThumbImg: { width: '100%', height: '100%' },
    resultAvatar: { width: 40, height: 40, borderRadius: Radius.full, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
    resultAvatarText: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textSecondary },
    resultInfo: { flex: 1, gap: Space.xxs },
    resultName: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textPrimary },
    resultPrice: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.brand },
    resultSubtext: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.textMuted },
    emptyState: { paddingVertical: Space.xl, alignItems: 'center' },
    emptyText: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textMuted },
    errorBody: { paddingVertical: Space.xl, alignItems: 'center', gap: Space.sm },
    errorText: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textMuted },
    retryBtn: { paddingHorizontal: Space.lg, paddingVertical: Space.sm, borderRadius: Radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    retryBtnText: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.brand },
  });
}

function createTextPickerStyles(colors: ThemeColors) {
  return StyleSheet.create({
    textPickerBody: { paddingHorizontal: Space.md, paddingBottom: Space.xl, gap: Space.sm },
    // Live preview area — dark canvas mimicking the poster/look background
    textPreview: {
      minHeight: 90,
      borderRadius: Radius.lg,
      backgroundColor: TEXT_PREVIEW_STAGE_BG,
      justifyContent: 'center',
      alignItems: 'center',
      paddingVertical: Space.md + 2,
      paddingHorizontal: Space.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.scrimTextTertiary },
    sectionLabel: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: TypographyV2.label.letterSpacing },
    textInput: {
      borderWidth: Stroke.standard, borderColor: colors.border, borderRadius: Radius.lg,
      paddingHorizontal: Space.md, paddingVertical: Space.md, fontSize: TypographyV2.body.size, color: colors.textPrimary, minHeight: ChromeGeometry.formField }, // Design.md `components.form-field` 52, now owned by `ChromeGeometry.formField` instead of being re-typed per surface
    saveBtn: { height: ButtonGeometry.lg.minHeight, borderRadius: Radius.lg, backgroundColor: colors.brand, justifyContent: 'center', alignItems: 'center' },
    saveBtnDisabled: { opacity: 0.35 },
    saveBtnText: { color: colors.textInverse, fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size, letterSpacing: 0.3 },
    pickerSectionLabel: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: TypographyV2.label.letterSpacing, marginTop: Space.xs },
    styleScroll: { marginHorizontal: -Space.md, paddingHorizontal: Space.md },
    styleOption: { paddingHorizontal: Space.md + 2, paddingVertical: Space.smPlus, borderRadius: Radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, marginRight: Space.sm, backgroundColor: colors.surfaceAlt },
    styleOptionActive: { borderColor: colors.brand, backgroundColor: withAlpha(colors.brand, 0.09), borderWidth: Stroke.emphasis },
    colorRow: { flexDirection: 'row', gap: Space.smPlus, flexWrap: 'wrap' },
    colorOption: { width: 44, height: 44, borderRadius: Radius.full, borderWidth: Stroke.emphasis, borderColor: 'transparent', ...Elevation.card },
    colorOptionActive: { borderColor: colors.brand, shadowColor: colors.brand, shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 0 }, elevation: 2 },
    alignmentRow: { flexDirection: 'row', gap: Space.sm },
    alignmentOption: { width: 44, height: 44, borderRadius: Radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, justifyContent: 'center', alignItems: 'center' },
    alignmentOptionActive: { borderColor: colors.brand, backgroundColor: withAlpha(colors.brand, 0.08) },
    shapeGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: Space.md, paddingVertical: Space.lg, paddingHorizontal: Space.md },
    shapeOption: { alignItems: 'center', gap: Space.xsSm, width: 80, paddingVertical: Space.sm },
    shapeLabel: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.textSecondary },
  });
}

function createMediaPickerStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── GIF picker ──
    gifList: { paddingHorizontal: Space.md, paddingBottom: Space.xl },
    gifCell: {
      flex: 1,
      aspectRatio: 1,
      borderRadius: Radius.sm,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt },
    gifThumb: { width: '100%', height: '100%' },
    // ── Quiz picker ──
    quizOptionRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, marginBottom: Space.xs },
    quizCorrectDot: { width: 28, height: 28, borderRadius: Radius.full, borderWidth: Stroke.emphasis, borderColor: colors.border, justifyContent: 'center', alignItems: 'center' },
    quizRemoveBtn: { padding: Space.xs },
    quizAddOptionBtn: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingVertical: Space.sm },
    quizAddOptionText: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.brand },
    // ── Countdown picker ──
    countdownDateBtn: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingHorizontal: Space.md, paddingVertical: Space.md, borderRadius: Radius.md, borderWidth: Stroke.standard, borderColor: colors.border },
    countdownDateText: { flex: 1, fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textPrimary },
    // ── Sticker preview pill (shared by Link/Location/Hashtag/Time/Weather) ──
    stickerPreviewPill: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingHorizontal: Space.md, paddingVertical: Space.md, borderRadius: Radius.lg, backgroundColor: 'rgba(201,164,106,0.9)', alignSelf: 'center', marginBottom: Space.sm },
    stickerPreviewPillText: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textInverse },
    // ── Weather picker ──
    weatherPreviewPill: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingHorizontal: Space.md, paddingVertical: Space.md, borderRadius: Radius.xl, backgroundColor: 'rgba(201,164,106,0.95)', alignSelf: 'center', marginBottom: Space.sm, ...Elevation.floating, minWidth: 180 },
    weatherPreviewEmoji: { fontSize: TypographyV2.display.size },
    weatherPreviewInfo: { gap: 0 },
    weatherPreviewTemp: { fontFamily: TypographyV2.sectionTitle.fontFamily, fontSize: TypographyV2.sectionTitle.size, color: colors.textInverse },
    weatherPreviewCondition: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: withAlpha(colors.textInverse, 0.72) },
    weatherPreviewLocation: { flexDirection: 'row', alignItems: 'center', gap: Space.xs, marginLeft: 'auto' },
    weatherPreviewLocationText: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: withAlpha(colors.textInverse, 0.72) },
    weatherGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
    weatherCell: { width: 80, height: 80, borderRadius: Radius.lg, backgroundColor: colors.surfaceAlt, justifyContent: 'center', alignItems: 'center', gap: Space.xs },
    weatherCellActive: { backgroundColor: colors.brand },
    weatherCellEmoji: { fontSize: TypographyV2.priceHero.size },
    weatherCellLabel: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.textSecondary, textAlign: 'center' },
    inputCardLabel: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.textSecondary, marginBottom: Space.sm, marginTop: Space.sm },
    inputCard: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, backgroundColor: colors.surface, borderRadius: Radius.lg, padding: Space.md, marginBottom: Space.xs },
    inputCardText: { flex: 1, fontSize: TypographyV2.body.size, color: colors.textPrimary, fontFamily: TypographyV2.body.fontFamily, paddingVertical: Space.xxs },
    inputCardSuffix: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textSecondary },
  });
}

function createChipStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Shape preview box ──
    shapePreviewBox: { width: 56, height: 56, borderRadius: Radius.lg, backgroundColor: colors.surfaceAlt, justifyContent: 'center', alignItems: 'center', marginBottom: Space.xsSm },
    // ── GIF category chips ──
    gifCategoryScroll: { marginHorizontal: -Space.md, marginBottom: Space.sm },
    gifCategoryContent: { paddingHorizontal: Space.md, gap: Space.sm },
    gifCategoryChip: { paddingHorizontal: Space.md, paddingVertical: Space.sm, borderRadius: Radius.xl, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    gifCategoryChipText: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.textSecondary },
  });
}

function createPreviewStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Vote preview ──
    votePreviewWrap: { backgroundColor: colors.surface, borderRadius: Radius.lg, padding: Space.md, marginBottom: Space.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    votePreviewQuestion: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textPrimary, marginBottom: Space.sm, textAlign: 'center' },
    votePreviewOptions: { flexDirection: 'row', gap: Space.sm },
    votePreviewOption: { flex: 1, paddingVertical: Space.sm, paddingHorizontal: Space.sm, borderRadius: Radius.md, borderWidth: Stroke.standard, alignItems: 'center' },
    votePreviewOptionText: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.textPrimary },
    addOptionBtn: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingVertical: Space.sm, marginBottom: Space.xs },
    addOptionBtnText: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.brand },
    timerChip: { paddingHorizontal: Space.md, paddingVertical: Space.sm, borderRadius: Radius.xl, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, marginRight: Space.sm },
    timerChipText: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.textSecondary },
    // ── Quiz preview ──
    quizPreviewWrap: { backgroundColor: colors.surface, borderRadius: Radius.lg, padding: Space.md, marginBottom: Space.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, gap: Space.xs },
    quizPreviewHeader: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, marginBottom: Space.xs },
    quizPreviewEmoji: { fontSize: TypographyV2.screenTitle.size },
    quizPreviewQuestion: { flex: 1, fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textPrimary },
    quizPreviewOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: Space.sm, paddingHorizontal: Space.md, borderRadius: Radius.md, backgroundColor: colors.surfaceAlt, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    quizPreviewOptionCorrect: { borderColor: colors.success, backgroundColor: withAlpha(colors.success, 0.08) },
    quizPreviewOptionText: { flex: 1, fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.textPrimary },
    // ── Question preview (improved) ──
    questionPreviewWrap: { borderRadius: Radius.xl, padding: Space.md + 2, marginBottom: Space.sm, gap: Space.sm, ...Elevation.floating },
    questionPreviewIconRow: { marginBottom: Space.xs },
    questionPreviewPrompt: { fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size, color: colors.scrimTextPrimary, lineHeight: TypographyV2.bodyStrong.lineHeight },
    questionPreviewInputRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.scrimTextTertiary, borderRadius: Radius.md, paddingVertical: Space.sm, paddingHorizontal: Space.md },
    questionPreviewPlaceholder: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.scrimTextSecondary },
    questionPreviewSendDot: { width: 24, height: 24, borderRadius: Radius.full, backgroundColor: colors.scrimTextSecondary, justifyContent: 'center', alignItems: 'center' },
    // ── Emoji slider preview (improved) ──
    sliderPreviewWrap: { backgroundColor: colors.surface, borderRadius: Radius.xl, padding: Space.md + 2, marginBottom: Space.sm, gap: Space.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, ...Elevation.card },
    sliderPreviewQuestion: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textPrimary, textAlign: 'center' },
    sliderPreviewRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
    sliderPreviewEmoji: { fontSize: TypographyV2.display.size },
    sliderPreviewTrack: { flex: 1, height: 8, borderRadius: Radius.sm, backgroundColor: colors.surfaceAlt, position: 'relative' },
    sliderPreviewFill: { height: '100%', borderRadius: Radius.sm },
    sliderPreviewHandle: { position: 'absolute', top: -6, width: 20, height: 20, borderRadius: Radius.full, marginLeft: -10, borderWidth: Stroke.emphasis, borderColor: colors.textInverse, ...Elevation.modal },
    sliderPreviewEndLabel: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.textSecondary, textAlign: 'center' },
    // ── Product source tabs ──
    productTabBar: { flexDirection: 'row', paddingHorizontal: Space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    productTabBarContent: { gap: Space.md },
    productTab: { paddingVertical: Space.md },
    productTabLabel: { fontFamily: Typography.family.medium, fontSize: TypographyV2.body.size, color: colors.textSecondary },
    // ── Long-press preview overlay ──
    previewOverlay: {
      ...StyleSheet.absoluteFill,
      backgroundColor: colors.background,
      zIndex: 1000 },
    previewImage: {
      ...StyleSheet.absoluteFill,
    }
  });
}
