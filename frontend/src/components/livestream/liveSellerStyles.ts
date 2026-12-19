/**
 * liveSellerStyles — single styles factory for the seller broadcast
 * surface. Shared across the setup, live and summary phase components so
 * the style grammar stays authored in one place.
 */

import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';

export const createSellerStyles = (colors: ThemeColors) => StyleSheet.create({
  flushContent: {
    paddingHorizontal: 0,
    paddingTop: 0 },
  // ── Setup ──
  setupScroll: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    paddingBottom: Space.xl,
    gap: Space.sm },
  previewCaption: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center' },
  fieldGroup: {
    gap: Space.xs,
    marginTop: Space.sm },
  fieldLabel: {
    fontSize: TypographyV2.label.size,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing },
  titleInput: {
    minHeight: Control.row,
    borderBottomWidth: Stroke.standard,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    paddingVertical: Space.xs },
  lotHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between' },
  lotSelectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row + Space.sm,
    paddingVertical: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth },
  lotSelectThumb: {
    width: Space.xxl,
    height: Space.xxl,
    borderRadius: Radius.md,
    overflow: 'hidden' },
  lotSelectThumbFallback: {
    alignItems: 'center',
    justifyContent: 'center' },
  lotSelectInfo: {
    flex: 1,
    gap: Space.xxs },
  lotSelectTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  lotSelectPrice: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  lotOrderMark: {
    width: IconSize.lg,
    height: IconSize.lg,
    borderRadius: Radius.full,
    borderWidth: Stroke.emphasis,
    alignItems: 'center',
    justifyContent: 'center' },
  lotOrderText: {
    fontSize: TypographyV2.caption.size,
    fontFamily: TypographyV2.caption.fontFamily,
    fontVariant: ['tabular-nums'] },
  // ── Setup: per-lot terms + bidding window ──
  // The terms block sits under a selected lot's row in the same list —
  // hairlines and label-over-field grammar carry it, no nested surface.
  lotTermsBlock: {
    paddingLeft: Space.xxl + Space.sm,
    paddingRight: Space.xs,
    paddingBottom: Space.sm,
    gap: Space.xxs },
  lotTermsFieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row },
  // minWidth aligns the two amount fields' left edges across the buy-now
  // and reserve rows — the labels differ by a few points and the fields
  // must start on one line.
  lotTermsFieldLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    minWidth: 72 },
  lotTermsAmount: {
    flex: 1,
    maxWidth: 160 },
  // Switch grammar matches the auction create surface (48×28 track, 24
  // thumb); AnimatedPressable's default hit slop carries the 44pt target.
  lotTermsSwitch: {
    width: 48,
    height: 28,
    borderRadius: Radius.full,
    padding: Space.xxs,
    justifyContent: 'center' },
  lotTermsSwitchThumb: {
    width: 24,
    height: 24,
    borderRadius: Radius.full,
    backgroundColor: colors.textInverse },
  lotTermsSwitchThumbOn: {
    alignSelf: 'flex-end' },
  lotTermsError: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  windowChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.xs },
  windowChip: {
    paddingVertical: Space.xs,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    minHeight: Control.row },
  windowChipText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'] },
  footer: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    gap: Space.xs },
  footerError: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center' },
  goLiveBtn: {
    minHeight: Control.row,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center' },
  goLiveBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // ── Live ──
  liveWrap: {
    flex: 1 },
  previewWrap: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    gap: Space.xs },
  liveChromeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between' },
  liveMetaCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md },
  liveMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  liveMetaText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  endHit: {
    minWidth: Control.hit,
    minHeight: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  endText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // ── Lot panel ──
  lotPanel: {
    marginHorizontal: Space.md,
    marginTop: Space.sm,
    padding: Space.sm,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    gap: Space.sm },
  lotPanelTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  lotPanelThumb: {
    width: Space.xxl,
    height: Space.xxl,
    borderRadius: Radius.md },
  lotPanelInfo: {
    flex: 1,
    gap: Space.xxs },
  lotPanelTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  lotPanelMetaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.sm },
  lotPanelPrice: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    fontVariant: ['tabular-nums'] },
  lotPanelStatus: {
    fontSize: TypographyV2.label.size,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing },
  lotPanelSettle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  lotPanelIndex: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  lotActionsRow: {
    flexDirection: 'row',
    gap: Space.sm },
  lotActionBtn: {
    flex: 1,
    minHeight: Control.row,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center' },
  lotActionText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  lotActionGhost: {
    minHeight: Control.row,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center' },
  lotActionGhostText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  queueText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center' },
  // Queue footer — two quiet text controls on the panel's canvas (no
  // chrome of their own): the count + chevron opens the queue sheet, the
  // add target opens its picker. The add target keeps its right edge with
  // marginLeft auto so the row composes the same with or without the count.
  queueFooterRow: {
    flexDirection: 'row',
    alignItems: 'center' },
  queueFooterTarget: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    minHeight: Control.hit,
    justifyContent: 'center' },
  queueFooterAdd: {
    marginLeft: 'auto',
    paddingHorizontal: Space.xs },
  queueAddText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  // ── Chat ──
  chatList: {
    flex: 1,
    marginTop: Space.sm },
  chatListContent: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.lg },
  chatRow: {
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth },
  // Pinned message row — sits above the list (outside its content
  // padding), same hairline separator as a chat row.
  pinnedRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xxs,
    paddingHorizontal: Space.md },
  chatLine: {
    flexShrink: 1 },
  chatSender: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  chatMutedTag: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontStyle: 'italic' },
  chatText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight },
  chatSystemText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontStyle: 'italic' },
  chatEmptyText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    paddingVertical: Space.lg },
  // ── Summary ──
  summaryWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xl,
    gap: Space.md },
  summaryTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  summaryStats: {
    width: '100%',
    marginTop: Space.sm,
    marginBottom: Space.sm },
  // ── Past shows (setup header action + history sheet) ──
  // The header action is a transparent 44pt text target (§4: hit area is
  // not a visible shape — no pill, no fill around the words).
  pastShowsHit: {
    minHeight: Control.hit,
    minWidth: Control.hit,
    paddingHorizontal: Space.xs,
    alignItems: 'center',
    justifyContent: 'center' },
  pastShowsActionText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  pastShowsTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // The sheet's quiet state block — the bid ledger's centered state text,
  // with the empty state's two-line title/subtitle register.
  pastShowsStateBlock: {
    alignItems: 'center',
    gap: Space.xxs,
    paddingVertical: Space.lg },
  pastShowsStateText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center' },
  pastShowsEmptyTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center' },
  pastShowsRetry: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    minHeight: Control.hit,
    textAlign: 'center',
    paddingTop: Space.xs } });

export type SellerStyles = ReturnType<typeof createSellerStyles>;

export function useSellerStyles(): SellerStyles {
  const { colors } = useAppTheme();
  return useMemo(() => createSellerStyles(colors), [colors]);
}
