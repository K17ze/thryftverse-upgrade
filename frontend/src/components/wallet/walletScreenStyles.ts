import { StyleSheet } from 'react-native';
import { Control, LetterSpacing, Radius, Space, Typography } from '../../theme/designTokens';
import { TypographyV2, TABULAR_NUMERAL_FRAGMENT, numericPriceDisplayStyle } from '../../theme/typography.v2';

// Wallet balance — large numeric display, not a typographic token.

/** Screen-level styles for WalletScreen and its wallet/* sections —
 *  extracted to keep the orchestrator under the size budget. All colours
 *  are applied inline at the call sites, so this stays a static sheet. */
export const walletScreenStyles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md },
  activityHeaderButton: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  walletNavigationRow: {
    paddingHorizontal: 0 },

  // ── Refresh-failure notice (inline retry band) ──
  // Matches the AppInlineBanner inset geometry the screen's other status
  // banners render (marginH md, marginTop sm — see ROW_GEOMETRY.inset), so
  // the notice occupies the same band as the offline / reconciliation
  // banners it can stand in for.
  refreshNotice: {
    marginHorizontal: Space.md,
    marginTop: Space.sm },

  // ── Balance hero — flat, no card (spec 17 viewport 1) ──
  // The extra top breath is the dominant-object rule: the balance is the
  // first thing under the header and must own its band (Coinbase/Robinhood
  // hero rhythm — REA grounding, see ledgerViewModels amount-tone note).
  balanceHero: {
    paddingTop: Space.md,
    paddingBottom: Space.sm },
  balanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between' },
  balanceLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase' },
  // 44pt transparent hit area — visible eye glyph is 20pt
  eyeToggle: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -Space.xs },
  balanceMasked: {
    // The scale names this surface: priceDisplay is "the one number on a
    // screen (portfolio total, checkout hero, wallet balance)", at the
    // references' tight display-numeral leading. The old custom 40/44 sat
    // off the scale with looser lead than the documented 1.05–1.08 band.
    ...TypographyV2.priceDisplay,
    marginTop: Space.xs },
  // Largest text on screen — the priceDisplay role's ready-made tabular style,
  // so the hero carries both tabular forms from the one token instead of a bare
  // fontVariant, and the role's weight/tracking flow through (wave 90 money band).
  balanceValue: {
    ...numericPriceDisplayStyle,
    marginTop: Space.xs },
  balanceUnit: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: Typography.family.semibold },
  // Incoming positions sit directly under the spendable amount.
  balanceDeltaGroup: {
    marginTop: Space.sm },
  balanceDeltaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: Space.sm,
    gap: Space.sm },
  balanceDeltaText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  balanceDeltaValue: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: Typography.family.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing,
    ...TABULAR_NUMERAL_FRAGMENT },
  localFiatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xsSm },
  localFiatText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    ...TABULAR_NUMERAL_FRAGMENT },
  localFiatSuffix: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },

  // ── Primary actions — 3 equal-width buttons in a row ──
  actionRow: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.md },
  actionBtn: {
    flex: 1,
    minHeight: Control.row,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xxsXs,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.xxs },
  actionBtnPrimary: {
    borderWidth: 0 },
  actionBtnLabel: {
    textAlign: 'center',
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },

  // ── Sub-balance flat rows (restrained — muted, smaller) ──
  breakdownSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 0,
    paddingTop: Space.sm },
  subBalanceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.smPlus,
    gap: Space.md },
  subBalanceLabel: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  subBalanceValue: {
    flexShrink: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    ...TABULAR_NUMERAL_FRAGMENT,
    textAlign: 'right',
    letterSpacing: TypographyV2.body.letterSpacing },
  // ── Withdrawable (restrained — muted) ──
  withdrawableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 0,
    paddingVertical: Space.smPlus,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Space.md,
    marginTop: Space.lg },
  withdrawableLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  withdrawableLabel: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  withdrawableValue: {
    flexShrink: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    ...TABULAR_NUMERAL_FRAGMENT,
    textAlign: 'right',
    letterSpacing: TypographyV2.body.letterSpacing },

  // ── Transaction history ──
  txHistorySection: {
    marginTop: Space.lg },
  txHistoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.sm },
  txHistoryTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  txHistorySeeAll: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },

  // ── Skeleton ──
  skeletonSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Space.smPlus },

  // ── Safeguarding info (flat canvas, hairline divider — no card) ──
  disclosureSection: {
    paddingHorizontal: 0,
    paddingVertical: Space.md,
    gap: Space.xs },
  infoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  infoTitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  infoBody: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing },
  safeguardingLinksRow: {
    flexDirection: 'row',
    gap: Space.md,
    marginTop: Space.sm },
  safeguardingLink: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.wide,
    textTransform: 'uppercase' },
  infoDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginVertical: Space.sm } });
