import { StyleSheet } from 'react-native';
import { Space, Radius, Typography, FontFamily, FontSize, Control, Stroke, ZIndex } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { SheetChrome } from '../../theme/sheetChrome';

// ── Look composer styles ────────────────────────────────────────────
// Extracted from LookComposerScreen.tsx — pure relocation, no changes.
export const lookComposerStyles = StyleSheet.create({
  container: {
    flex: 1 },
  // ── Crash recovery banner (inline notification, not a card) ──
  // Calm but noticeable: soft tinted background + left accent bar gives the
  // banner proper visual hierarchy (accent → text → action) without heavy chrome.
  recoveryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.smMd,
    paddingTop: Space.xxl,
    borderLeftWidth: Stroke.emphasis },
  recoveryText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    marginLeft: Space.sm },
  recoveryBtn: {
    borderRadius: Radius.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  recoveryBtnText: {
    fontSize: TypographyV2.body.size,
    fontWeight: '600' },
  recoveryDismiss: {
    padding: Space.sm,
    marginLeft: Space.xs },
  // ── Canvas stage ──
  canvasStage: {
    ...StyleSheet.absoluteFill },
  // ── Top bar chrome lives in creator/shared/ComposerTopBar.tsx — the
  // one standard template Poster shares. ──
  // ── Canvas loading overlay ──
  canvasLoadingOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 50 },
  // ── Source look error banner ──
  sourceLookErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    marginHorizontal: Space.md,
    borderRadius: Radius.md,
    zIndex: 50 },
  sourceLookErrorText: {
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontWeight: TypographyV2.body.weight },
  sourceLookErrorRetry: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontWeight: TypographyV2.bodyStrong.weight },
  // ── AI Effects button (inline button, not a card) ──
  // Premium button: subtle tinted fill + refined hairline border + radius.
  aiEffectsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    marginTop: Space.sm,
    minHeight: Control.row,
    borderWidth: Stroke.standard,
    borderRadius: Radius.md },
  aiEffectsBtnText: {
    flex: 1,
    fontSize: FontSize.body,
    fontFamily: FontFamily.semibold },
  // ── Bottom surface container (shared by all surfaces) ──
  bottomBarContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    // Persistent bottom chrome = the ladder's sticky rung (the overflow menu
    // above it sits at 120, ordered against this rung by construction).
    zIndex: ZIndex.sticky },
  bottomBar: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs },
  // ── Layout panel ──
  layoutPanelContent: {
    paddingVertical: Space.sm },
  layoutEmptyText: {
    fontFamily: FontFamily.regular,
    fontSize: FontSize.body,
    textAlign: 'center',
    paddingVertical: Space.lg,
    paddingHorizontal: Space.md },
  // ── Effects surface — a bottom-anchored panel, so it takes the named
  //    sheet radius, same as every other sheet that covers the page ──
  effectsSurface: {
    borderTopLeftRadius: Radius.sheet,
    borderTopRightRadius: Radius.sheet,
    overflow: 'hidden' },
  // ── Overflow sheet ──
  // The shell (backdrop, grabber, radius, slide-up, swipe-dismiss,
  // Android-back) is owned by SheetContainer — the same engine as the
  // Poster composer's overflow sheet. These styles dress only what sits
  // inside it, at the Poster overflow's geometry so both composers'
  // "More" surfaces are one grammar.
  overflowHeader: {
    minHeight: SheetChrome.header.minHeight,
    paddingLeft: Space.md,
    paddingRight: Space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    borderBottomWidth: StyleSheet.hairlineWidth,
    // borderBottomColor is themed at the call site (colors.border) — this
    // factory has no colors argument, same contract as effectsSheetHeader.
  },
  overflowClose: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center' },
  overflowScrollContent: {
    paddingBottom: Space.sm },
  overflowQualityRow: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
  },
  overflowSectionDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Space.xs,
    marginHorizontal: Space.sm },
  overflowGroup: {
    gap: Space.sm },
  overflowGroupGap: {
    marginTop: Space.md },
  overflowStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: Control.row,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    gap: Space.sm },
  overflowStatusText: {
    flexShrink: 1,
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight },
  // Determinate track under the running save's Stop row — inset to the
  // row's own horizontal padding so the bar reads as belonging to that
  // action, not as a separate element.
  overflowItemProgress: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xs },
  // ── Effects surface (shared header styles) ──
  // Effects-sheet header cell. 44 was a local guess; the sheet authority names 60
  // (Pinterest `bottom_sheet_header_cell_height`), and `minHeight` lets the row
  // grow with the title instead of clipping it.
  effectsSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: SheetChrome.header.minHeight,
    paddingHorizontal: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth },
  effectsSheetTitle: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.body.size },
  effectsSheetDone: {
    // 44 was a hand-typed Control.hit; named here so the floor follows the token.
    minWidth: Control.hit,
    minHeight: Control.row,
    justifyContent: 'center',
    alignItems: 'flex-end' },
  effectsSheetDoneText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size },
  effectsSheetScroll: {
    flexShrink: 1,
    paddingVertical: Space.sm },
  effectsEmptyState: {
    paddingVertical: Space.xl * 2,
    alignItems: 'center' },
  effectsEmptyText: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.body.size },
  effectsAdjustWrap: {
    marginTop: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Space.xs },
  effectsAutoRow: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs },
  curvesBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    alignSelf: 'flex-start',
    paddingVertical: Space.xxs,
    minHeight: Control.row },
  curvesBackText: {
    fontSize: FontSize.body,
    fontFamily: FontFamily.semibold },
  curvesHint: {
    fontSize: FontSize.caption,
    fontFamily: FontFamily.regular,
    marginBottom: Space.sm },
  canvasDimOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.25)',
    zIndex: 35 } });
