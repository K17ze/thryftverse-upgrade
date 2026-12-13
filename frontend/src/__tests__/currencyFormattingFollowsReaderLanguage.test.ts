/**
 * Grouping is not one decision but two.
 *
 * A currency's convention belongs to the currency: GBP writes £1,234.56, JPY has no minor unit, INR
 * groups in lakhs. formatFiatAmount and formatUsd keep that behaviour, and the last test below exists
 * to say so - changing it would move money away from the convention of the money itself.
 *
 * 1ZE is the platform's own unit. It has no national convention to inherit, so the reader's language
 * is the only sensible source for how it is grouped, and three of these helpers used to use toFixed,
 * which is dot-decimal and ungrouped for every reader on every language the app ships.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { displayDiffersFromStoredCurrency, formatAuctionIze, basisPointsSpoken, basisPointsToRatio, formatBasisPoints, formatCoOwnIze, formatCoOwnGbp, formatFiatAmount, FEE_RATE_PERCENT_DIGITS, formatFeeRateFromBasisPoints, formatIzeAmount, formatIzeBalance, formatIzeRequirement, formatPrice, formatRatePercent, groupedNumber, formatUsd, numberFormatFor, parseAmountInput, percentNumberToRatio, currencyWriteConvention, ratePercentSpoken, storedCurrencyNote } from '../utils/currency';
import { readerLocale } from '../utils/readerLocale';
import { CURRENCIES } from '../constants/currencies';
import { formatLedgerMoney } from '../components/seller/hubViewModels';
import { alertBasisExplanation, alertBasisNote, alertDeleteCopy, alertDenominationNote, alertDirectionPhrase, alertNeedsDenominationNote, alertRowSummary, alertTargetCurrencyNote, alertTargetErrorCopy, isAlertTargetAlreadyMet, parseAlertTargetPrice } from '../components/coown/priceAlertAuthoring';
import { formatContractRatePercent, formatFeeTableAmount, formatTableRatePercent, UNPUBLISHED_FEE } from '../components/coown/assetFeeDisclosure';
import { formatWalletBalance } from '../components/wallet/walletViewModels';
import { setI18nLocale } from '../i18n/i18n';
import { formatCoOwnQuoteGbp } from '../utils/currency';

describe('1ZE amounts group the way the reader reads them', () => {
  it('groups an auction amount under English conventions', () => {
    expect(formatAuctionIze(1234.5, 'en')).toBe('1,234.50 1ZE');
  });

  it('groups the same amount under German conventions when the reader is on Deutsch', () => {
    expect(formatAuctionIze(1234.5, 'de')).toBe('1.234,50 1ZE');
  });

  it('groups the same amount under Spanish conventions, which differ from German ones', () => {
    // CLDR gives es a minimum-grouping rule of five integer digits, so 1234 is deliberately not
    // separated in Spanish while 1.234 is in German. Grouping is not one rule; the earlier code made
    // every reader see the same ungrouped number regardless of language.
    expect(formatAuctionIze(1234.5, 'es')).toBe('1234,50 1ZE');
    expect(formatAuctionIze(12345.5, 'es')).toBe('12.345,50 1ZE');
  });

  it('keeps the auction contract: two decimals, one uppercase suffix, no second suffix', () => {
    const out = formatAuctionIze(1234.5, 'en');
    expect(out).toMatch(/^[\d,]+\.50 1ZE$/);
    expect(out.match(/1ZE/g)).toHaveLength(1);
  });

  it('groups the internal 1ZE display too, including its six-decimal default', () => {
    expect(formatIzeAmount(1234.5, 2, 'de')).toBe('1.234,50 1ze');
    expect(formatIzeAmount(1234.5, 6, 'en')).toBe('1,234.500000 1ze');
  });

  it('formats six decimals without silently dropping precision', () => {
    expect(formatIzeAmount(0.000001, 6, 'en')).toBe('0.000001 1ze');
  });

  it('leaves a Co-Own amount readable and keeps its minus sign', () => {
    expect(formatCoOwnIze(1234.5, 2, 'de')).toBe('1.234,50 1ZE');
    expect(formatCoOwnIze(-1234.5, 2, 'de')).toBe('−1.234,50 1ZE');
  });

  it('still refuses to format a value that is not a number', () => {
    expect(formatCoOwnIze(Number.NaN)).toBe('— 1ZE');
  });

  it('defaults to the locale the reader is actually reading in', () => {
    // Asserted against the runtime's own resolution, not against a guessed locale.
    const locale = readerLocale();
    expect(typeof locale).toBe('string');
    expect(locale.length).toBeGreaterThan(1);
    expect(formatAuctionIze(1234.5)).toBe(formatAuctionIze(1234.5, locale));
    expect(formatCoOwnIze(1234.5)).toBe(formatCoOwnIze(1234.5, 2, locale));
    expect(formatIzeAmount(1234.5, 2)).toBe(formatIzeAmount(1234.5, 2, locale));
  });
});

describe('currency formatting stays with the currency', () => {
  it('a USD amount is still written the way USD is written', () => {
    expect(formatUsd(1234.5)).toBe('$1,234.50');
  });

  it('shows the extra precision of Co-Own quotes without turning a nonzero fee into zero', () => {
    expect(formatCoOwnQuoteGbp(1.0099)).toBe('£1.0099');
    expect(formatCoOwnQuoteGbp(0.0001)).toBe('£0.0001');
    expect(formatCoOwnQuoteGbp(1.02)).toBe('£1.02');
    expect(formatCoOwnQuoteGbp(0)).toBe('£0.00');
  });
});

describe('the money a seller is paid is written by the currency table, not by a private formatter', () => {
  /* The seller hub used to be a second implementation of a decision this app already makes in one place.
   * It held its own Intl configuration with 'en-GB' typed into it and a currency implied by the name of
   * the function, while the payload it was formatting had already named its currency
   * (`services/sellerHubApi.ts:51-57` carries `currency`, and the backend stamps the currency beside the
   * money it emits - `backend/api/src/routes/creatorAnalytics.ts:880,1147`, `routes/auctions.ts:1149`).
   *
   * Depop shows what the alternative costs. Its shipped APK contains one money formatter, built once
   * (`com.depop.mc8.G()` is `return new ymf(K(), w());`) from `NumberFormat.getCurrencyInstance(wqh.a())`
   * (evidence ev_10cd45897f1027c0e395e747a797f7017f8347a8e524de720a05217db091492d) and
   * `DecimalFormatSymbols.getInstance(wqh.a())` (evidence ev_53956138646875262f88a58f44dd57325fec2edc779c8747c2f7a6f4213a59fc),
   * where `wqh.a()` is `Locale.getDefault()` from `LocaleModule_ProvideUserLocaleFactory`
   * (evidence ev_825670707a1590199705a5b59de4c5511e3b8441415f0fc9c6630b693361cf0b): the reader's locale
   * supplies grouping and separators, and the currency is an argument on every call
   * (`ymf.a(bigDecimal, currency, false)` at `partial_refunds/app/PartialRefundsFragment.java:131,306,367`).
   * Screens receive that formatter; none of them configures currency formatting for itself.
   *
   * Thryftverse has the same rule in `utils/currency.ts`, which reads conventions out of `CURRENCIES`
   * (`GBP → en-GB`, `INR → en-IN`, `JPY → ja-JP`), and in `CreatorAnalyticsEarnings.tsx:30`, which
   * formats with the ledger currency the API reported. These cases hold the seller hub to that one path.
   * The compact reading of a six-figure aggregate is this screen's own presentation choice, so it is
   * tested as presentation - the symbol it wears is not.
   */
  it('writes a ledger figure exactly as the currency itself writes it', () => {
    expect(formatLedgerMoney(1234.5, 'GBP')).toBe(formatFiatAmount(1234.5, 'GBP'));
    expect(formatLedgerMoney(1234.5)).toBe('£1,234.50');
    expect(formatLedgerMoney(1234.5)).not.toBe('£1234.50');
  });

  it('follows the currency it is given rather than the one its name implies', () => {
    expect(formatLedgerMoney(1234.5, 'INR')).toBe(formatFiatAmount(1234.5, 'INR'));
    expect(formatLedgerMoney(12.5, 'INR')).toContain(CURRENCIES.INR.symbol);
    expect(formatLedgerMoney(12.5, 'INR')).not.toContain(CURRENCIES.GBP.symbol);
    // JPY is written the way its own locale writes it - ja-JP renders the fullwidth ￥, which is not
    // the halfwidth ¥ held in CURRENCIES for inline labels. The formatter follows the currency, which
    // is the point: the mapper adds no symbol of its own to an amount it was given.
    expect(formatLedgerMoney(12.5, 'JPY')).toBe(formatFiatAmount(12.5, 'JPY'));
    expect(formatLedgerMoney(12.5, 'JPY')).not.toContain(CURRENCIES.GBP.symbol);
  });

  it('keeps the compact reading of a six-figure aggregate without inventing a currency for it', () => {
    const compact = formatLedgerMoney(123456.78);
    expect(compact.startsWith(CURRENCIES.GBP.symbol)).toBe(true);
    expect(compact.length).toBeLessThan(formatFiatAmount(123456.78, 'GBP').length);
    // The threshold is presentation, not money: just below it, the figure is written in full.
    expect(formatLedgerMoney(99999.99)).toBe(formatFiatAmount(99999.99, 'GBP'));
  });

  it('refuses to write money the seller does not have', () => {
    expect(formatLedgerMoney(null)).toBe('—');
    expect(formatLedgerMoney(undefined)).toBe('—');
    expect(formatLedgerMoney(Number.NaN)).toBe('—');
    expect(formatLedgerMoney(-1234.5)).toBe(formatFiatAmount(-1234.5, 'GBP'));
  });
});

describe('money that is going back is written the way the currency writes negative money', () => {
  const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
  const feeSchedule = read('../components/coown/CoOwnFeeSchedule.tsx');
  const distributions = read('../components/coown/CoOwnDistributionCalendar.tsx');

  /* A hand-built money string can only ever take one shape: symbol, then digits. Depop's shipped
   * formatter treats the opposite case as worth writing code for - `com.depop.ymf.a(BigDecimal, Currency,
   * boolean)` reads `decimalFormat.getNegativePrefix()` and, when it isn't already the bare minus sign,
   * sets it to `decimalFormatSymbols.getMinusSign() + currency.getSymbol()` and clears the negative
   * suffix (evidence ev_21400e9f0b5797f3943a1f8d7b831dbb434d9196e6a33397caddcd8ac5e420c6), so money
   * leaving an account reads minus-first, then the currency's symbol, with no symbol trailing it.
   *
   * Two portfolio surfaces in Thryftverse were building money by hand - a £ in a template literal around
   * `toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })` - which produces
   * `£-1,234.56`, a shape sterling does not use, on a component whose own status table includes
   * `reversed`: a distribution being paid back to the holder. They now call `formatFiatAmount`, which is
   * what produces the string below, and which falls back to the currency table's own symbol when a
   * runtime cannot produce the format at all. The hand-written call had no fallback.
   */
  it('writes negative GBP with the sign first, as the currency does', () => {
    expect(formatFiatAmount(-1234.5, 'GBP')).toBe('-£1,234.50');
    expect(formatFiatAmount(-1234.5, 'GBP')).not.toContain('£-');
    // What the hand-built version produced: a symbol in front of a minus, from a template literal.
    expect(`£${(-1234.5).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`).toBe('£-1,234.50');
  });

  it('neither portfolio surface composes money for itself any more', () => {
    // The fee schedule now writes money through the module that owns this surface's fees
    // (`assetFeeDisclosure.ts`), and the distribution calendar calls the money module directly. Either
    // way, the file that draws the numbers does not build them.
    expect(feeSchedule).toContain("import { formatFeeTableAmount } from './assetFeeDisclosure'");
    expect(feeSchedule).not.toMatch(/formatFiatAmount\(/);
    expect(distributions).toContain("import { formatFiatAmount } from '../../utils/currency'");
    expect(distributions).toContain('formatFiatAmount(');
    for (const src of [feeSchedule, distributions]) {
      expect(src).not.toMatch(/toLocaleString\(/);
      expect(src).not.toMatch(/['"]£\$\{/);
      // No fraction-digits or currency-style configuration is left in these files: the decimals belong
      // to the currency, and the currency's conventions are decided in one place. (The business-date
      // helper these files use does name a locale, and that is correct - a civil date is not money.)
      expect(src).not.toMatch(/minimumFractionDigits|maximumFractionDigits|style: 'currency'/);
    }
    // The money call moved up a level, it did not disappear: a fixed fee in the fee table is still GBP
    // money, in the currency the schema names for it, written by the one function that writes money.
    expect(read('../components/coown/assetFeeDisclosure.ts')).toContain("formatFiatAmount(entry.fixedGbp, 'GBP')");
    expect(feeSchedule).toContain('formatFeeTableAmount(f)');
    expect(feeSchedule).toContain('formatFeeTableAmount(entry)');
    expect(distributions).toContain('formatDistributionMoney(');
    // The money on these surfaces is set in tabular figures, which is what the money line in a
    // financial table needs: digits that hold their columns as amounts change.
    expect(feeSchedule.match(/fontVariant: \['tabular-nums'\]/g)).toBeTruthy();
    expect(distributions.match(/fontVariant: \['tabular-nums'\]/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('a quote in a trading ladder is grouped the way its reader reads numbers', () => {
  const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
  const book = read('../components/coown/CoOwnOrderBook.tsx');
  const depthChart = read('../components/coown/CoOwnDepthChart.tsx');
  const depthPreview = read('../components/coown/CoOwnDepthPreview.tsx');

  /* The order book, the depth chart and the depth caption all printed their prices with a fixed dot
   * decimal, which is what a wire payload wants and what a reader does not: 1,234.50 in English,
   * 1.234,50 in Deutsch, and the same ungrouped 1234.50 in both.
   *
   * The reference shape is unambiguous here. Every method on eBay's shipped money API takes the reader's
   * locale as a required argument - formatDisplay(CurrencyAmount, java.util.Locale, boolean, boolean),
   * formatUserInput(EbayCurrency, java.util.Locale, Number, boolean) and parseUserInput(EbayCurrency,
   * java.util.Locale, String), 7 methods on com.ebay.mobile.currency.CurrencyFormatter read out of
   * com.ebay.mobile/base.apk through REA (evidence file .flagship/w142/rea-ebay-currencyformatter-
   * interface.json) - and Coinbase's display path dr.a.b(long, Currency, Locale targetLocale) builds
   * NumberFormat.getCurrencyInstance(targetLocale) and sets the symbol through currency.getSymbol(targetLocale).
   * Formatting lives in one place and the locale is handed to it. That is also how this app already
   * formats counts of units on the very same order-book rows, through formatFullCount.
   */
  it('groups a quote in the locale it is asked for, without a unit inside the digits', () => {
    expect(groupedNumber(1234.5, 2, 'en')).toBe('1,234.50');
    expect(groupedNumber(1234.5, 2, 'de')).toBe('1.234,50');
    expect(groupedNumber(1234567.891, 2, 'en')).toBe('1,234,567.89');
    expect(groupedNumber(0.5, 2, 'en')).toBe('0.50');
    // The unit is deliberately not part of the number: the ladder names it in the column header, and a
    // unit inside every row would say 1ZE twice. Surfaces that have nowhere else to put it - an auction
    // price, a balance line - already have formatCoOwnIze and formatAuctionIze for that.
    expect(groupedNumber(1234.5, 2, 'en')).not.toContain('1ZE');
    expect(formatCoOwnIze(1234.5)).toContain('1ZE');
    expect(groupedNumber(Number.NaN)).toBe('—');
    expect(groupedNumber(Number.POSITIVE_INFINITY)).toBe('—');
  });

  it('each quote in the ladder is formatted once and spoken as it is drawn', () => {
    for (const src of [book, depthChart, depthPreview]) {
      // The member is what matters, not the order the names appear in on the import line.
      expect(src).toMatch(/import \{[^}]*groupedNumber[^}]*\} from '\.\.\/\.\.\/utils\/currency'/);
    }
    // No price on these three surfaces is written with a fixed dot decimal any more, and neither is the
    // gap between the best bid and the best ask.
    expect(book).not.toMatch(/(level\.price|bestBid|bestAsk|spread|lastPrice)\.toFixed\(/);
    expect(book).not.toMatch(/spreadBps\.toFixed\(/);
    expect(depthChart).not.toMatch(/(bestBid|bestAsk|mid|lastPrice)\.toFixed\(/);
    expect(depthPreview).not.toMatch(/midPrice\.toFixed\(/);
    // One string per figure, feeding both the drawn text and the accessibility sentence: the numbers a
    // screen reader hears are the numbers on the screen. The level row builds its price once and uses it
    // in the row, in the stacked row and in the label that describes the row.
    expect(book.match(/levelPriceText/g)?.length).toBeGreaterThanOrEqual(3);
    expect(book).toContain('levelPriceText} GBP');
    expect(depthChart.match(/bestBidText/g)?.length).toBeGreaterThanOrEqual(2);
    expect(depthChart.match(/bestAskText/g)?.length).toBeGreaterThanOrEqual(2);
    expect(depthChart.match(/midPriceText/g)?.length).toBeGreaterThanOrEqual(2);
    expect(depthChart).toContain('best bid ${bestBidText} GBP');
    // A spoken ladder has no column header, so speech names the unit; a drawn ladder does have one, so
    // the rows do not repeat it. Both halves of that are checked, because either one alone is a defect.
    expect(book).toContain('Price · GBP');
    expect(book).not.toContain('levelPriceText} 1ZE 1ZE');
    expect(book).toContain('GBP, ');
    // The units in the same sentence were ungrouped while the units on the row were grouped.
    expect(book).toContain('${formatFullCount(level.size)} units');
    expect(book).toContain('${formatFullCount(cumulative)} cumulative units');
    expect(book).not.toMatch(/\$\{level\.size\} units/);
  });
});

describe('money a disclosure states in a currency is stated in that currency, to the minor units it has', () => {
  const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
  const recoursePanel = read('../components/coown/CoOwnRecoursePanel.tsx');
  const trustPanel = read('../components/coown/CoOwnTrustPanel.tsx');

  /* A seller's personal guarantee, a custodian's insurance limit and the value traded under that guarantee
   * are all stored as sterling with two minor units - max_liability_gbp NUMERIC(18,2) and
   * total_active_liability_gbp NUMERIC(18,2) in 101_coown_recourse_and_verification.sql, custody_coverage_gbp
   * NUMERIC(14,2) in 082_coown_asset_trust_profile.sql, written with roundTo(value, 2) and read back through
   * Number(...) in routes/coOwn.ts. The accountability panels showed them two ways a disclosure should not:
   * prefixed with the currency the reader has set their app to display, and rounded to whole pounds. A
   * guarantee of 49,990.60 read as 49,991 - the direction that overstates what a unit holder is covered
   * for - and a sterling limit could carry a dollar sign because of a setting on the reader's phone.
   *
   * The reference apps put the boundary in the same place. eBay's money value object holds
   * value:java.math.BigDecimal alongside currencyCode:java.lang.String and every arithmetic method
   * (add, subtract, multiplyBy, compareTo) returns CurrencyAmount, so digits belong to the money; its
   * formatter then takes the locale as an argument (com.ebay.mobile.currency.CurrencyFormatter, 7 methods,
   * read from com.ebay.mobile/base.apk through REA). Coinbase does the same split the other way round:
   * the currency comes from the amount in dr.a.b(long, Currency, Locale targetLocale) and the locale only
   * decides how the digits and the symbol are written. A policy limit is not a convertible quote. */
  it('keeps the minor units a guarantee has, in the currency the guarantee names', () => {
    const liability = 49990.6;
    expect(formatFiatAmount(liability, 'GBP')).toBe('£49,990.60');
    // The reader's display currency gives a different answer for the same number, which is exactly why it
    // is the wrong tool for a figure the insurer and the guarantee state in their own currency.
    expect(formatFiatAmount(liability, 'USD')).toBe('$49,990.60');
    expect(formatFiatAmount(liability, 'USD')).not.toBe(formatFiatAmount(liability, 'GBP'));
    // What the panels did before, expressed without any locale so the claim cannot pass by accident:
    // the value rounded up, 40 pence added to a liability a holder is reading about.
    expect(Math.round(liability)).toBe(49991);
    expect(Math.round(49990.4)).toBe(49990);
  });

  it('neither accountability surface rounds money or borrows the display currency symbol', () => {
    for (const src of [recoursePanel, trustPanel]) {
      expect(src).toContain("import { formatFiatAmount } from '../../utils/currency'");
      expect(src).not.toMatch(/Math\.round\(/);
      expect(src).not.toMatch(/toLocaleString\(/);
      expect(src).not.toContain('currencySymbol');
      expect(src).not.toContain('useFormattedPrice');
    }
    // The currency is named from the field that names it, not inherited from a default the reader can change.
    expect(recoursePanel).toContain("formatFiatAmount(amount, 'GBP')");
    expect(recoursePanel).toContain('accountabilityMoney(agreement.maxLiabilityGbp)');
    expect(recoursePanel).toContain('accountabilityMoney(sellerLiability.totalActiveLiabilityGbp)');
    expect(recoursePanel).toContain('accountabilityMoney(totalTradedValueGbp)');
    expect(trustPanel).toContain("formatFiatAmount(custodyCoverageGbp, 'GBP')");
  });
});

describe('a chart says the same numbers it draws', () => {
  const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
  const candleChart = read('../components/coown/CoOwnCandleChart.tsx');
  const priceChart = read('../components/coown/CoOwnPriceChart.tsx');

  /* A candle chart is read twice: once by eye off the axis labels, the last-price tag, the crosshair line
   * and the Last row, and once by ear through the accessibility summaries that stand in for the canvas.
   * Every one of those used a fixed-dot string built with toFixed, so a six-figure quote was said as
   * 1234567.89 and drawn the same way - ungrouped - while the same chart's volume already went through
   * formatFullCount and the price chart's High / Low / 24h volume footer already grouped through
   * formatCoOwnIze. The same number appeared two ways on one screen.
   *
   * Thryftverse's own shipped APK carries the runtime that decides this: REA over
   * frontend/android/app/build/outputs/apk/debug/app-debug.apk returns
   * com.facebook.hermes.intl.PlatformNumberFormatterICU (5 fields, 25 methods) holding
   * mNumberFormat:android.icu.text.NumberFormat and mLocaleObject:LocaleObjectICU, with setGrouping(boolean),
   * setFractionDigits(RoundingType, int, int) and configure(..., Notation, CompactDisplay) on it. Grouping and
   * decimal control for Intl.NumberFormat are native in this app, so the digits are not being shaped by a
   * string trick. The quotes themselves are two-decimal by storage - coOwn.ts reads open_gbp_minor,
   * high_gbp_minor, low_gbp_minor, close_gbp_minor from settled trades through the co-own history helper,
   * aggregating unit_price_gbp in minor units. Coinbase's magnitude ladder (p022c9.b.c raising maximumFractionDigits
   * to 4, 6, 8, 10 below 0.1, 0.001, 1e-5, 1e-8) is deliberately not copied: it exists for sub-cent crypto
   * prices, which this market does not have. */
  it('groups the quotes a chart renders instead of writing them with a fixed dot', () => {
    const quote = 1234567.89;
    expect(quote.toFixed(2)).toBe('1234567.89');
    expect(groupedNumber(quote, 2, 'en')).toBe('1,234,567.89');
    // A quote below one whole unit keeps its leading zero and its two decimals, as before.
    expect(groupedNumber(0.5, 2, 'en')).toBe('0.50');
    // A quote with no value is stated as unknown, not as a zero a trader would trade against.
    expect(groupedNumber(Number.NaN, 2, 'en')).toBe('—');
  });

  it('the candle chart formats each quote once and shares it between the drawn text and the spoken one', () => {
    expect(candleChart).toMatch(/import \{[^}]*groupedNumber[^}]*\} from '\.\.\/\.\.\/utils\/currency'/);
    expect(candleChart).not.toMatch(/(maxPrice|minPrice|first\.o|last\.c|lastPrice)\.toFixed\(/);
    expect(candleChart).not.toMatch(/crosshairCandle\.[ohlc]\.toFixed\(/);
    for (const name of ['open', 'high', 'low', 'close']) {
      expect(candleChart).toContain(`crosshairQuotes.${name}`);
    }
    // The last print is one value, drawn twice: the tag on the price axis and the Last row.
    expect(candleChart.match(/lastPriceText/g)!.length).toBeGreaterThanOrEqual(3);
    // Volume is said the way it is drawn, through the count formatter rather than raw.
    expect(candleChart).toContain('volume: formatFullCount(crosshairCandle.v)');
    expect(candleChart).not.toMatch(/volume \$\{candles\[crosshairIndex\]\.v\}/);
    // A change is a rate, not a quote: it keeps its own decimals, its own marker, and a word for
    // direction. The summary is the money module's rate string with the unit said out loud, because the
    // sentence already names direction in words and a symbol read aloud is heard as a sign.
    expect(candleChart).toContain('speakFormattedPercent(formatRatePercent(ratio, 1)');
    expect(candleChart).not.toMatch(/changePct\.toFixed\(/);
  });

  it('the price chart summary matches the footer it describes', () => {
    expect(priceChart).toMatch(/import \{[^}]*groupedNumber[^}]*\} from '\.\.\/\.\.\/utils\/currency'/);
    expect(priceChart).not.toMatch(/unitPriceGbp\.toFixed\(/);
    // The footer values are GBP read-model figures (period high/low derive
    // from settled executions' unit_price_gbp; the volume column is
    // volume24hGbp), so they are written in GBP — they used to carry the
    // 1ZE suffix on sterling numbers.
    expect(priceChart).toContain('formatCoOwnGbp(periodHigh)');
    expect(priceChart).toContain('formatCoOwnGbp(periodLow)');
    // The trade count in the summary is the count drawn in the footer.
    expect(priceChart).toContain('const trades = Math.max(0, tradeCount);');
    expect(priceChart).toContain('formatFullCount(trades)');
    expect(priceChart).not.toMatch(/\$\{Math\.max\(0, tradeCount\)\} trades/);
    // The sentence is assembled from copy-registry clauses so a reader in another
    // language hears the whole sentence, not English clauses glued onto numbers.
    // The opening clause names the unit the way the order book and the value
    // strip do — "Last trade {{price}} GBP" — because the key it used to read
    // (priceChart.summaryOpen) welded "1ZE" into its copy over a GBP series;
    // the age rides in the same clause so "last trade" is said once.
    expect(priceChart).toContain("t('market.lastTradeA11y', { price: groupedNumber(unitPriceGbp) })");
    expect(priceChart).toContain("t('market.lastTradeAgeA11y', { price: groupedNumber(unitPriceGbp), age: lastAgeLabel })");
    // The call forms are gone — the comment may still name the old key, but no
    // clause may be assembled from it any more.
    expect(priceChart).not.toContain("t('priceChart.summaryOpen'");
    expect(priceChart).not.toContain("t('priceChart.summaryLastTrade'");
    expect(priceChart).toContain("t('priceChart.summaryTrades', { count: trades, formatted: formatFullCount(trades) })");
    // The badge beside the chart states direction three ways - the trending icon, its colour, and the
    // caption under it - so its digits are a magnitude, and the sentence that stands in for the chart
    // says the same figure in words rather than a symbol. The word is the reader's, not a welded English one.
    expect(priceChart).toContain('formatRatePercent(marketMovePct24h! / 100, 1)');
    expect(priceChart).toContain('ratePercentSpoken(formatRatePercent(marketMovePct24h! / 100, 1), percentWord)');
    expect(priceChart).toContain("t('chart.summary.percentWord')");
    expect(priceChart).not.toMatch(/marketMovePct24h!\.toFixed\(/);
    expect(priceChart).not.toMatch(/\{isPositive \? '\+' : ''\}/);
  });
});

describe('a price alert is stated, entered and evaluated in one currency', () => {
  /**
   * An alert is a promise about a price, so it has the same obligations a balance does.
   *
   * coown_price_alerts stores target_price_gbp_minor as pence, and the evaluator compares that integer
   * against a GBP price mark scaled by 100 - the last settled trade, or COALESCE(appraisal_value_gbp,
   * unit_price_gbp) when no trade has settled - firing when the mark already satisfies the condition,
   * inclusive of equality. The authoring surface therefore has to state prices in that currency, keep the
   * target in that currency's own minor units, name the mark it will be measured against, and disclose
   * when the target is already satisfied. It used to do none of those: the current price was drawn with
   * the reader's display symbol on an unconverted GBP number while the row above declared the
   * denomination as GBP, the input was labelled with that same symbol and the value submitted as pence,
   * the field text was loosely parsed so a European-formatted £1,234.56 became a £1.23 alert, and a
   * target the current price already satisfied was created silently and notified unexplained.
   *
   * eBay's watch model carries the discipline this surface was missing. The decompiled
   * com.ebay.mobile.myebay.watching.evo.WatchlistItem holds currentPrice and originalRetailPrice as
   * typed Price values beside a Discount, an isPriceDrop boolean derived against a comparison basis, and a
   * hasConvertedPrice flag that says out loud when the price on screen was converted for display;
   * PRICE_DROP_SINCE_WATCHED_SIGNAL_ID numbers the drop against the price at the moment the item was
   * watched. A price statement names its basis and its currency, or it is not a statement.
   */
  const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
  const alertRules = read('../components/coown/priceAlertAuthoring.ts');
  const alertForm = read('../components/coown/CoOwnPriceAlertForm.tsx');
  const alertHook = read('../hooks/usePriceAlertForm.ts');
  const assetDetail = read('../screens/AssetDetailScreen.tsx');
  // Reading the evaluator is what makes these assertions cross-layer: the frontend and the worker are
  // checked against each other, not against each other's comments.
  const evaluator = read('../../../backend/api/src/workers/handlers/coOwnAlertEvaluatorHandler.ts');

  it('a target is kept in the pence the column stores, and refuses what it cannot keep', () => {
    expect(parseAlertTargetPrice('25')).toEqual({ ok: true, minorUnits: 2500 });
    expect(parseAlertTargetPrice('25.00')).toEqual({ ok: true, minorUnits: 2500 });
    expect(parseAlertTargetPrice(' 12.34 ')).toEqual({ ok: true, minorUnits: 1234 });
    expect(parseAlertTargetPrice('25.5')).toEqual({ ok: true, minorUnits: 2550 });
    expect(parseAlertTargetPrice('1234.56')).toEqual({ ok: true, minorUnits: 123456 });

    // The rule this replaced stopped reading "1.234,56" - £1,234.56 written the way much of the world
    // writes it - at the comma, and the handler scaled what survived into pence: 123 of them, an alert
    // stored at £1.23 for a target the reader wrote as £1,234.56.
    expect(parseFloat('1.234,56')).toBe(1.234);
    expect(Math.round(parseFloat('1.234,56') * 100)).toBe(123);
    expect(parseAlertTargetPrice('1.234,56')).toEqual({ ok: false, reason: 'invalid' });
    // And it rounded a target that has no place in a two-decimal currency.
    expect(Math.round(25.001 * 100)).toBe(2500);
    expect(parseAlertTargetPrice('25.001')).toEqual({ ok: false, reason: 'too-precise' });
    expect(parseAlertTargetPrice('1e3')).toEqual({ ok: false, reason: 'invalid' });
    expect(parseAlertTargetPrice('0')).toEqual({ ok: false, reason: 'not-positive' });
    expect(parseAlertTargetPrice('-5')).toEqual({ ok: false, reason: 'not-positive' });
    expect(parseAlertTargetPrice('-0.50')).toEqual({ ok: false, reason: 'not-positive' });
    // The same amount written carefully is still the same amount.
    expect(parseAlertTargetPrice('+5')).toEqual({ ok: true, minorUnits: 500 });
    expect(parseAlertTargetPrice('   ')).toEqual({ ok: false, reason: 'empty' });
  });

  it('the widest target it accepts is the widest price this market can hold', () => {
    // A price is NUMERIC(14,2); a target is a BIGINT. A larger target is stored happily and can never
    // be crossed, which is a dead alert the user believes is live. Twelve integer digits is where those
    // two facts meet.
    expect(parseAlertTargetPrice('999999999999.99')).toMatchObject({ ok: true });
    expect(parseAlertTargetPrice('1000000000000.00')).toEqual({ ok: false, reason: 'invalid' });
  });

  it('a rejected target is answered with the format this app itself writes', () => {
    // Every example used to be typed out here as "25.00" while every price on the same sheet is drawn
    // by the money module, and the one sentence served both a target rejected for its separators and
    // one rejected for its precision. The example now comes from the module, for the currency the
    // alert is stored in, so the hint the reader is given is a string the field will accept.
    const example = formatFiatAmount(25, 'GBP');
    expect(example).toBe('£25.00');
    expect(alertTargetErrorCopy('invalid')).toContain('British Pound');
    expect(alertTargetErrorCopy('invalid')).toContain('GBP');
    expect(alertTargetErrorCopy('invalid')).toContain(example);
    expect(alertTargetErrorCopy('too-precise')).toContain('penny');
    expect(alertTargetErrorCopy('too-precise')).toContain(example);
    expect(alertTargetErrorCopy('not-positive')).toContain('above zero');
    expect(alertTargetErrorCopy('not-positive')).toContain(example);
  });

  /* ─── Reading an amount back ─────────────────────────────────────────────────
   *
   * eBay's money API has both directions, as one shape. `com.ebay.mobile.currency.CurrencyFormatter`
   * is 7 methods and 0 fields - no locale held on the object, none inferred - with
   * `formatUserInput(EbayCurrency, java.util.Locale, Number, boolean)` out and
   * `parseUserInput(EbayCurrency, java.util.Locale, String): java.lang.Double` back. Read twice from
   * .flagship/oct13-rea/com.ebay.mobile/base.apk: the class inventory in .flagship/w156 (evidence
   * ev_f5c143a67f426b0e3304efa02a56286f1e018e25cae4b8833850889816763533) and the declared
   * declaration itself in .flagship/w157/rea-ebay-parseuserinput.txt (evidence
   * ev_a45cf82017cc15494d6c68ab854d4df42c7f66908043afae6b794deafeb7e208):
   *
   *     @Nullable
   *     Double parseUserInput(@NotNull EbayCurrency ebayCurrency, @NotNull Locale locale, @Nullable String str);
   *
   * That is a declaration on an interface, with no body, from an APK that is never executed: it
   * establishes the *shape* - currency first, locale second, a nullable value rather than a thrown
   * exception - and it establishes nothing about which separators any implementation accepts. The
   * tests below are the version of that shape this app has chosen, and they state the separators as
   * facts that can be falsified rather than as intentions.
   */
  it('every amount the module prints for a currency, it reads back for that currency', () => {
    // The claim a money field actually depends on: the string on the screen is a string the field can
    // read, in every currency this app holds amounts in, to the minor unit. A reader who copies a
    // price and pastes it into a target field is not doing anything unusual.
    const codes = Object.keys(CURRENCIES) as (keyof typeof CURRENCIES)[];
    expect(codes.length).toBe(9);
    // Stated in minor units, because that is the shape every money column in this app holds - pence in
    // target_price_gbp_minor, cents in the FX contract - and because a value with no exact
    // representation in a currency tests nothing. 123456 is 1,234.56 in a two-decimal currency and
    // 123,456 yen in a zero-decimal one, and both have to come back as the integer they started as.
    const MINOR_UNITS = [123456, 50, 99999999, 700, 1];
    for (const code of codes) {
      const scale = 10 ** currencyWriteConvention(code).fractionDigits;
      for (const minorUnits of MINOR_UNITS) {
        const printed = formatFiatAmount(minorUnits / scale, code);
        expect(parseAmountInput(printed, { currency: code }), `${code}: "${printed}"`).toEqual({
          ok: true,
          minorUnits,
        });
      }
    }
  });

  it('the separators are the currency\u2019s, and a different convention is refused rather than guessed', () => {
    // EUR is held in this app with de-DE conventions, and a value in euros is written that way.
    expect(parseAmountInput('1.234,56', { currency: 'EUR' })).toEqual({ ok: true, minorUnits: 123456 });
    expect(parseAmountInput('1,234.56', { currency: 'EUR' })).toEqual({ ok: false, reason: 'invalid' });
    // A symbol copied from the row above the field is part of what the reader pasted, on whichever side
    // that currency is written with it. And an amount copied off a screen with a minus on it is still a
    // readable amount: it is refused because it is not above zero, not because it could not be read.
    expect(parseAmountInput('\u00a31,234.56', { currency: 'GBP' })).toEqual({ ok: true, minorUnits: 123456 });
    expect(parseAmountInput('-\u00a31,234.56', { currency: 'GBP' })).toEqual({ ok: false, reason: 'not-positive' });
    expect(parseAmountInput('1.234,56\u00a0\u20ac', { currency: 'EUR' })).toEqual({ ok: true, minorUnits: 123456 });
    expect(parseAmountInput('-1.234,56\u00a0\u20ac', { currency: 'EUR' })).toEqual({ ok: false, reason: 'not-positive' });
    expect(parseAmountInput('1 234.56', { currency: 'GBP' })).toEqual({ ok: true, minorUnits: 123456 });
    // Extra zeros are the same amount written carefully; extra digits are a precision the currency
    // cannot hold, and the two are not the same answer.
    expect(parseAmountInput('1,234.500', { currency: 'GBP' })).toEqual({ ok: true, minorUnits: 123450 });
    expect(parseAmountInput('1,234.567', { currency: 'GBP' })).toEqual({ ok: false, reason: 'too-precise' });
    // Grouping must not smuggle a wider amount past the limit the column and the market agree on.
    expect(parseAmountInput('999,999,999,999.99', { currency: 'GBP' })).toEqual({ ok: true, minorUnits: 99999999999999 });
    expect(parseAmountInput('1,000,000,000,000.00', { currency: 'GBP' })).toEqual({ ok: false, reason: 'invalid' });
  });

  it('the digits the parser knows are the digits the formatter writes', () => {
    // CURRENCIES.AED is ar-AE. The parser takes its digit set from the same formatter rather than from a
    // table of numeral systems, so whatever digits this engine writes are the digits it reads - and the
    // assertion holds just as well on an engine that renders dirham amounts in Arabic-Indic glyphs.
    const convention = currencyWriteConvention('AED');
    const digits = numberFormatFor('ar-AE', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(1234567890);
    const readBack = Array.from(digits)
      .filter((character) => convention.digitGlyphs.includes(character))
      .map((character) => String(convention.digitGlyphs.indexOf(character)))
      .join('');
    expect(readBack).toBe('1234567890');
    expect(convention.group.length).toBeGreaterThan(0);
    // What this engine actually does with the dirham, recorded because it is not what the shape of the
    // locale suggests: the digits are Latin, the separators are Latin, and the currency token is written
    // after the amount with a full stop and a directional mark inside it. Stripping the token alone
    // leaves that trailing full stop attached to the number. Stripping the wrap the formatter wrote is
    // the writer's own step run backwards, and it is what makes the round trip above hold for AED.
    expect(formatFiatAmount(1234.56, 'AED')).toContain('1,234.56');
    expect(convention.suffix).toContain('\u062f.\u0625');
    expect(convention.prefix).toBe('');
  });

  it('a currency is written to the precision that currency has, not to two decimal places', () => {
    // Two independent sources in this very product already said the number: the money contract carries
    // MINOR_EXPONENT_OVERRIDES with JPY: 0 and a currencyMinorExponent() function (services/fxApi.ts),
    // and eBay overrides both ends of a locale's formatter from java.util.Currency
    // .getDefaultFractionDigits(). Only the display half was writing 1,234.56 yen - a price in a unit of
    // yen that does not exist. The one currency of the nine that changes is the one that has no minor
    // unit, and a caller that wants more precision still asks for it and still gets it.
    const yen = currencyWriteConvention('JPY');
    expect(yen.fractionDigits).toBe(0);
    expect(formatFiatAmount(1234.56, 'JPY')).not.toContain(yen.decimal);
    expect(formatFiatAmount(1234.56, 'JPY')).toContain('1,235');
    expect(formatFiatAmount(1234.56, 'JPY', 2)).toContain('1,234.56');
    expect(formatFiatAmount(1234.56, 'GBP')).toBe('\u00a31,234.56');
    // The same claim through the surface an asset row actually calls rather than only the helper it uses:
    // the dual mode renders the internal unit on one side and the display currency on the other, and the
    // yen side of it is a yen amount. (That unit's own label is written 1ze here and 1ZE elsewhere in
    // this app - a naming inconsistency this round left alone, recorded with the other money copy.)
    const dual = formatPrice({ izeAmount: 100, displayMode: 'both', currencyCode: 'JPY' });
    const [unitSide, currencySide] = dual.split(' · ');
    expect(unitSide).toMatch(/1ze$/);
    expect(unitSide).toContain('.00');
    expect(currencySide).toContain(yen.symbol);
    expect(currencySide).not.toContain(yen.decimal);
    // And the reader follows: a yen amount is read in yen, and a yen amount written to the fen is
    // refused for the precision it does not have rather than quietly rounded. Trailing zeros are not
    // precision - 1,234.00 yen is 1,234 yen written carefully, and a reader who types that is not making
    // an error the app should answer as one.
    expect(parseAmountInput('1,234', { currency: 'JPY' })).toEqual({ ok: true, minorUnits: 1234 });
    expect(parseAmountInput('1,234.56', { currency: 'JPY' })).toEqual({ ok: false, reason: 'too-precise' });
    expect(parseAmountInput('1,234.00', { currency: 'JPY' })).toEqual({ ok: true, minorUnits: 1234 });
    for (const code of Object.keys(CURRENCIES) as (keyof typeof CURRENCIES)[]) {
      if (code === 'JPY') continue;
      expect(currencyWriteConvention(code).fractionDigits).toBe(2);
    }
  });

  it('a target written in the reader\u2019s own conventions is read; one that means nothing in either is not', () => {
    // With no reader supplied the rule is the stored currency\u2019s alone, so the assertion above stays
    // true on any machine. With a reader, an amount that is not an amount in the stored currency at
    // all is read in the conventions it was actually written in.
    expect(parseAlertTargetPrice('1.234,56')).toEqual({ ok: false, reason: 'invalid' });
    expect(parseAlertTargetPrice('1.234,56', { readerLocale: 'en-GB' })).toEqual({ ok: false, reason: 'invalid' });
    expect(parseAlertTargetPrice('1.234,56', { readerLocale: 'de-DE' })).toEqual({ ok: true, minorUnits: 123456 });
    expect(parseAlertTargetPrice('1 234,56', { readerLocale: 'fr-FR' })).toEqual({ ok: true, minorUnits: 123456 });
    expect(parseAlertTargetPrice('\u00a31,234.56')).toEqual({ ok: true, minorUnits: 123456 });
    // "1.234" is not an amount in a two-decimal currency and is a grouped one in German, so it means
    // one thing: 1,234 pounds. An English reader still gets the precision answer for the same text.
    expect(parseAlertTargetPrice('1.234', { readerLocale: 'de-DE' })).toEqual({ ok: true, minorUnits: 123400 });
    expect(parseAlertTargetPrice('1.234')).toEqual({ ok: false, reason: 'too-precise' });
    // Bad in both conventions gets the answer in the currency the alert is stored in.
    expect(parseAlertTargetPrice('1.234,567', { readerLocale: 'de-DE' })).toEqual({ ok: false, reason: 'invalid' });
  });

  it('the field, the live hint and the submit handler apply one rule to one amount', () => {
    expect(alertRules).toContain('parseAmountInput(text, { currency: PRICE_ALERT_DENOMINATION })');
    expect(alertForm).toContain('parseAlertTargetPrice(alertTargetPrice, { readerLocale: readerLocale() })');
    expect(alertHook).toContain('parseAlertTargetPrice(alertTargetPrice, { readerLocale: readerLocale() })');
    expect(alertForm).toContain('import { readerLocale }');
    // The example the placeholder offers is the module\u2019s own rendering, not a typed format.
    expect(alertForm).toContain('const targetExample = formatFiatAmount(25, PRICE_ALERT_DENOMINATION);');
    expect(alertForm).toContain('placeholder={`e.g. ${targetExample}`}');
    expect(alertForm).not.toContain('"e.g. 25.00"');
  });

  it('the target field names the currency the alert is measured in when the sheet speaks another one', () => {
    // The contract stores pence and the evaluator measures a GBP mark, while the sheet draws prices and
    // labels the field in the asset\u2019s denomination. Where those meet, the field now says which
    // currency the trigger is measured in - the same disclosure the alert list already makes about rows.
    expect(alertTargetCurrencyNote('GBP')).toBeNull();
    const note = alertTargetCurrencyNote('JPY');
    expect(note).not.toBeNull();
    expect(note).toContain('British Pound');
    expect(note).toContain('GBP');
    expect(note).toContain('JPY');
    expect(alertForm).toContain('alertTargetCurrencyNote(denominationCode)');
  });

  it('the direction the form promises is the direction the confirmation reports', () => {
    expect(alertDirectionPhrase('above')).toBe('rises above');
    expect(alertDirectionPhrase('below')).toBe('drops below');
    expect(alertForm).toContain('alertDirectionPhrase(alertCondition)');
    expect(alertHook).toContain('alertDirectionPhrase(alertCondition)');
  });

  it('the price shown is the money module naming the denomination, not a symbol pasted on a number', () => {
    const shown = formatFiatAmount(48, 'GBP');
    expect(shown).toBe('£48.00');
    // What a reader browsing in USD used to be shown: the display symbol, an unconverted GBP amount.
    expect(shown).not.toBe(`${CURRENCIES.USD.symbol}48.00`);
  });

  it('the alert sheet states prices in the denomination it declares', () => {
    expect(alertForm).toContain('formatFiatAmount(currentPriceGbp, denominationCode)');
    expect(alertForm).not.toContain('currencySymbol');
    expect(alertForm).not.toContain('useFormattedPrice');
    expect(alertForm).not.toMatch(/currentPriceGbp\.toFixed\(/);
    // The field names the currency the target is stored in, not the one the reader browses in,
    // and the spoken label says the same thing the drawn one does.
    expect(alertForm).toContain('Target price ({denominationCode})');
    expect(alertForm).toContain('accessibilityLabel={`Target price in ${denominationCode}`}');
    // An unsupported code still has to render a real currency rather than an undefined symbol.
    expect(alertForm).toContain("denomination in CURRENCIES ? denomination : 'GBP'");
  });

  it('the form and the submit handler share one rule about what a target is', () => {
    expect(alertForm).toContain("from './priceAlertAuthoring'");
    expect(alertHook).toContain("from '../components/coown/priceAlertAuthoring'");
    // Neither side keeps a private second opinion about what a valid target is.
    expect(alertForm).not.toContain('TARGET_PATTERN');
    expect(alertHook).not.toContain('TARGET_PATTERN');
    expect(alertHook).toContain('parsed.minorUnits');
    expect(alertHook).not.toMatch(/parseFloat/);
    expect(alertHook).not.toMatch(/£\$\{/);
    expect(alertHook).not.toMatch(/priceNum/);
    expect(alertHook).toContain('formatFiatAmount(targetMajor, PRICE_ALERT_DENOMINATION)');
    // The CTA cannot submit a target the shared rule has already refused.
    expect(alertForm).toContain('disabled={alertSubmitting || !targetParse.ok}');
  });

  it('a target the current mark already satisfies is recognised as one, inclusive of equality', () => {
    expect(isAlertTargetAlreadyMet('above', 4800, 48)).toBe(true);
    expect(isAlertTargetAlreadyMet('above', 4800, 47.99)).toBe(false);
    expect(isAlertTargetAlreadyMet('below', 4800, 48)).toBe(true);
    expect(isAlertTargetAlreadyMet('below', 4800, 48.01)).toBe(false);
    // A mark that is not a number is not evidence about the future.
    expect(isAlertTargetAlreadyMet('above', 4800, Number.NaN)).toBe(false);
  });

  it('a target the current price already satisfies is disclosed before it is created', () => {
    expect(alertForm).toContain('isAlertTargetAlreadyMet(alertCondition, targetParse.minorUnits, currentPriceGbp)');
    expect(alertForm).toContain('already meets this target');
    // The shared guard follows the evaluator, which is inclusive of equality: the first pass whose mark
    // satisfies the condition is the pass that notifies.
    expect(alertRules).toContain('currentMinor >= targetMinorUnits');
    expect(alertRules).toContain('currentMinor <= targetMinorUnits');
    expect(evaluator).toContain("alert.condition === 'above'");
    expect(evaluator).toContain('currentMinor >= targetMinor');
    expect(evaluator).toContain('currentMinor <= targetMinor');
  });

  it('the mark an alert is measured against is named, and the screen shows the same one', () => {
    expect(evaluator).toContain('COALESCE(appraisal_value_gbp, unit_price_gbp)');
    expect(evaluator).toContain("settlement_status = 'settled'");
    expect(alertForm).toContain('Last settled trade');
    expect(alertForm).toContain('alertBasisExplanation()');
    const handedToForm = assetDetail.match(/alertCurrentPriceGbp=\{[\s\S]{0,900}?\}/);
    expect(handedToForm).not.toBeNull();
    expect(handedToForm![0]).toContain('asset.appraisalValueGbp');
    expect(handedToForm![0]).toContain('asset.unitPriceGbp');
  });
});

describe('an alert list shows each alert in the currency the alert is stored in', () => {
  /**
   * A list of alerts is a reader's inventory of promises they have made, and it renders them through
   * the reader's display settings: `formatFromFiat` goes via the 1ZE bridge and respects displayMode,
   * so the same stored target can appear as a dollar amount, as 1ZE units, or as 1ZE beside a dollar
   * amount. None of those is the amount in the contract - `coown_price_alerts.target_price_gbp_minor`
   * holds pence in one currency, and the evaluator compares that integer against a GBP price mark. The
   * row used to draw the converted number and nothing else, so a reader comparing two of their own
   * alerts was comparing figures whose unit they had to infer.
   *
   * The reference model states this as part of the data. The live REA read of
   * com.ebay.mobile.businesscomponent.itemcardparts.data.Price (extracted from com.ebay.mobile's
   * base.apk, three fields and their accessors) is `amount: String`, `currency: String`,
   * `isConverted: boolean`: a price in that product always travels with the currency it is expressed
   * in and a flag saying whether it was converted for display, and `WatchlistItem` aggregates it as
   * `hasConvertedPrice`. Showing a converted amount is not the problem; showing it without saying what
   * it was converted from is.
   *
   * The same read also carries the direction discipline the row was missing. eBay's watch rows derive
   * `isPriceDrop` against a stated baseline - `WatchlistItemKt.PRICE_DROP_SINCE_WATCHED_SIGNAL_ID`
   * numbers the drop against the price at the moment the item was watched - and the row's text is
   * composed from those states rather than from stored enum values. Thryftverse's list spliced
   * `alert.condition` straight into its sentences, which produced copy like "Remove the above £1,200.00
   * alert" and a spoken label that disagreed with what the row drew.
   */
  const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
  const alertsScreen = read('../screens/CoOwnPriceAlertsScreen.tsx');
  const alertRules = read('../components/coown/priceAlertAuthoring.ts');
  const alertForm = read('../components/coown/CoOwnPriceAlertForm.tsx');
  const patchRoute = read('../../../backend/api/src/routes/coOwn.ts');

  it('a reader shown a converted or re-united amount is told what the target actually is', () => {
    // Only a reader in fiat mode on the stored currency is seeing the amount as it is stored.
    expect(alertNeedsDenominationNote('fiat', 'GBP')).toBe(false);
    expect(alertNeedsDenominationNote('fiat', 'USD')).toBe(true);
    // 1ZE units are not the currency the alert is denominated in either.
    expect(alertNeedsDenominationNote('ize', 'GBP')).toBe(true);
    expect(alertNeedsDenominationNote('both', 'GBP')).toBe(true);
    const native = formatFiatAmount(1200, 'GBP');
    expect(native).toBe('£1,200.00');
    const note = alertDenominationNote(native);
    expect(note).toContain('GBP');
    expect(note).toContain('£1,200.00');
  });

  it('the row keeps the reader’s own currency for browsing and names the stored one beside it', () => {
    // The primary amount is still the reader's display currency - browsing in one's own currency is
    // the point of having it - and the disclosure is a separate line stating the stored currency.
    expect(alertsScreen).toContain('formatFromFiat(minor / 100, PRICE_ALERT_DENOMINATION)');
    expect(alertsScreen).toContain('formatFiatAmount(minor / 100, PRICE_ALERT_DENOMINATION)');
    expect(alertsScreen).toContain('alertNeedsDenominationNote(displayMode, currencyCode)');
    expect(alertsScreen).toContain('{showDenomination && (');
    expect(alertsScreen).toContain('alertDenominationNote(nativePriceText)');
    // The row does not name a currency in its own words: it uses the constant that says which one
    // the contract stores, so the copy cannot drift from the schema.
    expect(alertsScreen).not.toContain("'GBP'");
  });

  it('no sentence in the list is built out of a stored enum', () => {
    expect(alertsScreen).not.toContain('${alert.condition}');
    expect(alertsScreen).toContain('alertDirectionPhrase(alert.condition)');
    // The basis line the rows used to print asserted a specific mark and a crossing that the
    // evaluator's inclusive comparison does not guarantee.
    expect(alertsScreen).not.toContain('Trigger: Last trade price');
    expect(alertsScreen).not.toMatch(/crossed (above|below) target/);
  });

  it('the basis the list states is the basis the evaluator applies', () => {
    expect(alertsScreen).toContain('alertBasisNote()');
    expect(alertBasisNote()).toContain('last settled trade');
    expect(alertBasisNote()).toContain('reference value');
    // The authoring surface states the same fact at the length a form can carry, from the same module,
    // rather than keeping a second sentence of its own.
    expect(alertForm).toContain('alertBasisExplanation()');
    expect(alertForm).not.toContain('are compared against the last settled');
    expect(alertBasisExplanation()).toContain('last settled trade');
    expect(alertBasisExplanation()).toContain('reference value');
  });

  it('a triggered alert can be re-armed, and the action is the one the backend already performs', () => {
    expect(alertsScreen).toContain('toggleCoOwnPriceAlert(alert.id, true)');
    expect(alertsScreen).toContain('accessibilityLabel="Re-arm alert"');
    expect(alertsScreen).toContain('triggeredAt: null');
    expect(alertsScreen).toContain('activation_seq');
    // The client's optimistic shape mirrors what the update statement actually does.
    expect(patchRoute).toContain('triggered_at = CASE WHEN $3 THEN NULL ELSE triggered_at END');
    expect(patchRoute).toContain('activation_seq + 1');
  });

  it('a row says out loud what it draws, and a deletion quotes the stored amount', () => {
    expect(alertRowSummary('above', '£1,200.00', 'Paused')).toBe('Alert: rises above £1,200.00. Paused');
    expect(alertsScreen).toContain('alertRowSummary(alert.condition, nativePriceText, stateLine(alert, state))');
    expect(alertDeleteCopy('below', '£1,200.00')).toContain('stop notifying');
    expect(alertDeleteCopy('below', '£1,200.00')).toContain('drops below £1,200.00');
    expect(alertsScreen).toContain('alertDeleteCopy(alert.condition, formatAlertTarget(alert.targetPriceGbpMinor))');
  });

  it('the row is written once, so the disclosure cannot be applied to one group and missed in another', () => {
    // Three near-identical copies of the same markup is how this surface ended up stating its basis
    // three times and its currency nowhere. One renderer now owns all three groups.
    expect((alertsScreen.match(/styles\.alertPrice/g) ?? []).length).toBe(1);
    // One switch declaration = one row renderer. The screen now uses the
    // canonical AppSwitch primitive (2026-12-05 primitive unification), which
    // declares its own role internally, so the count keys on the element.
    expect((alertsScreen.match(/<AppSwitch/g) ?? []).length).toBe(1);
    expect((alertsScreen.match(/accessibilityLabel="Delete alert"/g) ?? []).length).toBe(1);
    expect((alertsScreen.match(/alertBasisNote\(\)/g) ?? []).length).toBe(1);
    expect((alertsScreen.match(/alertDenominationNote\(nativePriceText\)/g) ?? []).length).toBe(1);
    expect(alertRules).toContain('PRICE_ALERT_DENOMINATION');
  });
});

describe('a portfolio states its money in the currency the money is held in', () => {
  const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

  it('knows when a surface is about to show a value in a unit it was not stored in', () => {
    // The reader's display settings decide whether an amount on screen is the
    // stored amount. Only one combination is: fiat mode, on the storage currency.
    expect(displayDiffersFromStoredCurrency('GBP', 'fiat', 'GBP')).toBe(false);
    expect(displayDiffersFromStoredCurrency('GBP', 'fiat', 'USD')).toBe(true);
    expect(displayDiffersFromStoredCurrency('GBP', 'fiat', 'NGN')).toBe(true);
    expect(displayDiffersFromStoredCurrency('GBP', 'ize', 'GBP')).toBe(true);
    expect(displayDiffersFromStoredCurrency('GBP', 'both', 'GBP')).toBe(true);
  });

  it('names what the amounts were converted from, and says nothing when nothing was converted', () => {
    expect(storedCurrencyNote('GBP', 'fiat', 'GBP')).toBeNull();
    const note = storedCurrencyNote('GBP', 'fiat', 'USD');
    expect(note).toContain('held in GBP');
    expect(note).toContain('converted to USD');
    expect(storedCurrencyNote('GBP', 'ize', 'USD')).toContain('converted to 1ZE units');
    expect(storedCurrencyNote('GBP', 'both', 'USD')).toContain('1ZE units and USD');
  });

  it('is one rule, not a copy per surface', () => {
    const alertRules = read('../components/coown/priceAlertAuthoring.ts');
    // The alert list was the first surface to need this. The portfolio now asks
    // the money module the same question, so the two cannot drift apart.
    expect(alertRules).toContain('displayDiffersFromStoredCurrency(PRICE_ALERT_DENOMINATION');
    expect(alertRules).not.toContain("currencyCode === PRICE_ALERT_DENOMINATION");
  });

  it('states the storage currency the backend actually returns', () => {
    const viewModels = read('../components/portfolio/portfolioViewModels.ts');
    expect(viewModels).toContain("export const PORTFOLIO_RECORD_CURRENCY: SupportedCurrencyCode = 'GBP'");
    expect(viewModels).toContain('total_value_gbp_minor');
    // The claim is checked against the endpoint that produces the totals, not
    // asserted from the view model alone.
    expect(read('../../../backend/api/src/routes/coOwn.ts')).toContain('total_value_gbp_minor');
    expect(read('../../../backend/api/src/routes/coOwn.ts')).toContain('per_unit_value_gbp_minor');
  });

  it('draws every portfolio amount through one renderer the screen binds to that currency', () => {
    const screen = read('../screens/PortfolioScreen.tsx');
    expect(screen).toContain('formatFromFiat(amountGbpMajor, PORTFOLIO_RECORD_CURRENCY)');
    expect(screen).toContain('storedCurrencyNote(PORTFOLIO_RECORD_CURRENCY, displayMode, currencyCode)');
    expect(screen).toContain('currencyNote={currencyNote}');
    expect(screen).toContain('formatAmount={formatAmount}');
    for (const surface of [
      '../components/portfolio/PortfolioSummaryCard.tsx',
      '../components/portfolio/PortfolioPnlSection.tsx',
      '../components/portfolio/PortfolioInsightsTab.tsx',
      '../components/coown/CoOwnPortfolioPerformanceChart.tsx',
    ]) {
      expect(read(surface)).toContain('formatAmount: BoundCurrencyRenderer');
    }
  });

  it('does not put a 1ZE suffix on money that is stored in a currency', () => {
    // 1ZE is USD-anchored at par (backend/api/src/lib/pricingEngine.ts:5). A
    // figure from a **_gbp column is not a 1ZE figure, and relabelling it is how
    // a total stops matching the rows under it.
    for (const surface of [
      '../components/portfolio/PortfolioSummaryCard.tsx',
      '../components/portfolio/PortfolioPnlSection.tsx',
      '../components/portfolio/PortfolioInsightsTab.tsx',
      '../components/coown/CoOwnPortfolioPerformanceChart.tsx',
    ]) {
      expect(read(surface)).not.toContain('unit="1ZE"');
    }
    const chart = read('../components/coown/CoOwnPortfolioPerformanceChart.tsx');
    expect(chart).not.toContain('formatCoOwnIze(');
    // A ratio between two amounts of the same money carries no currency, and it
    // is not a quote: it stays a rate, now marked with the reader's own marker
    // instead of the word "pct" bolted on after the digits.
    expect(chart).toContain('formatRatePercent(unrealizedRatio');
    expect(chart).not.toContain('unit="pct"');
  });

  it('speaks the cost-vs-value amounts it draws, from the same strings', () => {
    const chart = read('../components/coown/CoOwnPortfolioPerformanceChart.tsx');
    expect(chart).toContain('const costBasisText = formatAmount(totalCostBasisGbp);');
    expect(chart).toContain('Cost basis ${costBasisText}');
    expect(chart).toContain('current value ${markedValueText}');
    expect(chart).toContain('{costBasisText}');
    expect(chart).toContain('{markedValueText}');
  });

  it('money on a portfolio row is drawn with tabular figures', () => {
    const sheet = read('../components/portfolio/portfolioScreenStyles.ts');
    const pnlValue = sheet.slice(sheet.indexOf('pnlValue: {'));
    expect(pnlValue.slice(0, 400)).toContain("fontVariant: ['tabular-nums']");
    // The currency qualifier is prose: it must reflow rather than clamp.
    const note = sheet.slice(sheet.indexOf('currencyNote: {'));
    expect(note.slice(0, 400)).not.toContain('tabular-nums');
  });
});

describe('a rate is written as a rate, in the reader’s locale', () => {
  const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
  // Reference shape, from trees already in this workspace: Coinbase’s rate method
  // (`p022c9.b` in the coinbase JADX tree) takes `NumberFormat.getPercentInstance(
  // Locale.getDefault())`, caps the digits, formats `Math.abs(value)` and puts the
  // direction outside the number as ▲ / ▼. eBay’s `PercentageTextFieldKt` reads the
  // percent character out of `DecimalFormatSymbols.getPercent()` and handles the
  // U+00A0 some locales put before it. `Intl.NumberFormat` with `style: 'percent'`
  // is the same platform facility on this runtime, and the outputs below are what
  // it actually produces here.
  it('marks a share with the marker the reader’s language uses', () => {
    expect(formatRatePercent(0.124, 1, { locale: 'en-GB' })).toBe('12.4%');
    expect(formatRatePercent(0.124, 1, { locale: 'fr-FR' })).toBe('12,4\u00a0%');
    expect(formatRatePercent(0.124, 1, { locale: 'de-DE' })).toBe('12,4\u00a0%');
  });

  it('keeps the digits a magnitude where the row already carries the direction', () => {
    // The performers row has an arrow and a colour; the chart row has a colour and
    // a signed amount beside it. Repeating the direction inside the number is how
    // the drawn value and the spoken value stopped matching.
    expect(formatRatePercent(-0.124, 1, { locale: 'en-GB' })).toBe('12.4%');
    expect(formatRatePercent(0.124, 1, { locale: 'en-GB' })).toBe('12.4%');
  });

  it('signs the digits only where the number stands alone beside signed money', () => {
    expect(formatRatePercent(-0.015, 2, { locale: 'en-GB', signed: true })).toBe('-1.50%');
    expect(formatRatePercent(0.015, 2, { locale: 'en-GB', signed: true })).toBe('+1.50%');
    // A rate of zero is never signed, whichever way the caller asked for it.
    expect(formatRatePercent(0, 2, { locale: 'en-GB', signed: true })).toBe('0.00%');
    // The sign is the locale’s own, so a rate matches the money written next to it.
    expect(formatRatePercent(-0.015, 2, { locale: 'de-DE', signed: true })).toBe('-1,50\u00a0%');
  });

  it('says the unit as a word and keeps the digits it drew', () => {
    expect(ratePercentSpoken(formatRatePercent(0.124, 1, { locale: 'en-GB' }))).toBe('12.4 percent');
    expect(ratePercentSpoken(formatRatePercent(0.124, 1, { locale: 'fr-FR' }))).toBe('12,4 percent');
    expect(ratePercentSpoken(formatRatePercent(0.015, 2, { locale: 'en-GB', signed: true }))).toBe('+1.50 percent');
    expect(ratePercentSpoken('—')).toBe('—');
  });

  it('does not invent a rate for a value that has none', () => {
    expect(formatRatePercent(Number.NaN, 1, { locale: 'en-GB' })).toBe('—');
    expect(formatRatePercent(Number.POSITIVE_INFINITY, 1, { locale: 'en-GB' })).toBe('—');
  });

  it('degrades an unusable locale rather than the number', () => {
    // The engine layer of a shipping Hermes app (Coinbase’s PlatformNumberFormatterICU)
    // resolves an unformattable locale down to one it can serve. A surface that
    // crashed on a bad tag would lose the figure entirely.
    expect(formatRatePercent(0.124, 1, { locale: 'this-is-not-a-locale' })).toBe('12.4%');
  });

  it('the portfolio’s rate rows go through the shared rate formatter', () => {
    for (const surface of [
      '../components/portfolio/PortfolioSummaryCard.tsx',
      '../components/portfolio/PortfolioAllocationCard.tsx',
      '../components/portfolio/PortfolioPerformersCard.tsx',
      '../components/coown/CoOwnPortfolioPerformanceChart.tsx',
    ]) {
      const src = read(surface);
      expect(src).toContain('formatRatePercent(');
      // Neither a unit word bolted onto the digits nor a hand-rounded string.
      expect(src).not.toMatch(/unit="pct"/);
      expect(src).not.toContain('toFixed(');
    }
  });

  it('draws and speaks the same rate from one formatted string', () => {
    const chart = read('../components/coown/CoOwnPortfolioPerformanceChart.tsx');
    expect(chart).toContain('const unrealizedRateText = formatRatePercent(unrealizedRatio');
    expect(chart).toContain('{unrealizedRateText}');
    expect(chart).toContain('ratePercentSpoken(unrealizedRateText)');
    const performers = read('../components/portfolio/PortfolioPerformersCard.tsx');
    expect(performers).toContain('const rateText = formatRatePercent(ratio, 1);');
    expect(performers).toContain('ratePercentSpoken(rateText)');
    expect(performers).toContain('{rate.rateText}');
    // A return that cannot be measured is stated as unknown, not as a number.
    expect(performers).toContain('return unknown');
  });

  it('a rate row keeps tabular figures like the money beside it', () => {
    const sheet = read('../components/portfolio/portfolioScreenStyles.ts');
    const rate = sheet.slice(sheet.indexOf('rateValue: {'));
    expect(rate.slice(0, 400)).toContain("fontVariant: ['tabular-nums']");
    const chart = read('../components/coown/CoOwnPortfolioPerformanceChart.tsx');
    const chartRate = chart.slice(chart.indexOf('rateValue: {'));
    expect(chartRate.slice(0, 400)).toContain("fontVariant: ['tabular-nums']");
    // The shares in the allocation card are figures, so they get the same stable
    // widths; the currency qualifier above the money stays prose.
    const allocation = read('../components/portfolio/PortfolioAllocationCard.tsx');
    expect(allocation).toContain('styles.rateValue');
  });

  it('leaves no surface to mark a percent by hand', () => {
    const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
    // Two surfaces interpolated a raw number and a '%' into their own summary
    // sentences, and the house numeric component spelled the unit as the word
    // "pct". All three now ask the money module for the rate.
    const strip = read('../components/coown/CoOwnValueStrip.tsx');
    expect(strip).toContain('formatRatePercent(');
    expect(strip).toContain('ratePercentSpoken(');
    expect(strip).not.toMatch(/\$\{premiumPct\}%/);

    const panel = read('../components/coown/CoOwnOwnershipPanel.tsx');
    expect(panel).toContain('formatRatePercent(');
    expect(panel).toContain('ratePercentSpoken(');
    expect(panel).not.toMatch(/Pct\.toFixed\(/);

    const house = read('../components/ui/CoOwnNumericText.tsx');
    expect(house).toContain("unit === 'pct'");
    expect(house).toContain('formatRatePercent(');
    expect(house).toContain('ratePercentSpoken(');
    // The unit word is only ever appended to a unit that is not a rate.
    expect(house).toContain("!isRate && showUnit && unit");

    // The rest of the app's hand-written rates. Each of these built a rate string
    // out of toFixed and a '%' typed into the sentence, in one fixed locale, with
    // the direction assembled by hand beside it. Where a surface already states
    // direction - a trend icon, the words "above"/"below", a colour - the digits
    // are a magnitude; where the number stands beside signed money it keeps its
    // sign. Surfaces still carrying a hand-written rate are named in the report
    // rather than asserted here, because they are being edited in another lane.
    const ownership = read('../components/coown/asset-detail/AssetOwnershipSection.tsx');
    expect(ownership).toContain('formatRatePercent(');
    expect(ownership).not.toMatch(/(unrealizedPnlPct|activeBuyoutOfferPremiumPct|distributionYieldPct)\.toFixed\(/);

    const priceChart = read('../components/coown/CoOwnPriceChart.tsx');
    expect(priceChart).not.toMatch(/marketMovePct24h!\.toFixed\(/);

    const candles = read('../components/coown/CoOwnCandleChart.tsx');
    expect(candles).not.toMatch(/changePct\.toFixed\(/);

    const members = read('../components/coown/syndicate/MemberList.tsx');
    expect(members).toContain('formatRatePercent(');
    expect(members).not.toMatch(/sharePctOfPool\([^)]*\)\.toFixed\(/);

    const row = read('../components/coown/syndicate/SyndicateRow.tsx');
    expect(row).toContain('formatRatePercent(');
    expect(row).not.toMatch(/sharePct\.toFixed\(/);
  });

  it('a fee quoted in basis points reaches the reader as the percentage they are charged', () => {
    // Two decimals, chosen for the surface rather than derived per value, because that is the precision
    // every integer basis-point quote is exactly representable in - a basis point is a hundredth of a
    // percent - and a fee list that switched between "2%" and "1.37%" depending on what the last quote
    // happened to be is showing two kinds of number. The references land on the same arrangement: a
    // borrowing-fee UI model exposes borrowFeePercentage and formats it through a hundredth-percent
    // formatter (UiShortPositionFeeData.getFormattedBorrowFee(), decompiled source at
    // com/robinhood/android/acatsin/borrowingfee/UiShortPositionFeeData.java:111-113), the same formatter
    // fills the "Borrowing fee" row string in AcatsInPartialEquityAssetFragment.java:456, and the graded
    // family next to it - getWholeNumberPercentFormat, getTenthPercentFormat, getHundredthPercentFormat,
    // with FormatsLocalized variants for each - is what a shipping app uses when a rate needs fewer
    // digits. What stays in the model is the basis-point figure: Coinbase carries conversion_markup_bps as
    // a wire field (p061uq/e.java:324 in the extracted Coinbase tree) and Robinhood fills its
    // order-confirmation FX disclaimer from McwFxRate.getFormattedBasisPointPercentage()
    // (MacEquityOrderState.java:635). A book may speak in basis points. A fee row should not.
    expect(FEE_RATE_PERCENT_DIGITS).toBe(2);
    expect(formatFeeRateFromBasisPoints(200, { locale: 'en-GB' })).toBe('2.00%');
    expect(formatFeeRateFromBasisPoints(137, { locale: 'en-GB' })).toBe('1.37%');
    expect(formatFeeRateFromBasisPoints(0, { locale: 'en-GB' })).toBe('0.00%');
    // A credited fee is still a fee row. The direction belongs to the amount drawn beside it, so the rate
    // itself stays a magnitude, the same rule every other rate row in this suite holds.
    expect(formatFeeRateFromBasisPoints(-200, { locale: 'en-GB' })).toBe('2.00%');
    expect(formatFeeRateFromBasisPoints(137, { locale: 'de-DE' })).toBe('1,37\u00a0%');
    expect(formatFeeRateFromBasisPoints(Number.NaN, { locale: 'en-GB' })).toBe('—');
    // And the two units rates arrive in are named instead of assumed. Those formatters take the ratio -
    // Robinhood's included - and a percentage number is a hundred times a ratio.
    expect(basisPointsToRatio(137)).toBeCloseTo(0.0137, 12);
    expect(percentNumberToRatio(12.4)).toBeCloseTo(0.124, 12);
    expect(formatRatePercent(percentNumberToRatio(12.4), 1, { locale: 'en-GB' })).toBe('12.4%');
  });

  it('the funding sheet and the conversion flow state a fee as the rate it is', () => {
    const sheet = read('../components/wallet/AddMoneySheet.tsx');
    expect(sheet).toContain('formatFeeRateFromBasisPoints(LOAD_FEE_BPS_ESTIMATE)');
    expect(sheet).toContain('Platform fee (${formatFeeRateFromBasisPoints(cardFeeBps)})');
    expect(sheet).toContain('Fee (${formatFeeRateFromBasisPoints(p.feeBps)})');
    // The fee this sheet estimates and the rate it prints beside that estimate come from one number now,
    // so the row and the label cannot disagree about what a person is being charged.
    expect(sheet).toContain('const LOAD_FEE_RATE_ESTIMATE = basisPointsToRatio(LOAD_FEE_BPS_ESTIMATE);');
    expect(sheet).not.toMatch(/\$\{[A-Za-z0-9_.]*[Bb]ps[A-Za-z0-9_.]*\} bps/);
    // What did not move is the contract: the backend quote still carries feeBps, and this is a decision
    // about what a reader is shown, not about what the service trades in.
    expect(sheet).toContain('cardOp?.feeBps');
    for (const surface of [
      '../components/wallet/ConvertReviewStep.tsx',
      '../components/wallet/ConvertReceiptStep.tsx',
    ]) {
      const src = read(surface);
      expect(src).toContain('Platform fee (${formatFeeRateFromBasisPoints(');
      expect(src).not.toMatch(/feeBps\} bps/);
    }
  });

  it('an allocation share and a premium-of-NAV line are rates a reader can read', () => {
    const allocation = read('../components/coown/CoOwnPortfolioAllocation.tsx');
    expect(allocation).toContain('formatRatePercent(s.fraction, 1)');
    expect(allocation).toContain('ratePercentSpoken(formatRatePercent(s.fraction, 1))');
    expect(allocation).not.toContain('toFixed(');

    const storytelling = read('../components/coown/CoOwnPortfolioStorytelling.tsx');
    expect(storytelling).toContain('formatRatePercent(percentNumberToRatio(');
    expect(storytelling).toContain('ratePercentSpoken(premiumFigure)');
    // The premium cell carries direction three ways - sign, colour, glyph - and only one of them is a
    // thing a screen reader should hear. The number it hears names the unit and says whether the market
    // is above or below the valuation, which is the part the colour and the triangle are carrying.
    expect(storytelling).toContain('accessibilityLabel={premiumSpoken}');
    expect(storytelling).toContain('accessible={false} accessibilityElementsHidden');
    expect(storytelling).not.toMatch(/premiumPct(!|\?)?\.toFixed\(/);
    expect(storytelling).not.toContain('toFixed(');
  });
});

describe('a Co-Own asset states its fees in the unit its fee contract uses', () => {
  const readSurface = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
  const stripTrailingZeros = '.replace(/\\.00$/, \'\')';

  it('a percentage number from the fee columns is not multiplied again on the way to the screen', () => {
    // coOwn_assets.management_fee_pct stores 1.500 for a 1.5% fee and performance_fee_pct stores 20.000
    // for a 20% one - the migration states it outright ("Stored as percentages (NUMERIC(6,3)) so
    // 1.5% = 1.500", backend/api/src/db/migrations/279_coown_wave11_contracts.sql:27) - and the route
    // passes the column through as Number(row.management_fee_pct). The dossier fee block multiplied them
    // anyway, so a 1.5% annual management fee was drawn as "150% per year" and a 20% performance fee as
    // "2000% of profit", in the one block a unit-holder reads before agreeing to a position.
    expect(formatTableRatePercent(1.5, UNPUBLISHED_FEE, { locale: 'en-GB' })).toBe('1.50%');
    expect(formatTableRatePercent(20, UNPUBLISHED_FEE, { locale: 'en-GB' })).toBe('20.00%');
    expect(formatTableRatePercent(0, UNPUBLISHED_FEE, { locale: 'en-GB' })).toBe('0.00%');
    // The trading fee the same screens show is the opposite unit - a ratio, 0.01 for 1%, carried by
    // CO_OWN_TRADE_FEE_RATE in the backend route and in the frontend's own trade math - so it is
    // converted once, by the function that says which unit it expects.
    expect(formatContractRatePercent(0.01, UNPUBLISHED_FEE, { locale: 'en-GB' })).toBe('1.00%');
    expect(formatContractRatePercent(0.025, UNPUBLISHED_FEE, { locale: 'en-GB' })).toBe('2.50%');
    // A rate in another language is still the same rate: the marker is the reader's own.
    expect(formatTableRatePercent(1.5, UNPUBLISHED_FEE, { locale: 'fr-FR' })).toBe('1,50\u00a0%');
    expect(formatContractRatePercent(0.015, UNPUBLISHED_FEE, { locale: 'de-DE' })).toBe('1,50\u00a0%');
    // Absence is not zero, in either unit. The schema says "NULL = not disclosed" for every one of these
    // columns, and eBay's percentage field passes an empty field on as null rather than 0 for the same
    // reason (PercentageFieldKt.PercentageField, decompiled body
    // ev_3cd0c8a9928b06810ca7f58e197490be4969ed60739d9d496dec8221695b4961).
    expect(formatContractRatePercent(null)).toBe(UNPUBLISHED_FEE);
    expect(formatTableRatePercent(undefined)).toBe(UNPUBLISHED_FEE);
    expect(formatContractRatePercent(Number.NaN)).toBe(UNPUBLISHED_FEE);
    // One entry, whichever field it carries. A rate is a rate; a fixed charge is money, in the currency
    // the schema names for it ("One-time sourcing/acquisition fee in GBP").
    expect(formatFeeTableAmount({ label: 'Management fee', ratePct: 1.5 })).toBe('1.50%');
    expect(formatFeeTableAmount({ label: 'Sourcing fee', fixedGbp: 500 })).toBe('\u00a3500.00');
    expect(formatFeeTableAmount({ label: 'Nothing disclosed' })).toBe(null);
  });

  it('the fee disclosure is written once, so one fee is not two numbers on two screens', () => {
    const dossier = readSurface('../components/coown/asset-detail/AssetDetailModals.tsx');
    // The exact expression that produced the hundred-times error, and the hand-built percent beside it.
    expect(dossier).not.toContain('(v * 100).toFixed');
    expect(dossier).not.toContain(stripTrailingZeros);
    expect(dossier).toContain('formatTableRatePercent(v)');
    expect(dossier).toContain('fmtRatio(asset.tradingFeeRate)');

    for (const surface of [
      '../components/coown/asset-detail/AssetOverviewDetails.tsx',
      '../components/coown/asset-detail/CoOwnDossierRibbon.tsx',
    ]) {
      const src = readSurface(surface);
      expect(src).toContain('formatContractRatePercent(asset.tradingFeeRate)');
      expect(src).not.toContain('tradingFeeRate * 100');
      expect(src).not.toContain(stripTrailingZeros);
    }

    const sheet = readSurface('../components/coown/CoOwnFeeSchedule.tsx');
    expect(sheet).toContain('formatFeeTableAmount(');
    // The three helpers that built these numbers by hand are gone from the file that draws them. (The
    // file still explains what they did, in prose, which is why this names the declarations.)
    expect(sheet).not.toMatch(/^function (formatRate|buildAmount|formatFee)\(/m);
    expect(sheet).toContain("from './assetFeeDisclosure'");

    // The module those four surfaces now share owns the precision, the wording for an unpublished fee,
    // and the statement of which unit each field is in.
    const disclosure = readSurface('../components/coown/assetFeeDisclosure.ts');
    expect(disclosure).toContain('FEE_RATE_PERCENT_DIGITS');
    expect(disclosure).toContain('UNPUBLISHED_FEE');
    expect(disclosure).toContain('percentNumberToRatio');
  });
});

describe('the wallet writes its own unit the way the reader reads numbers', () => {
  const readSurface = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
  const stripTrailingZeros = '.replace(/\\.00$/, \'\')';

  it('groups a balance in the language the reader is actually reading', async () => {
    // The figure at the top of the Wallet screen, and the number inside the "deposit pending" line. It was
    // written with `en-GB` named inside the function, while the USD line eleven lines below it in the same
    // file went through `formatUsd`: one file, two money lines, one of them owned. 1ZE is this platform's
    // unit and has no national convention to inherit, so its grouping is the reader's.
    try {
      await setI18nLocale('de');
      expect(formatWalletBalance(1234.5)).toBe('1.234,50');
      await setI18nLocale('en');
      expect(formatWalletBalance(1234.5)).toBe('1,234.50');
    } finally {
      await setI18nLocale('en');
    }
  });

  it('and the confirmation receipt stops hand-building the rate and the reference currency beside it', () => {
    const confirm = readSurface('../screens/TradeConfirmScreen.tsx');
    expect(confirm).toContain('formatCoOwnIze(maxReserved1ze, 3)');
    expect(confirm).toContain('formatRatePercent(feeRate as number, FEE_RATE_PERCENT_DIGITS)');
    expect(confirm).toContain('totalLabel={formatCoOwnQuoteGbp(netValue)}');
    expect(confirm).not.toContain(stripTrailingZeros);
    expect(confirm).not.toMatch(/toLocaleString\(['"]en-GB['"]/);
    expect(confirm).not.toMatch(/toLocaleString\(readerLocale\(\), \{ minimumFractionDigits/);

    const viewModel = readSurface('../components/wallet/walletViewModels.ts');
    expect(viewModel).toContain('groupedNumber(value, 2)');
    expect(viewModel).not.toMatch(/toLocaleString\(|minimumFractionDigits/);
  });
});

describe('a payment row never shows a balance as more than it is, or a price as less than it costs', () => {
  const readSurface = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

  it('rounds the two numbers in opposite directions, because they make opposite promises', () => {
    // The option row used to render the balance with `maximumFractionDigits: 0`, which rounds 1,234.56 up
    // to 1,235: the row invited the reader to pay 1,235, the server refused it, and the next message the
    // same flow writes - the shortfall copy - said "you have 1,234". Two messages of one flow, built from
    // one number, disagreeing because a display rounding mode decided the reader's balance.
    expect(formatIzeBalance(1234.56)).toBe('1,234');
    expect(formatIzeRequirement(1234.56)).toBe('1,235');

    const held = Number(formatIzeBalance(1234.56).replace(/,/g, ''));
    const cost = Number(formatIzeRequirement(1234.56).replace(/,/g, ''));
    expect(held).toBeLessThanOrEqual(1234.56);
    expect(cost).toBeGreaterThanOrEqual(1234.56);

    // A figure that is already whole is untouched by either rule; the rule is about the fraction, not about
    // rewriting the number.
    expect(formatIzeBalance(1234)).toBe('1,234');
    expect(formatIzeRequirement(1234)).toBe('1,234');

    // And a missing figure stays missing: a payment row must not turn an unread value into a zero the
    // reader could act on.
    expect(formatIzeBalance(Number.NaN)).toBe('—');
    expect(formatIzeRequirement(undefined as unknown as number)).toBe('—');
  });

  it('groups both of them the way the reader groups numbers', () => {
    expect(formatIzeBalance(1234.56, 'de-DE')).toBe('1.234');
    expect(formatIzeRequirement(1234.56, 'de-DE')).toBe('1.235');
  });

  it('the 1ZE payment option uses both, each in the direction its own number promises', () => {
    const row = readSurface('../components/checkout/CheckoutOnezeOption.tsx');
    expect(row).toContain('formatIzeBalance(onezeBalance)');
    expect(row).toContain('formatIzeRequirement(neededAmount)');
    expect(row).not.toMatch(/toLocaleString\(/);
    expect(row).not.toMatch(/Math\.ceil\(/);
    expect(row).not.toMatch(/maximumFractionDigits/);
  });
});

describe('an order book gap in basis points is grouped and named like any other rate', () => {
  /* A basis point is a rate told in hundredths of a percent, and the spread band is the one surface in
   * this app that speaks in it: best bid 10.00 against best ask 12.40 is a gap of 2.40 on a mid of 11.20,
   * which is 2,142.86 bps. Written as `spreadBps.toFixed(0) + 'bps'` it came out "2142bps" in every
   * language - ungrouped, dot-decimal regardless of the reader, the unit welded to the number - while the
   * same band's accessibility sentence said "2142 basis points". The drawn band and the spoken band were
   * describing the same gap in two different registers.
   *
   * Two separate questions follow, and the references answer them separately.
   *
   * How a rate is grouped and marked: Robinhood keeps money formatting in one place,
   * com.robinhood.shared.common.lib.formats.currency.CurrencyFormatCacheKt, whose models cover a currency
   * *and* a percent - `MarketCapHeatmapStateProvider` holds `Formats.getPercentDeltaWithHundredthDecimalFormat()`
   * in a `static final NumberFormatter withSignPercentFormatter` rather than building a formatter where a
   * number is drawn.
   *
   * Which unit a reader is shown: Robinhood models the fee on an international order in basis points and
   * puts a percentage in the sentence the customer reads. `McwFxRate.getFormattedBasisPointPercentage()` is
   * called from com/robinhood/android/chart/equityadvancedchart/MacEquityOrderState.java:635 to fill the
   * fx_rate_with_fee_disclaimer string on the order confirmation, while the basis points stay the model.
   * A book may speak in basis points; a receipt should not.
   *
   * And who owns the locale: `com.ebay.mobile.currency.CurrencyFormatter`, inspected live out of
   * .flagship/oct13-rea/com.ebay.mobile/base.apk (JADX 0.7.1, 109,897 classes, evidence
   * ev_f5c143a67f426b0e3304efa02a56286f1e018e25cae4b8833850889816763533), is 7 methods and 0 fields -
   * `formatDisplay` for three currency models, `formatUserInput` and `parseUserInput` for the round trip
   * through a text field - and every one of those signatures takes a `java.util.Locale` as an argument.
   * It has no rate method at all: eBay builds a percent where a percent is used, in the composable. So
   * neither a currency formatter nor a percent formatter owns the locale; the request does, which is what
   * `numberFormatFor` and these rate functions do. */
  const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

  it('groups a four digit basis point figure the way the reader groups numbers', () => {
    const gap = 2142.857142857143;
    expect(formatBasisPoints(gap, { locale: 'en-GB' })).toBe('2,143 bps');
    expect(formatBasisPoints(gap, { locale: 'de-DE' })).toBe('2.143 bps');
    const french = formatBasisPoints(gap, { locale: 'fr-FR' });
    // French grouping is a narrow no-break space (U+202F) - a comma would be a decimal mark,
    // and a basis-point figure has no decimals. The space before the unit is the module's own.
    expect(french).toBe('2\u202f143 bps');
    expect(french).not.toContain(',');
  });

  it('treats a spread as a gap, and zero as neither direction', () => {
    expect(formatBasisPoints(-2142.857142857143, { locale: 'en-GB' })).toBe('2,143 bps');
    expect(formatBasisPoints(0, { locale: 'en-GB' })).toBe('0 bps');
    expect(formatBasisPoints(0, { signed: true, locale: 'en-GB' })).toBe('0 bps');
    // A basis-point figure that is a change, standing on its own, is allowed its sign.
    expect(formatBasisPoints(-2142.857142857143, { signed: true, locale: 'en-GB' })).toMatch(/^[\u2212-]2,143 bps$/);
  });

  it('converts to the same ratio every rate in this module takes', () => {
    expect(basisPointsToRatio(25)).toBe(0.0025);
    // The identical gap, told the way a receipt would tell it: the same number a
    // book writes as 2,143 bps is what a customer is shown as a percentage.
    expect(formatRatePercent(basisPointsToRatio(2142.857142857143), 2, { locale: 'en-GB' })).toBe('21.43%');
  });

  it('says the unit as a word and refuses a value that is not a number', () => {
    expect(basisPointsSpoken(formatBasisPoints(2142.857142857143, { locale: 'en-GB' }))).toBe('2,143 basis points');
    expect(formatBasisPoints(Number.NaN, { locale: 'en-GB' })).toBe('—');
    expect(formatBasisPoints(Number.POSITIVE_INFINITY, { locale: 'en-GB' })).toBe('—');
  });

  it('the spread band draws and says one basis point figure', () => {
    const book = read('../components/coown/CoOwnOrderBook.tsx');
    expect(book).toMatch(/import \{[^}]*formatBasisPoints[^}]*\} from '\.\.\/\.\.\/utils\/currency'/);
    expect(book).toContain('formatBasisPoints(spreadBps)');
    expect(book).toContain('basisPointsSpoken(formatBasisPoints(spreadBps))');
    expect(book).not.toMatch(/spreadBps\.toFixed\(/);
  });
});

describe('a format request is answered by one formatter, not one per value', () => {
  // Measured in this environment: constructing a currency formatter costs 0.0349 ms
  // per value, and formatting with one that already exists costs 0.00062 ms - a
  // factor of 56, with construction accounting for essentially all of it. Every
  // money value this app draws used to pay the construction, and the Co-Own
  // surfaces re-draw on a price tick. Robinhood's app keeps a
  // ConcurrentHashMap keyed by a format model instead, which is what this is.
  const moneyRequest = {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  } as const;

  it('answers the same request with the same formatter', () => {
    const first = numberFormatFor('en-GB', moneyRequest);
    const second = numberFormatFor('en-GB', moneyRequest);
    expect(first).toBe(second);
    expect(second.format(1234.5)).toBe('£1,234.50');
  });

  it('does not answer two different requests with one formatter', () => {
    const gbp = numberFormatFor('en-GB', moneyRequest);
    const eur = numberFormatFor('en-GB', { ...moneyRequest, currency: 'EUR' });
    const fr = numberFormatFor('fr-FR', moneyRequest);
    const whole = numberFormatFor('en-GB', { ...moneyRequest, minimumFractionDigits: 0, maximumFractionDigits: 0 });

    expect(gbp).not.toBe(eur);
    expect(gbp).not.toBe(fr);
    expect(gbp).not.toBe(whole);
    expect(eur.format(1234.5)).toBe('€1,234.50');
    expect(fr.format(1234.5)).toContain('234,50');
    expect(whole.format(1234.49)).toBe('£1,234');
  });

  it('refuses to memoise a request it cannot fully describe', () => {
    // A cache key is only sound if it describes everything the caller asked for.
    // An option outside the modelled set must not be served from a formatter built
    // for a narrower request - the two here round differently, on purpose.
    const unmodelled = { minimumFractionDigits: 2, maximumFractionDigits: 2, roundingMode: 'ceil' } as Intl.NumberFormatOptions;
    const described = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

    expect(numberFormatFor('en-GB', unmodelled)).not.toBe(numberFormatFor('en-GB', described));
    expect(numberFormatFor('en-GB', described).format(1.231)).toBe('1.23');
    expect(numberFormatFor('en-GB', unmodelled).format(1.231)).toBe('1.24');
  });

  it('keeps formatting past its own cache ceiling instead of failing', () => {
    // The ceiling is a guard against a caller inventing fresh shapes forever, not a
    // limit on what may be formatted: past it a request still gets an answer, it
    // is just not remembered.
    for (let i = 0; i < 60; i += 1) {
      const out = numberFormatFor(`en-x-req${i}`, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(1234.5);
      expect(typeof out).toBe('string');
      expect(out).toContain('234.50');
    }
  });

  it('prints exactly the money it printed before requests were remembered', () => {
    expect(formatFiatAmount(1234.5, 'GBP')).toBe('£1,234.50');
    expect(formatUsd(1234.5)).toBe('$1,234.50');
    expect(formatCoOwnIze(1234.5, 2, 'de')).toBe('1.234,50 1ZE');
    expect(formatCoOwnIze(-1234.5, 2, 'en')).toBe('−1,234.50 1ZE');
    expect(formatIzeAmount(1234.5, 2, 'en')).toBe('1,234.50 1ze');
    expect(formatAuctionIze(1234.5, 'de')).toBe('1.234,50 1ZE');
    expect(groupedNumber(1234.5, 2, 'en-GB')).toBe('1,234.50');
    expect(formatRatePercent(0.124, 1, { locale: 'de' })).toBe('12,4\u00a0%');
  });
});


describe('Co-Own GBP read models keep their denomination', () => {
  it('formats GBP without relabelling it as settlement tokens', () => {
    expect(formatCoOwnGbp(1234.5)).toBe('£1,234.50');
    expect(formatCoOwnGbp(0)).toBe('£0.00');
  });
  it('keeps missing and non-finite valuations unavailable', () => {
    for (const value of [null, undefined, NaN, Infinity]) {
      expect(formatCoOwnGbp(value)).toBe('—');
    }
  });
});
