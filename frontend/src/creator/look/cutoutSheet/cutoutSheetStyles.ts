/**
 * cutoutSheetStyles — StyleSheet for the CreatorCutoutSheet surface.
 * Extracted verbatim from CreatorCutoutSheet.tsx; consumed by the sheet
 * orchestrator and the extracted components under cutoutSheet/.
 */
import { StyleSheet } from 'react-native';
import { ButtonGeometry, Control, Space, Radius, FontFamily, Stroke, Typography, ZIndex } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { SheetChrome } from '../../../theme/sheetChrome';

export const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: ZIndex.modal },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: SheetChrome.radius,
    borderTopRightRadius: SheetChrome.radius,
    paddingTop: Space.sm,
    zIndex: ZIndex.modal + 1, // sits on its own backdrop, same stratum
    elevation: 24 },
  grabberWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.xs },
  grabber: {
    width: SheetChrome.grabber.width,
    height: SheetChrome.grabber.height,
    borderRadius: SheetChrome.grabber.borderRadius,
    opacity: 0.3 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    height: Control.hit },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: Typography.family.semibold,
    textAlign: 'center' },
  closeBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center' },
  instructions: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    paddingBottom: Space.xs },
  canvasArea: {
    alignItems: 'center',
    paddingVertical: Space.sm },
  canvasFrame: {
    overflow: 'hidden' },
  toolSelectorRow: {
    flexDirection: 'row',
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    position: 'relative' },
  toolUnderline: {
    position: 'absolute',
    bottom: 0,
    height: Stroke.emphasis,
    borderRadius: Radius.full },
  toolSelectorBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xsSm,
    // Tool tabs are row controls; grow the drawn box to the reference 48pt
    // target while keeping the underline as the visible selection mark.
    height: Control.row,
    zIndex: 1 },
  toolSelectorLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  toolRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Space.md,
    paddingVertical: Space.md },
  toolBtn: {
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.smMd },
  toolLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  // ── Footer — premium Cancel / Crop buttons ──
  footer: {
    flexDirection: 'row',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth },
  footerBtn: {
    flex: 1,
    height: ButtonGeometry.lg.minHeight, // ButtonGeometry.lg (48): this button's radius and label already match that rung - only the height was off-grid at 50,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center' },
  footerCancel: {
    backgroundColor: 'transparent' },
  footerCancelText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size },
  footerConfirm: {
    // backgroundColor set inline
  },
  footerConfirmText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size } });
