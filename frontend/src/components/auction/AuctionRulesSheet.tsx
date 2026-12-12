import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { BottomSheet } from '../BottomSheet';
import { Headline, BodyEmphasis } from '../ui/Text';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAuctionBidTerms } from './AuctionBidTermsContext';
import { resolveAuctionTermsSurfaceCopy, resolveAuctionWindowCopy } from '../../utils/auctionCopyResolution';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';

interface Props {
  visible: boolean;
  onDismiss: () => void;
}

/**
 * The topics this sheet explains.
 *
 * They are reference topics, not steps: "Outbid alerts" does not follow "Maximum bids" in a sequence a
 * person performs. The sheet used to number them 1–8 in filled brand circles, which claimed an order the
 * content does not have and gave eight unrelated paragraphs equal visual weight. The words live in the
 * auction's own `rules.topics` catalogue now, resolved here in the order they read best.
 */
function explainBidding(t: ReturnType<typeof useAppTranslation>['t']) {
  return [
    { id: 'placeBid', title: t('auction.rules.topics.placeBid.title'), body: t('auction.rules.topics.placeBid.body') },
    { id: 'maxBid', title: t('auction.rules.topics.maxBid.title'), body: t('auction.rules.topics.maxBid.body') },
    { id: 'outbid', title: t('auction.rules.topics.outbid.title'), body: t('auction.rules.topics.outbid.body') },
    { id: 'extended', title: t('auction.rules.topics.extended.title'), body: t('auction.rules.topics.extended.body') },
    { id: 'winning', title: t('auction.rules.topics.winning.title'), body: t('auction.rules.topics.winning.body') },
    { id: 'buyNow', title: t('auction.rules.topics.buyNow.title'), body: t('auction.rules.topics.buyNow.body') },
    { id: 'reserve', title: t('auction.rules.topics.reserve.title'), body: t('auction.rules.topics.reserve.body') },
    { id: 'currency', title: t('auction.rules.topics.currency.title'), body: t('auction.rules.topics.currency.body') },
  ];
}

/**
 * How bidding works bottom sheet — the platform's rules, followed by the server-declared terms for this
 * specific lot when the bid-terms read has landed (reserve state, anti-sniping policy, retraction window).
 * The rules explain the platform; the terms block states the facts of this lot. The sheet's title and the
 * row that opens it are the same entry, so the control names the place it goes to.
 */
export function AuctionRulesSheet({ visible, onDismiss }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const bidTerms = useAuctionBidTerms();
  const rules = explainBidding(t);
  // The same entry the detail's disclosure row carries: a control and the place it opens must not be
  // spelled two different ways.
  const rulesTitle = resolveAuctionTermsSurfaceCopy().rulesLabel;

  // Lot-specific terms — every line is server-derived; nothing here is
  // computed from the detail payload or assumed from defaults.
  const termsLines = React.useMemo(() => {
    if (!bidTerms) return null;
    const lines: string[] = [];

    if (bidTerms.reserve.status === 'met') {
      lines.push(t('auction.rules.reserveMet'));
    } else if (bidTerms.reserve.status === 'not_met') {
      lines.push(t('auction.rules.reserveNotMet'));
    }
    // The reserve figure is only ever shown to the seller — eBay never
    // reveals the number to bidders, only the met/not-met state.
    if (bidTerms.viewerRole === 'seller' && bidTerms.reserve.priceGbp != null) {
      lines.push(
        t('auction.rules.reservePrice', {
          price: formatFromFiat(bidTerms.reserve.priceGbp, 'GBP'),
        }),
      );
    }

    const anti = bidTerms.antiSniping;
    const windowLabel = resolveAuctionWindowCopy(anti.windowSeconds);
    const extensionLabel = resolveAuctionWindowCopy(anti.extensionSeconds);
    if (!anti.enabled) {
      lines.push(t('auction.rules.antiSnipingOff'));
    } else if (windowLabel && extensionLabel) {
      lines.push(
        anti.maxExtensions != null
          ? t('auction.rules.antiSnipingCapped', {
              window: windowLabel,
              extension: extensionLabel,
              max: anti.maxExtensions,
              used: anti.extensionsUsed,
            })
          : t('auction.rules.antiSniping', {
              window: windowLabel,
              extension: extensionLabel,
            }),
      );
    } else {
      // `enabled` is a required field and the two windows are nullable, so a lot can declare the policy
      // without declaring the window it applies to. The old else-branch called that "off", which
      // contradicts the contract. Naming the policy without inventing numbers is the truthful line.
      lines.push(t('auction.rules.antiSnipingWindowUnstated'));
    }

    lines.push(
      t('auction.rules.retractionPolicy', {
        minutes: bidTerms.retraction.recentBidMinutes,
        hours: bidTerms.retraction.closeWindowHours,
      }),
    );

    return lines;
  }, [bidTerms, t, formatFromFiat]);

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      snapPoint={0.65}
    >
      <View style={styles.sheetHeader}>
        <Headline style={styles.sheetTitle}>{rulesTitle}</Headline>
      </View>
      <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
        <View style={styles.rulesContainer}>
          {rules.map((rule) => (
            <View key={rule.id} style={styles.ruleItem}>
              <BodyEmphasis style={styles.ruleTitle}>{rule.title}</BodyEmphasis>
              <Text style={[styles.ruleDescription, { color: colors.textSecondary }]}>
                {rule.body}
              </Text>
            </View>
          ))}

          {/* This lot's declared terms — hairline-separated plain rows,
              not a card: the sheet already owns the surface. */}
          {termsLines && termsLines.length > 0 ? (
            <View style={[styles.termsBlock, { borderTopColor: colors.border }]}>
              <Text style={[styles.termsHeading, { color: colors.textMuted }]}>
                {t('auction.rules.termsHeading')}
              </Text>
              {termsLines.map((line, index) => (
                <Text
                  key={index}
                  style={[styles.termsLine, { color: colors.textSecondary }]}
                >
                  {line}
                </Text>
              ))}
            </View>
          ) : null}

          <View style={{ height: Space.xl }} />
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingBottom: Space.md,
  },
  sheetTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: FontFamily.bold,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
  },
  sheetScroll: {
    flex: 1,
  },
  rulesContainer: {
    gap: Space.lg,
  },
  ruleItem: {
    gap: Space.xs,
  },
  ruleTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
  },
  ruleDescription: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
  },
  termsBlock: {
    marginTop: Space.lg,
    paddingTop: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Space.xs,
  },
  termsHeading: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.xxs,
  },
  termsLine: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: FontFamily.regular,
  },
});
