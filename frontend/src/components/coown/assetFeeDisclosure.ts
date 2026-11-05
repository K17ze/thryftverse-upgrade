/**
 * assetFeeDisclosure — the one place a Co-Own asset's fees become text.
 *
 * What this replaces is the same disclosure written five times. The dossier ribbon built it twice inside
 * one file - once for the metadata fragments and once for the preview line beside the same button - the
 * overview metric row built it a third time, the dossier fee table a fourth with its own local helper it
 * then did not use for the trading-fee row sitting beside the rows that did use it, and the fee schedule a
 * fifth. Each copy stripped trailing zeros with its own expression, so the same fee could read "2.5%"
 * here and "2.50%" there depending on which screen happened to be drawing it. None of them were in the
 * reader's language: `toFixed` is dot-decimal and ungrouped for every reader on every language this app
 * ships.
 *
 * A fee is the number a person may later hold this platform to, on screens whose whole purpose is to say
 * what a position costs to hold and to trade. That makes it the clearest case in the app for one rule
 * applied once: the same precision, the same grouping, the same wording for absence.
 *
 * ## The two units, because this is where the money went wrong
 *
 * `MarketCoOwnAsset.tradingFeeRate` is a ratio. `CO_OWN_TRADE_FEE_RATE = 0.01` appears in the backend
 * (backend/api/src/routes/coOwn.ts:77) and in the frontend's own trade math (frontend/src/utils/tradeFlow.ts:9),
 * and the contract calls it "backend-authoritative proportional trading fee" - 0.01 is 1%.
 *
 * `asset.feeSchedule.managementFeePct`, `performanceFeePct` and `platformFeePct` are **percentage
 * numbers**, not ratios. The schema says so twice (backend/api/src/db/migrations/279_coown_wave11_contracts.sql:27
 * and :40-45): "Stored as percentages (NUMERIC(6,3)) so 1.5% = 1.500", "e.g. 1.500 = 1.5%",
 * "e.g. 20.000 = 20%". The route passes the column through unchanged -
 * `Number(row.management_fee_pct)` (backend/api/src/routes/coOwn.ts:6933-6935) - so the value that reaches
 * the app for a 1.5% management fee is 1.5, and for a 20% performance fee it is 20.
 *
 * The dossier fee block multiplied those by a hundred anyway: `(v * 100).toFixed(2)` behind a label that
 * said "Management fee". A 1.5% annual management fee was presented as **150% per year**, and a 20%
 * performance fee as **2000% of profit** - a fee disclosure on an investment product off by two orders of
 * magnitude, in the one block a holder reads before agreeing to one. The `CoOwnFeeScheduleEntry` this
 * file's `formatFeeTableAmount` formats is the same unit as the contract, and its documentation now names
 * it. The prospectus sheet that produces those entries used to multiply them by a hundred on the way in
 * (frontend/src/components/coown/CoOwnAssetProspectus.tsx) - the second half of the same error; it now
 * passes the contract values through unchanged.
 *
 * So both units are named here rather than inferred at the call site, and both conversions belong to the
 * money module (`percentNumberToRatio`, `basisPointsToRatio`), not to a `/ 100` or a `* 100` written in a
 * component.
 *
 * ## Precision and absence
 *
 * The precision is the money module's fee precision, `FEE_RATE_PERCENT_DIGITS`, fixed for the surface
 * rather than derived per value: two decimals is the precision every integer basis-point quote is exactly
 * representable in, it is coarser than the three the fee columns can store, and a fee table that printed
 * "1.5%" beside "20.00%" would be showing two kinds of number in one column. Robinhood's fee rows make
 * the same arrangement with a named hundredth-percent formatter
 * (com/robinhood/android/acatsin/borrowingfee/UiShortPositionFeeData.java:111-113, decompiled from the
 * extracted tree) while keeping the basis-point figure in the model.
 *
 * eBay keeps percentage fees as typed server data (`RecomputeBusinessProgramFeeDetailsQuery_ResponseAdapter
 * $BusinessProgramFeeDetails`, and the `FinalValueFee` adapters under `SellerPerformanceMetricsSalesQuery`)
 * and its percentage UI method takes a `com.ebay.mobile.currency.CurrencyAmount` as its first parameter,
 * with the percent sign applied by a suffix transformation rather than concatenated by the caller:
 * `PercentageFieldKt.PercentageField(CurrencyAmount, Function2, Modifier, TextStyle, boolean, Function1,
 * Composer, int, int)` - class evidence
 * ev_cd42c7c7eb38522cc012540ea2a7dc63336831c7c192e188d1ef3b2772f38ac1, decompiled body
 * ev_3cd0c8a9928b06810ca7f58e197490be4969ed60739d9d496dec8221695b4961. In that body a percentage is held
 * as `CurrencyAmount(intOrNull.intValue(), currencyAmount.getCurrencyCode())` through an integer state,
 * rejected when it is above 100, sanitised digit by digit, and - the part this file copies - an empty
 * field is passed on as `null`, not as zero. A fee that has not been published is not a fee of zero: the
 * schema says the same thing in every one of these columns ("NULL = not disclosed").
 */

import {
  FEE_RATE_PERCENT_DIGITS,
  formatFiatAmount,
  formatRatePercent,
  percentNumberToRatio,
  type RatePercentOptions,
} from '../../utils/currency';
import type { CoOwnFeeScheduleEntry } from './CoOwnFeeSchedule';

/**
 * What this market says when a fee has not been published. Each of the five surfaces used to spell an
 * absence its own way, which is how "Not published", "Not available" and a bare em dash all ended up
 * describing the same missing disclosure on different screens of the same asset. `null` reaching a
 * formatter is not zero, and it is not rendered as one.
 */
export const UNPUBLISHED_FEE = 'Not published';

/**
 * A rate the asset contract carries as a ratio: `tradingFeeRate` 0.01 is 1.00%.
 */
export function formatContractRatePercent(
  ratio: number | null | undefined,
  unavailable: string = UNPUBLISHED_FEE,
  options: RatePercentOptions = {},
): string {
  if (ratio == null || !Number.isFinite(ratio)) return unavailable;
  return formatRatePercent(ratio, FEE_RATE_PERCENT_DIGITS, options);
}

/**
 * A rate the fee contract carries as a percentage number: 1.5 is 1.50%, 20 is 20.00%. These are the
 * values `coOwn_assets.*_fee_pct` store and the API passes through, so nothing here multiplies them
 * again - see the note at the top of this file.
 */
export function formatTableRatePercent(
  percent: number | null | undefined,
  unavailable: string = UNPUBLISHED_FEE,
  options: RatePercentOptions = {},
): string {
  if (percent == null || !Number.isFinite(percent)) return unavailable;
  return formatRatePercent(percentNumberToRatio(percent), FEE_RATE_PERCENT_DIGITS, options);
}

/**
 * The amount at the right of a fee-table row: a rate in the unit the fee contract states, or a fixed
 * charge written in the currency the fee is actually charged in.
 *
 * A fixed fee is money, so it is written by the one function this app uses to write money -
 * `formatFiatAmount`, which reads the symbol, the locale and the decimals out of the currency itself.
 * The fee schedule used to build that string by hand: a pound sign in a template literal around a number
 * format with the locale named directly in the call, which could only produce a positive shape, so a
 * negative fee read as `£-150.00` - not how sterling writes negative money. Depop's shipped formatter is
 * explicit about that case: `com.depop.ymf.a(BigDecimal, Currency, boolean)` reads
 * `decimalFormat.getNegativePrefix()` and rewrites it as
 * `decimalFormatSymbols.getMinusSign() + currency.getSymbol()` with an empty negative suffix, so a refund
 * reads minus-then-symbol (evidence ev_21400e9f0b5797f3943a1f8d7b831dbb434d9196e6a33397caddcd8ac5e420c6).
 * `Intl`'s currency style does the same thing, and unlike the hand-written call it is guarded: if the
 * runtime cannot produce the format it falls back to the currency table's own symbol.
 */
export function formatFeeTableAmount(entry: CoOwnFeeScheduleEntry): string | null {
  if (entry.ratePct != null) return formatTableRatePercent(entry.ratePct);
  if (entry.fixedGbp != null) return formatFiatAmount(entry.fixedGbp, 'GBP');
  return null;
}
