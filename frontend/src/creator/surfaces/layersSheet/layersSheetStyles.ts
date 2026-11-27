/**
 * layersSheetStyles — StyleSheet for the CreatorLayersSheet surface.
 * Extracted verbatim from CreatorLayersSheet.tsx; consumed by the sheet
 * orchestrator and the extracted components under layersSheet/.
 */
import { StyleSheet } from 'react-native';
import { Space, Radius, Typography, Control, Stroke } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { SheetChrome } from '../../../theme/sheetChrome';
import { THUMB, ROW_HEIGHT } from './layersSheetShared';

export const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm },
  title: {
    flex: 1,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.sectionTitle.size },
  doneBtn: {
    minWidth: SheetChrome.done.minWidth,
    minHeight: SheetChrome.done.minHeight,
    justifyContent: 'center',
    alignItems: 'center' },
  doneBtnText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.bodyStrong.size },
  scrollBody: {
    paddingHorizontal: Space.md },
  scrollContent: {
    paddingBottom: Space.lg },
  emptyState: {
    alignItems: 'center',
    paddingVertical: Space.xl },
  emptyText: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.bodyStrong.size },
  layerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.smMd,
    borderBottomWidth: Stroke.hairline,
    minHeight: ROW_HEIGHT },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row },
  thumbnail: {
    width: THUMB,
    height: THUMB,
    borderRadius: Radius.md,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden' },
  thumbnailImage: {
    width: '100%',
    height: '100%' },
  videoBadge: {
    position: 'absolute',
    bottom: Space.xxs,
    right: Space.xxs,
    width: 14,
    height: 14,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center' },
  lockBadge: {
    position: 'absolute',
    top: Space.xxs,
    right: Space.xxs,
    width: 14,
    height: 14,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center' },
  layerName: {
    flex: 1,
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.body.size },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  actionBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center' },
  orderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: Control.row,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.xxs,
    gap: Space.xxs,
    borderTopWidth: Stroke.hairline,
  },
  orderBarTarget: {
    flex: 1,
  },
  orderBarName: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size,
  },
  orderBarPosition: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
  },
});
