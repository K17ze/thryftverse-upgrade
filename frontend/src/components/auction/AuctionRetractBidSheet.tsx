import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { BottomSheet } from '../BottomSheet';
import { Headline } from '../ui/Text';
import { AppButton } from '../ui/AppButton';
import { Control, FontFamily, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { AuctionBidActivity, BidRetractionReason } from '../../services/marketApi';
import type { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAuctionBidTerms } from './AuctionBidTermsContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** Fallback order when the bid-terms read hasn't landed — mirrors the
 *  platform's three legitimate retraction reasons. When the server answers,
 *  its `allowedReasons` is the rendered set, so a policy change can't leave
 *  the sheet offering a reason the route will refuse. */
const FALLBACK_REASONS: BidRetractionReason[] = [
  'wrong_amount',
  'description_changed',
  'seller_unreachable',
];

const REASON_LABEL_KEY: Record<BidRetractionReason, string> = {
  wrong_amount: 'auction.retract.reason.wrongAmount',
  description_changed: 'auction.retract.reason.descriptionChanged',
  seller_unreachable: 'auction.retract.reason.sellerUnreachable',
};

interface Props {
  /** Non-null opens the sheet against that bid. */
  bid: AuctionBidActivity | null;
  pending?: boolean;
  /** Server-declared failure mapped to honest copy — stays in place
   *  until the next attempt or dismissal. */
  error?: string | null;
  formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat'];
  onDismiss: () => void;
  onConfirm: (reason: BidRetractionReason) => void;
}

/**
 * RetractBidSheet — the eBay retraction confirm. The bidder names one of
 * the three legitimate reasons before committing; the copy states the
 * real consequence (every one of their bids on the auction comes out)
 * and the binding-bid reminder, and a server-declared failure (window
 * closed, auction no longer live) reads back verbatim in place.
 */
export function AuctionRetractBidSheet({
  bid,
  pending = false,
  error = null,
  formatFromFiat,
  onDismiss,
  onConfirm,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const bidTerms = useAuctionBidTerms();
  const [reason, setReason] = React.useState<BidRetractionReason | null>(null);

  // The server's allowed set wins; unknown future codes fall back to the
  // humanised wire value so a new reason never renders as a blank radio.
  const allowedReasons =
    bidTerms?.retraction.allowedReasons?.length
      ? bidTerms.retraction.allowedReasons
      : FALLBACK_REASONS;
  const reasonLabel = (value: BidRetractionReason): string => {
    const key = REASON_LABEL_KEY[value];
    if (!key) return value.replace(/_/g, ' ');
    const translated = t(key);
    return translated === key ? value.replace(/_/g, ' ') : translated;
  };
  const policyLine = bidTerms
    ? t('auction.retract.policy', {
        minutes: bidTerms.retraction.recentBidMinutes,
        hours: bidTerms.retraction.closeWindowHours,
      })
    : null;

  // A fresh target starts unchosen — the radio group can't carry a
  // stale reason across bids.
  React.useEffect(() => {
    if (bid != null) setReason(null);
  }, [bid]);

  const handleDismiss = () => {
    if (pending) return;
    onDismiss();
  };

  return (
    <BottomSheet
      visible={bid != null}
      onDismiss={handleDismiss}
      variant="transaction"
      snapPoint={0.55}
    >
      {bid ? (
        <View style={styles.container}>
          <Headline style={styles.title}>{t('auction.retract.title')}</Headline>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            {t('auction.retract.bodyPrefix')}{' '}
            <Text style={{ color: colors.textPrimary, fontFamily: FontFamily.semibold }}>
              {t('auction.retract.bodyEmphasis')}
            </Text>{' '}
            {t('auction.retract.bodySuffix', {
              amount: formatFromFiat(bid.amountGbp, 'GBP'),
            })}
          </Text>

          <Text style={[styles.reasonLegend, { color: colors.textSecondary }]}>
            {t('auction.retract.reasonLegend')}
          </Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('auction.retract.reasonLegend')}>
            {allowedReasons.map((value) => {
              const label = reasonLabel(value);
              const selected = reason === value;
              return (
                <Pressable
                  key={value}
                  onPress={() => setReason(value)}
                  disabled={pending}
                  style={styles.reasonRow}
                  accessibilityRole="radio"
                  accessibilityState={{ selected, disabled: pending }}
                  accessibilityLabel={label}
                >
                  <View
                    style={[
                      styles.radioOuter,
                      { borderColor: selected ? colors.brand : colors.border },
                    ]}
                  >
                    {selected ? (
                      <View style={[styles.radioInner, { backgroundColor: colors.brand }]} />
                    ) : null}
                  </View>
                  <Text style={[styles.reasonLabel, { color: colors.textPrimary }]}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Policy footnote — rendered from the server's own constants so
              the stated window can never drift from the enforced one. */}
          {policyLine ? (
            <Text style={[styles.policyLine, { color: colors.textMuted }]}>
              {policyLine}
            </Text>
          ) : null}

          {error ? (
            <View style={styles.errorRow} accessibilityRole="alert" accessibilityLiveRegion="polite">
              {/* The row is an alert and the message carries it; the glyph is reinforcement. */}
              <AppIcon name="alert-circle-outline" size={IconSize.xs} color="dangerText" decorative />
              <Text style={[styles.errorText, { color: colors.dangerText }]}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <AppButton
              title={t('auction.retract.confirmCta')}
              onPress={() => reason != null && onConfirm(reason)}
              variant="danger"
              size="lg"
              disabled={reason == null || pending}
              loading={pending}
              accessibilityLabel={t('auction.retract.confirmCta')}
              accessibilityHint={t('auction.retract.confirmHint')}
            />
            <AppButton
              title={t('auction.retract.keepCta')}
              onPress={handleDismiss}
              variant="ghost"
              size="md"
              disabled={pending}
              accessibilityLabel={t('auction.retract.keepCta')}
              accessibilityHint={t('auction.retract.keepHint')}
            />
          </View>
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: FontFamily.bold,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    marginBottom: Space.sm,
  },
  body: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    marginBottom: Space.lg,
  },
  reasonLegend: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: FontFamily.medium,
    marginBottom: Space.xs,
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.smPlus,
    minHeight: Control.row,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: Radius.full,
    // A control outline is Stroke.standard (1pt), not 1.5pt: 1.5 belongs to no stroke
    // grammar here, and a radio ring drawn at 1.5 against a 1pt field outline two
    // rows away is the kind of small inconsistency that makes an interface read as
    // assembled rather than designed.
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: Radius.full,
  },
  reasonLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    flex: 1,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm,
    marginTop: Space.sm,
  },
  errorText: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: FontFamily.regular,
    flex: 1,
  },
  policyLine: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    marginTop: Space.sm,
  },
  actions: {
    marginTop: 'auto',
    paddingTop: Space.lg,
    gap: Space.sm,
  },
});
