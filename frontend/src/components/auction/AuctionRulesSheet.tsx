import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { BottomSheet } from '../BottomSheet';
import { Headline, BodyEmphasis } from '../ui/Text';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useAuctionBidTerms } from './AuctionBidTermsContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';

interface Props {
  visible: boolean;
  onDismiss: () => void;
}

const RULES: Array<{ title: string; description: string }> = [
  {
    title: 'Place your bid',
    description:
      "Enter an amount equal to or above the minimum next bid shown. The system accepts your bid instantly if it's higher than the current top bid.",
  },
  {
    title: 'Maximum bids',
    description:
      'Set a maximum bid and the system bids on your behalf, rising only as high as needed to keep you ahead — you never pay more than necessary. Your maximum stays private; other bidders only see the current bid.',
  },
  {
    title: 'Outbid alerts',
    description:
      "If another bidder places a higher bid, you'll be notified immediately. Come back and place a new bid to reclaim the top spot.",
  },
  {
    title: 'Extended bidding',
    description:
      'If a bid lands in the final minutes, the closing time extends so other bidders have a fair chance to respond. A last-second bid cannot win by running out the clock.',
  },
  {
    title: 'Winning the auction',
    description:
      'When the auction ends, the highest eligible bidder wins. Payment and fulfilment actions appear only when the auction provides them.',
  },
  {
    title: 'Buy Now option',
    description:
      'Some auctions include a Buy Now price. Confirming it records the fixed-price winning bid and ends the auction immediately.',
  },
  {
    title: 'Reserve prices',
    description:
      'Some auctions have a hidden reserve price set by the seller. If the highest bid hasn\'t met the reserve when the auction ends, the seller isn\'t obligated to sell. The "Reserve met" badge means the current top bid has reached or exceeded this threshold.',
  },
  {
    title: 'Currency & payments',
    description:
      'Bids are placed in GBP and automatically converted to your local currency for display. Final settlement uses the 1ZE platform value.',
  },
];

function formatWindowSeconds(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds % 3600 === 0) return `${seconds / 3600}h`;
  if (seconds % 60 === 0) return `${seconds / 60}m`;
  return `${seconds}s`;
}

/**
 * How bidding works bottom sheet — static educational content, followed by
 * the server-declared terms for this specific lot when the bid-terms read
 * has landed (reserve state, anti-sniping policy, retraction window). The
 * static rules explain the platform; the terms block states the facts.
 */
export function AuctionRulesSheet({ visible, onDismiss }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const bidTerms = useAuctionBidTerms();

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
    const windowLabel = formatWindowSeconds(anti.windowSeconds);
    const extensionLabel = formatWindowSeconds(anti.extensionSeconds);
    if (anti.enabled && windowLabel && extensionLabel) {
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
      lines.push(t('auction.rules.antiSnipingOff'));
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
        <Headline style={styles.sheetTitle}>How bidding works</Headline>
      </View>
      <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
        <View style={styles.rulesContainer}>
          {RULES.map((rule, index) => (
            <View key={index} style={styles.ruleItem}>
              <View style={[styles.ruleNumber, { backgroundColor: colors.brand }]}>
                <Text style={[styles.ruleNumberText, { color: colors.textInverse }]}>{index + 1}</Text>
              </View>
              <View style={styles.ruleContent}>
                <BodyEmphasis style={styles.ruleTitle}>{rule.title}</BodyEmphasis>
                <Text style={[styles.ruleDescription, { color: colors.textSecondary }]}>
                  {rule.description}
                </Text>
              </View>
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
    flexDirection: 'row',
    gap: Space.md,
    alignItems: 'flex-start',
  },
  ruleNumber: {
    width: Space.xl,
    height: Space.xl,
    borderRadius: RadiusRoleValue.pillAvatar,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginTop: Space.xxs,
  },
  ruleNumberText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
  },
  ruleContent: {
    flex: 1,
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
