/**
 * Bulk-listing surface styles — static layout geometry plus the themed colour
 * overlay, following the components/sell/sellFormStyles.ts convention: the
 * batch row, draft sheet and actions bar import `bulkListingStyles` and
 * `useBulkListingThemedStyles` directly instead of receiving a themed bag
 * through props.
 *
 * Grammar notes (AGENTS.md §4):
 * - The batch list is flat rows separated by hairlines — no card chrome.
 * - One radius family: media tiles at `mediaThumbnail` (8), controls at
 *   `compactControl` (4); nothing else in the viewport carries a radius.
 * - The publish dock is the surface's one dominant panel; the batch bar is
 *   flat utility structure (hairline + spacing), not a floating card.
 */
import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';

export const bulkListingStyles = StyleSheet.create({
  /* -- header -- */
  addBtn: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },

  /* -- list -- */
  /* The FlashList fills the space above the fixed dock. */
  listFill: { flex: 1 },
  emptyBody: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.md },
  list: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm },
  hairline: {
    height: StyleSheet.hairlineWidth },

  /* -- batch row -- */
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.smPlus },
  thumbWrap: {
    width: Space.xxl + Space.xs,
    height: Space.xxl + Space.xs,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    overflow: 'hidden' },
  thumb: {
    width: Space.xxl + Space.xs,
    height: Space.xxl + Space.xs },
  thumbFallback: {
    alignItems: 'center',
    justifyContent: 'center' },
  rowBody: {
    flex: 1,
    gap: Space.xs },
  rowTitleInput: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.medium,
    padding: 0 },
  rowStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm },
  statusDot: {
    width: Space.xsSm,
    height: Space.xsSm,
    borderRadius: Radius.full },
  statusText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium },
  metaText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular },
  expandedBody: {
    paddingTop: Space.xs,
    paddingBottom: Space.sm,
    // Optical: align the detail column under the row's text, not under the
    // thumbnail's left edge — the thumb is the row's anchor, the text is its
    // content.
    paddingLeft: (Space.xxl + Space.xs) + Space.md,
    gap: Space.xs },
  errorList: {
    gap: Space.xxs },
  errorText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium },
  expandedMetaRow: {
    flexDirection: 'row',
    gap: Space.md },
  expandedMetaText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular },
  expandedDesc: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular },
  expandedActions: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.xs },
  /* Transparent 44pt expand target — the glyph stays 20pt (§4: hit area is
     not the visible shape). */
  chevronBtn: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },

  /* -- publish dock (the surface's one dominant panel) -- */
  dock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    marginBottom: Space.xsSm,
    paddingHorizontal: Space.xxs },
  summaryText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium },
  progressBlock: {
    gap: Space.xsSm,
    marginBottom: Space.xsSm,
    paddingHorizontal: Space.xxs },
  progressTrack: {
    height: 3,
    borderRadius: Radius.full,
    overflow: 'hidden' },
  progressFill: {
    height: '100%',
    borderRadius: Radius.full },
  progressText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    fontVariant: ['tabular-nums'] },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },

  /* -- draft sheet -- */
  formWrap: {
    gap: Space.sm,
    paddingBottom: Space.lg },
  formTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.semibold },
  photoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm },
  photoTile: {
    width: Space.xxl + Space.xxl,
    height: Space.xxl + Space.xxl,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    overflow: 'hidden' },
  photoImgWrap: {
    width: Space.xxl + Space.xxl,
    height: Space.xxl + Space.xxl },
  photoImg: {
    width: Space.xxl + Space.xxl,
    height: Space.xxl + Space.xxl },
  photoRemove: {
    position: 'absolute',
    top: Space.xs,
    right: Space.xs,
    width: Space.md + 2,
    height: Space.md + 2,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  photoAdd: {
    width: Space.xxl + Space.xxl,
    height: Space.xxl + Space.xxl,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs },
  photoAddText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium },
  fieldLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    marginBottom: Space.xs },
  fieldBlock: {
    gap: 0 },
  formErrorList: {
    gap: Space.xxs,
    paddingHorizontal: Space.xs },
  formErrorText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium },
  formActions: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.sm } });

export type BulkListingThemedStyles = ReturnType<typeof useBulkListingThemedStyles>;

/**
 * Theme-aware colour overlays for `bulkListingStyles`. The static sheet
 * carries only non-colour geometry; every colour comes from here so the
 * surface stays dark-mode compatible.
 */
export function useBulkListingThemedStyles() {
  const { colors } = useAppTheme();
  return useMemo(() => ({
    hairline: { backgroundColor: colors.border },
    row: { backgroundColor: colors.background },
    thumbWrap: { backgroundColor: colors.surfaceAlt },
    rowTitleInput: { color: colors.textPrimary },
    statusText: { color: colors.textMuted },
    metaText: { color: colors.textMuted },
    errorText: { color: colors.dangerText },
    expandedMetaText: { color: colors.textSecondary },
    expandedDesc: { color: colors.textSecondary },
    dock: { borderTopColor: colors.border, backgroundColor: colors.background },
    summaryText: { color: colors.textMuted },
    progressTrack: { backgroundColor: colors.border },
    progressFill: { backgroundColor: colors.brand },
    progressText: { color: colors.textSecondary },
    formTitle: { color: colors.textPrimary },
    photoTile: { backgroundColor: colors.surfaceAlt },
    photoRemove: { backgroundColor: colors.danger },
    photoAdd: { borderColor: colors.border, backgroundColor: colors.surface },
    photoAddText: { color: colors.brand },
    fieldLabel: { color: colors.textMuted },
    formErrorText: { color: colors.dangerText } }), [colors]);
}