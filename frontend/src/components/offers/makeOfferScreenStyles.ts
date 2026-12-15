import { Platform, StyleSheet } from 'react-native';
import { Control, Radius, Space, Stroke, ZIndex } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';

/** Screen-level styles for MakeOfferScreen — extracted to keep the
 *  orchestrator under the size budget. All colours are applied inline at
 *  the call sites, so this stays a static sheet shared by the make-offer
 *  section components. */

/**
 * The make-offer screen's pinned summary thumbnail edge (56pt). Distinct
 * grammars, deliberately kept apart: MakeOfferSheet's item card uses an
 * 88pt thumbnail at a 120pt minimum (`best_offer_item_card`, eBay's own
 * DEX values); this screen pins a quieter summary above its form. Named
 * rather than composed as `Space.xxl + Space.sm` — a media dimension does
 * not belong on the spacing ladder, and the two surfaces' rungs must not
 * share arithmetic with padding tokens (closed-parameter enum wave,
 * wave-34; the values themselves are unchanged).
 */
export const OFFER_SUMMARY_THUMB_SIZE = 56;

export const makeOfferScreenStyles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xl },
  // ── Item summary ──
  itemSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.md },
  itemThumb: {
    width: OFFER_SUMMARY_THUMB_SIZE,
    height: OFFER_SUMMARY_THUMB_SIZE,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden' },
  itemThumbImage: {
    width: '100%',
    height: '100%' },
  itemInfo: {
    flex: 1,
    gap: Space.xs },
  itemTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  itemListingPrice: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  // ── Message seller action ──
  messageAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smMd,
    minHeight: Control.row },
  messageActionText: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // ── Counterparty named beside the action ──
  // Same row, same 44pt target, same type scale as the item row above it: the handle at
  // bodyStrong (the weight the action label already had) and what the record says about
  // them at meta (the weight the listed-price line already has). No new primitive, no
  // second row — the person is stated inside the action that reaches them.
  counterpartyInfo: {
    flex: 1,
    gap: Space.xs },
  counterpartyName: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  counterpartyDetail: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  // ── Price input section ──
  priceSection: {
    paddingTop: Space.lg,
    paddingBottom: Space.md },
  sectionLabel: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.md },
  // The amount entry itself is the shared `PriceInput` (`components/ui`) —
  // its geometry lives with the component, not here.
  discountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: Space.sm },
  discountText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  // ── Quick offer chips ──
  quickOfferRow: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.md },
  quickOfferChip: {
    flex: 1,
    paddingVertical: Space.smPlus,
    minHeight: Control.hit,
    justifyContent: 'center',
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    gap: Space.xxs },
  quickOfferChipLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  quickOfferChipSub: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  // ── Context rows (counter-offer, seller minimum) ──
  contextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    marginTop: Space.sm },
  contextText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  // ── Counter-offer side-by-side compare ──
  counterCompareBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: Space.md,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md },
  counterCompareCol: {
    flex: 1,
    alignItems: 'center',
    gap: Space.xxs },
  counterCompareLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase' },
  counterCompareValue: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] },
  // ── Expiry section ──
  expirySection: {
    paddingTop: Space.lg,
    paddingBottom: Space.md },
  expiryRow: {
    flexDirection: 'row',
    gap: Space.sm },
  expiryChip: {
    flex: 1,
    paddingVertical: Space.smPlus,
    minHeight: Control.hit,
    justifyContent: 'center',
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    alignItems: 'center' },
  expiryChipText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  expiryHint: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    marginTop: Space.sm },
  // ── Optional offer message (eBay "add a message" parity) ──
  // A quiet field on the flat canvas: surface fill applied inline at the call
  // site, one hairline-to-1pt border (the field boundary is the input's job),
  // body type. No card, no pill chrome — it sits between the expiry chips and
  // the summary like every other section on this screen.
  messageSection: {
    paddingTop: Space.lg,
    paddingBottom: Space.xs },
  messageInput: {
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    minHeight: 96,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  messageCounter: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    alignSelf: 'flex-end',
    marginTop: Space.xs,
    fontVariant: ['tabular-nums'] },
  // ── Review sheet: the note the author attached ──
  // The commitment step shows the note back before it is sent — the same
  // words the other party will read, stated as the author's. The label is a
  // quiet annotation, not an uppercase eyebrow: the sheet spends its one
  // eyebrow on the amount, and a quoted note does not need shouting.
  reviewMessageBlock: {
    marginTop: Space.md,
    gap: Space.xxs },
  reviewMessageLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  reviewMessageText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  // ── Summary section ──
  summarySection: {
    paddingTop: Space.lg },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  summaryLabelCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm },
  summaryLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  summaryValue: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Space.md,
    minHeight: Control.row },
  totalLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  totalValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'] },
  // ── Trust signal ──
  trustRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm,
    paddingTop: Space.lg },
  trustText: {
    flex: 1,
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily },
  // ── Error ──
  errorText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  errorBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: Space.smPlus },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.xsSm,
    paddingHorizontal: Space.smPlus,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    minHeight: Control.row },
  retryBtnText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  // ── Footer ──
  footer: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    paddingBottom: Platform.OS === 'ios' ? Space.lg : Space.md,
    borderTopWidth: StyleSheet.hairlineWidth },
  sendBtn: {
    width: '100%' },
  footerLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingVertical: Space.md },
  footerLoadingText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  // ── Review overlay ──
  reviewOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: ZIndex.sticky },
  reviewBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'transparent' },
  reviewSheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Platform.OS === 'ios' ? Space.xl : Space.lg,
    maxHeight: '85%' },
  reviewHandle: {
    width: 36,
    height: 4,
    borderRadius: Radius.full,
    alignSelf: 'center',
    marginBottom: Space.md },
  reviewTitle: {
    fontSize: TypographyV2.screenTitle.size,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    marginBottom: Space.md },
  reviewItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    marginBottom: Space.md },
  reviewItemInfo: {
    flex: 1,
    gap: Space.xxs },
  reviewItemTitle: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  reviewItemPrice: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  reviewAmountBox: {
    borderRadius: Radius.lg,
    padding: Space.md,
    alignItems: 'center',
    marginBottom: Space.md },
  reviewAmountLabel: {
    fontSize: TypographyV2.label.size,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.xs },
  reviewAmountValue: {
    fontSize: TypographyV2.display.size,
    fontFamily: TypographyV2.display.fontFamily,
    fontVariant: ['tabular-nums'] },
  // ── Review sheet: the counter's previous round ──
  // One quiet fact line under the dominant amount — where the negotiation
  // came from. The old two-column compare restated the new amount the box
  // was already showing at display size; the reference review step
  // (Depop's counter drawer, eBay's review experience) does not repeat the
  // number it is committing to, so the rail states the movement once.
  reviewPrevRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: Space.xs,
    marginTop: Space.md,
    paddingTop: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent' },
  reviewPrevLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  reviewPrevValue: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  reviewExpiry: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.sm,
    textAlign: 'center' },
  reviewSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  reviewSummaryLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  reviewSummaryValue: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] },
  reviewTotalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Space.md,
    minHeight: Control.row },
  reviewTotalLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  reviewTotalValue: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    fontVariant: ['tabular-nums'] },
  reviewCommitment: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    marginTop: Space.md,
    textAlign: 'center' },
  reviewActions: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.lg },
  reviewCancelBtn: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: Space.md,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
    minHeight: Control.row },
  reviewCancelText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  reviewConfirmBtn: {
    flex: 1 } });
