import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { BottomSheet } from '../BottomSheet';
import { Headline } from '../ui/Text';
import { AppButton } from '../ui/AppButton';
import { Space, FontFamily, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { AuctionBidActivity, BidRetractionReason } from '../../services/marketApi';

const REASONS: { value: BidRetractionReason; label: string }[] = [
  { value: 'wrong_amount', label: 'I entered the wrong amount' },
  { value: 'description_changed', label: 'The description changed significantly' },
  { value: 'seller_unreachable', label: 'I can’t reach the seller' },
];

interface Props {
  /** Non-null opens the sheet against that bid. */
  bid: AuctionBidActivity | null;
  pending?: boolean;
  /** Server-declared failure mapped to honest copy — stays in place
   *  until the next attempt or dismissal. */
  error?: string | null;
  formatFromFiat: (amount: number, currency?: any, opts?: any) => string;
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
  const [reason, setReason] = React.useState<BidRetractionReason | null>(null);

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
          <Headline style={styles.title}>Retract your bid</Headline>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Retracting withdraws{' '}
            <Text style={{ color: colors.textPrimary, fontFamily: FontFamily.semibold }}>
              all your bids
            </Text>{' '}
            on this auction — including this {formatFromFiat(bid.amountGbp, 'GBP')} bid.
            Bids are binding; retract only for a genuine reason.
          </Text>

          <Text style={[styles.reasonLegend, { color: colors.textSecondary }]}>Reason</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Retraction reason">
            {REASONS.map((option) => {
              const selected = reason === option.value;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => setReason(option.value)}
                  disabled={pending}
                  style={styles.reasonRow}
                  accessibilityRole="radio"
                  accessibilityState={{ selected, disabled: pending }}
                  accessibilityLabel={option.label}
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
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {error ? (
            <View style={styles.errorRow} accessibilityRole="alert" accessibilityLiveRegion="polite">
              <Ionicons name="alert-circle-outline" size={14} color={colors.dangerText} />
              <Text style={[styles.errorText, { color: colors.dangerText }]}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <AppButton
              title="Retract bids"
              onPress={() => reason != null && onConfirm(reason)}
              variant="danger"
              size="lg"
              disabled={reason == null || pending}
              loading={pending}
              accessibilityLabel="Retract bids"
              accessibilityHint="Withdraws all of your bids on this auction"
            />
            <AppButton
              title="Keep bid"
              onPress={handleDismiss}
              variant="ghost"
              size="md"
              disabled={pending}
              accessibilityLabel="Keep bid"
              accessibilityHint="Cancels this action and keeps your bid"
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
    paddingVertical: Space.sm + 2,
    minHeight: 44,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: Radius.full,
    borderWidth: 1.5,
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
    gap: Space.xs + 2,
    marginTop: Space.sm,
  },
  errorText: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: FontFamily.regular,
    flex: 1,
  },
  actions: {
    marginTop: 'auto',
    paddingTop: Space.lg,
    gap: Space.sm,
  },
});
