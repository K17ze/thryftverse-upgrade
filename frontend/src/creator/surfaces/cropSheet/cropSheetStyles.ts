/**
 * cropSheetStyles — StyleSheet for CreatorCropSheet. Extracted verbatim
 * from CreatorCropSheet.tsx; consumed by the sheet orchestrator and the
 * extracted components under cropSheet/. The styles are static — theme
 * colors are applied inline at the call sites.
 */
import { StyleSheet } from 'react-native';
import { Control, Radius, Space, Stroke, Typography, ZIndex } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { TransformChrome } from '../../shared/transformChrome';

export const cropSheetStyles = StyleSheet.create({
  stage: {
    ...StyleSheet.absoluteFill,
    zIndex: ZIndex.modal },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    height: 52 },
  topBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center' },
  resetBtn: {
    minHeight: Control.row,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.sm },
  resetText: {
    fontSize: TypographyV2.body.size,
    fontFamily: Typography.family.medium },
  doneBtn: {
    minHeight: Control.row,
    minWidth: Control.hit,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.lg,
    borderRadius: Radius.full },
  doneText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: Typography.family.semibold },
  mediaStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center' },
  previewFrame: {
    overflow: 'hidden' },
  dimOverlay: {},
  // The crop boundary. Weight and alpha come from TransformChrome.crop —
  // 1pt, the weight the reference dimension tables use for anything drawn on
  // top of content — and the opacity is animated at the call site so the
  // boundary is quieter at rest than the corner marks below it.
  cropBorder: {
    position: 'absolute',
    borderWidth: Stroke.standard },
  gridLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1 },
  gridLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1 },
  // Corner handles — filled L arms, inside the crop rect, at the size the
  // observed reference cropper uses: com.pinterest.kit.view.ImageCropperLayout
  // configures Paint(FILL, -1) with 17.0f × density arm length and 5.0f ×
  // density arm thickness, and its dispatchDraw builds each corner from two
  // filled rects (left, top, left+17dp, top+5dp) and (left, top+5dp, left+5dp,
  // top+17dp). Two thick borders on a square box is the same shape. The corners
  // are the handle; the frame line above them is only a transient aid.
  corner: {
    position: 'absolute',
    width: TransformChrome.crop.cornerArmLength,
    height: TransformChrome.crop.cornerArmLength },
  cornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: TransformChrome.crop.cornerArmThickness,
    borderLeftWidth: TransformChrome.crop.cornerArmThickness },
  cornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: TransformChrome.crop.cornerArmThickness,
    borderRightWidth: TransformChrome.crop.cornerArmThickness },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: TransformChrome.crop.cornerArmThickness,
    borderLeftWidth: TransformChrome.crop.cornerArmThickness },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: TransformChrome.crop.cornerArmThickness,
    borderRightWidth: TransformChrome.crop.cornerArmThickness },
  focalReticle: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: Radius.full,
    borderWidth: Stroke.standard },
  focalReticleOuter: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    borderWidth: Stroke.hairline },
  ratioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  ratioChip: {
    minHeight: Control.hit,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    borderRadius: Radius.full },
  ratioText: {
    fontSize: TypographyV2.body.size,
    fontFamily: Typography.family.medium },
  toolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.lg,
    paddingVertical: Space.sm },
  toolBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    width: Control.hit,
    height: Control.hit },
  straightenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    paddingBottom: Space.sm,
    gap: Space.sm },
  straightenSlider: {
    flex: 1 },
  straightenReadout: {
    minWidth: 44,
    textAlign: 'right',
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.medium,
    fontVariant: ['tabular-nums'] },
  straightenReset: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 32,
    height: 32 },
});
