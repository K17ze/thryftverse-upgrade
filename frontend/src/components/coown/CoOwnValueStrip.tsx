/**
 * CoOwnValueStrip — the three-column Market/Fundamental/Cash value strip
 * that replaces the single-price display on AssetDetail.
 *
 * Each value uses CoOwnNumericText (tabular, aligned, true minus).
 * Missing values show "—" with a contextual label ("No current order",
 * "Not yet available"). No zeros. No fabricated data. Timestamps beside
 * data (source §11.11).
 *
 * See docs/coown/flagship-exchange-upgrade/04 §A2 + 03 §2.3.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, ExchangeLayout } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CoOwnNumericText } from '../ui/CoOwnNumericText';
import { formatRatePercent, groupedNumber, ratePercentSpoken } from '../../utils/currency';
import { formatQuoteAge } from '../../utils/quoteAge';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface CoOwnValueStripProps {
  // Market column
  last?: { price: number; ageSeconds: number | null };
  bid?: { price: number; size: number };
  ask?: { price: number; size: number };
  spread?: number;
  // Fundamental column
  nav?: { pricePerUnit: number; valuedAt: string; method: string; valuer?: string };
  premiumPct?: number | null;
  // Cash column
  nextDistribution?: string | null;
  nextReporting?: string | null;
  // Local fiat indication (optional, for the local-currency line)
  localFiat?: { symbol: string; rate: number; source: string; timestamp: string };
}

/** A single value cell in the strip. */
function ValueCell({
  label,
  children,
  colors,
}: {
  label: string;
  children: React.ReactNode;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  return (
    <View style={styles.cell}>
      <Text
        style={[styles.cellLabel, { color: colors.textMuted }]}
        numberOfLines={1}
      >
        {label}
      </Text>
      {children}
    </View>
  );
}

/** The "missing" placeholder — never zero, never fabricated. */
function MissingValue({
  caption,
  colors,
}: {
  caption: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  return (
    <View>
      <Text style={[styles.missingValue, { color: colors.textMuted }]}>—</Text>
      <Text
        style={[styles.missingCaption, { color: colors.textMuted }]}
        numberOfLines={1}
      >
        {caption}
      </Text>
    </View>
  );
}

export function CoOwnValueStrip({
  last,
  bid,
  ask,
  spread,
  nav,
  premiumPct,
  nextDistribution,
  nextReporting,
  localFiat,
}: CoOwnValueStripProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');

  // The premium rate is quoted at two decimals in the cell and in the summary
  // sentence, from one constant, so the two cannot drift apart.
  const premiumRatePrecision = 2;

  // Build a composite accessibility label for the entire strip. Every part is
  // a copy-registry sentence, so the summary reads in the reader's language
  // rather than English glued onto translated cells.
  // The strip's price cells carry GBP read-model values (last execution,
  // appraisal per unit — every asset price column in the co-own contract is
  // *_gbp). The last-trade sentence is the order book's own GBP frame — the
  // valueStrip a11y keys it replaces asserted "1ZE" on a sterling number.
  const a11yParts: string[] = [];
  if (last) {
    a11yParts.push(last.ageSeconds != null
      ? t('market.lastTradeAgeA11y', { price: groupedNumber(last.price), age: formatQuoteAge(last.ageSeconds, t) })
      : t('market.lastTradeA11y', { price: groupedNumber(last.price) }));
  } else {
    a11yParts.push(t('money.valueStrip.a11yLastEmpty'));
  }
  if (bid) a11yParts.push(t('money.valueStrip.a11yBidValue', { price: bid.price, size: bid.size }));
  else a11yParts.push(t('money.valueStrip.a11yBidEmpty'));
  if (ask) a11yParts.push(t('money.valueStrip.a11yAskValue', { price: ask.price, size: ask.size }));
  else a11yParts.push(t('money.valueStrip.a11yAskEmpty'));
  if (spread != null) a11yParts.push(t('money.valueStrip.a11ySpread', { value: spread }));
  if (nav) a11yParts.push(t('money.valueStrip.a11yNavValue', { price: nav.pricePerUnit, date: nav.valuedAt }));
  else a11yParts.push(t('money.valueStrip.a11yNavEmpty'));
  // The cell states direction with a glyph and a colour; a summary sentence has
  // neither, so there the sign belongs to the number, and the percent is spoken as
  // a word. Before this the sentence carried the raw value with a '%' bolted on,
  // which is how 12.3456789 became "Premium 12.3456789%".
  if (premiumPct != null) {
    const spokenPremium = ratePercentSpoken(
      formatRatePercent(premiumPct / 100, premiumRatePrecision, { signed: true }),
    );
    a11yParts.push(t('money.valueStrip.a11yPremium', { percent: spokenPremium }));
  }
  if (nextDistribution) a11yParts.push(t('money.valueStrip.a11yNextDistribution', { date: nextDistribution }));
  if (nextReporting) a11yParts.push(t('money.valueStrip.a11yNextReporting', { date: nextReporting }));

  return (
    <View
      style={[styles.container, { backgroundColor: colors.surface, borderColor: colors.border }]}
      accessibilityRole="summary"
      accessibilityLabel={t('money.valueStrip.a11ySummary', { parts: a11yParts.join('. ') })}
    >
      {/* ── Market column ── */}
      <View style={styles.column}>
        <Text style={[styles.columnHeader, { color: colors.textMuted }]}>{t('money.valueStrip.marketColumn')}</Text>

        {/* Last */}
        <ValueCell label={t('money.valueStrip.last')} colors={colors}>
          {last ? (
            <View>
              <CoOwnNumericText
                value={last.price}
                unit="£"
                size="priceList"
                align="left"
              />
              {last.ageSeconds != null && (
                <Text style={[styles.ageLabel, { color: colors.textMuted }]}>
                  {formatQuoteAge(last.ageSeconds, t)}
                </Text>
              )}
            </View>
          ) : (
            <MissingValue caption={t('money.valueStrip.missingNoTrades')} colors={colors} />
          )}
        </ValueCell>

        {/* Bid / Ask */}
        <View style={styles.bidAskRow}>
          <ValueCell label={t('market.bid')} colors={colors}>
            {bid ? (
              <View>
                <CoOwnNumericText
                  value={bid.price}
                  unit="£"
                  size="price"
                  align="left"
                />
                <Text style={[styles.sizeLabel, { color: colors.textMuted }]}>
                  × {bid.size}
                </Text>
              </View>
            ) : (
              <MissingValue caption={t('money.valueStrip.missingNoOrder')} colors={colors} />
            )}
          </ValueCell>

          <ValueCell label={t('market.ask')} colors={colors}>
            {ask ? (
              <View>
                <CoOwnNumericText
                  value={ask.price}
                  unit="£"
                  size="price"
                  align="left"
                />
                <Text style={[styles.sizeLabel, { color: colors.textMuted }]}>
                  × {ask.size}
                </Text>
              </View>
            ) : (
              <MissingValue caption={t('money.valueStrip.missingNoOrder')} colors={colors} />
            )}
          </ValueCell>
        </View>

        {/* Spread */}
        <ValueCell label={t('market.spread')} colors={colors}>
          {spread != null ? (
            <CoOwnNumericText
              value={spread}
              unit="£"
              size="price"
              precision={2}
              align="left"
            />
          ) : (
            <MissingValue caption="—" colors={colors} />
          )}
        </ValueCell>
      </View>

      {/* Divider */}
      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      {/* ── Fundamental column ── */}
      <View style={styles.column}>
        <Text style={[styles.columnHeader, { color: colors.textMuted }]}>{t('money.valueStrip.fundamentalColumn')}</Text>

        {/* NAV */}
        <ValueCell label={t('money.valueStrip.navPerUnit')} colors={colors}>
          {nav ? (
            <View>
              <CoOwnNumericText
                value={nav.pricePerUnit}
                unit="£"
                size="price"
                align="left"
              />
              <Text style={[styles.ageLabel, { color: colors.textMuted }]} numberOfLines={1}>
                {nav.valuedAt}
              </Text>
              {nav.valuer && (
                <Text style={[styles.sizeLabel, { color: colors.textMuted }]} numberOfLines={1}>
                  {nav.valuer}
                </Text>
              )}
            </View>
          ) : (
            <MissingValue caption={t('money.valueStrip.missingNotYetAvailable')} colors={colors} />
          )}
        </ValueCell>

        {/* Premium / discount */}
        <ValueCell label={t('money.valueStrip.premiumDiscount')} colors={colors}>
          {premiumPct != null ? (
            <CoOwnNumericText
              value={premiumPct}
              unit="pct"
              size="price"
              precision={premiumRatePrecision}
              signed
              direction={premiumPct > 0 ? 'up' : premiumPct < 0 ? 'down' : 'flat'}
              align="left"
            />
          ) : (
            <MissingValue caption={t('money.valueStrip.missingNeedsLastNav')} colors={colors} />
          )}
        </ValueCell>
      </View>

      {/* Divider */}
      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      {/* ── Cash column ── */}
      <View style={styles.column}>
        <Text style={[styles.columnHeader, { color: colors.textMuted }]}>{t('money.valueStrip.cashColumn')}</Text>

        {/* Next distribution */}
        <ValueCell label={t('money.valueStrip.nextDistribution')} colors={colors}>
          {nextDistribution ? (
            <Text style={[styles.textValue, { color: colors.textPrimary }]} numberOfLines={1}>
              {nextDistribution}
            </Text>
          ) : (
            <MissingValue caption={t('money.valueStrip.missingNotScheduled')} colors={colors} />
          )}
        </ValueCell>

        {/* Next reporting */}
        <ValueCell label={t('money.valueStrip.nextReporting')} colors={colors}>
          {nextReporting ? (
            <Text style={[styles.textValue, { color: colors.textPrimary }]} numberOfLines={1}>
              {nextReporting}
            </Text>
          ) : (
            <MissingValue caption={t('money.valueStrip.missingNotScheduled')} colors={colors} />
          )}
        </ValueCell>
      </View>

      {/* Local fiat indication — optional, full width below */}
      {localFiat && (
        <View style={[styles.localFiatRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.localFiatLabel, { color: colors.textMuted }]}>
            {t('money.valueStrip.indicativeLocal')}
          </Text>
          <CoOwnNumericText
            value={last ? last.price * localFiat.rate : 0}
            unit={localFiat.symbol}
            size="price"
            precision={2}
            align="right"
            showUnit
          />
          <Text style={[styles.localFiatSource, { color: colors.textMuted }]} numberOfLines={1}>
            {localFiat.source} · {localFiat.timestamp}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  column: {
    flex: 1,
    padding: Space.sm,
    gap: Space.xs,
  },
  columnHeader: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginBottom: Space.xs,
  },
  cell: {
    minHeight: ExchangeLayout.valueStripRowHeight - 16,
    gap: Space.xxs,
  },
  cellLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  bidAskRow: {
    flexDirection: 'row',
    gap: Space.sm,
  },
  ageLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  sizeLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  missingValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
  },
  missingCaption: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs,
  },
  textValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
  },
  localFiatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  localFiatLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  localFiatSource: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textAlign: 'right',
  },
});

export default CoOwnValueStrip;
