import React from 'react';
import { View, Text, Pressable, StyleSheet, TextInput } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { BottomSheet } from '../BottomSheet';
import { Headline } from '../ui/Text';
import { AppButton } from '../ui/AppButton';
import { Control, FontFamily, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { AuctionBidActivity } from '../../services/marketApi';
import type { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** The route's own note bound (cancel body schema: string, 1–500). A note
 *  longer than the wire accepts is truncated at the field, not rejected at
 *  commit — the note is courtesy copy, never the withdrawal's payload. */
const NOTE_MAX_LENGTH = 500;

interface Props {
  /** Non-null opens the sheet against that bid. */
  bid: AuctionBidActivity | null;
  pending?: boolean;
  /** Server-declared failure mapped to honest copy — stays in place
   *  until the next attempt or dismissal. The wire's codes read back
   *  here, not as a toast: the sheet is where the seller is deciding. */
  error?: string | null;
  formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat'];
  onDismiss: () => void;
  /** Commits POST /auctions/:auctionId/bids/:bidId/cancel. The note is
   *  optional courtesy copy for the bidder's notification; the stored
   *  retracted_reason ('seller_cancelled') is pinned server-side and is
   *  never supplied from here. */
  onConfirm: (note?: string) => void;
}

/**
 * RemoveBidSheet — the seller's bid-removal confirm.
 *
 * Distinct from the bidder's AuctionRetractBidSheet on purpose: the bidder
 * names one of three legitimate reasons (the route requires an enum), while
 * the seller supplies no reason at all — the stored value is the route's own
 * 'seller_cancelled'. What the seller does need to hear before committing is
 * what this sheet states: the removal takes out the bidder's ENTIRE
 * participation on the auction, the price re-resolves over what remains, the
 * bidder is notified, and the act cannot be undone. The optional note rides
 * into that notification and the compliance audit; it is not a retraction
 * reason and is typed as such nowhere.
 *
 * eBay grounding (REA, eBay 6.280.0.4): the reference app exposes no
 * seller-side cancel — its bid history carries the bidder's retraction as a
 * record row (RetractCard). This sheet is therefore the platform's own
 * grammar for an extension eBay's client does not model: one paragraph of
 * consequence, one optional courtesy field, no reason theatre.
 */
export function AuctionRemoveBidSheet({
  bid,
  pending = false,
  error = null,
  formatFromFiat,
  onDismiss,
  onConfirm,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const [note, setNote] = React.useState('');

  // A fresh target starts with an empty note — the field must not carry one
  // bidder's context across to another's removal.
  React.useEffect(() => {
    if (bid != null) setNote('');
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
      snapPoint={0.5}
    >
      {bid ? (
        <View style={styles.container}>
          <Headline style={styles.title}>{t('auction.removeBid.title')}</Headline>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            {t('auction.removeBid.bodyPrefix')}{' '}
            <Text style={{ color: colors.textPrimary, fontFamily: FontFamily.semibold }}>
              {t('auction.removeBid.bodyEmphasis')}
            </Text>{' '}
            {t('auction.removeBid.bodySuffix', {
              amount: formatFromFiat(bid.amountGbp, 'GBP'),
            })}
          </Text>

          <Text style={[styles.noteLabel, { color: colors.textSecondary }]}>
            {t('auction.removeBid.noteLabel')}
          </Text>
          <TextInput
            testID="remove-bid-note"
            value={note}
            onChangeText={(text) => setNote(text.slice(0, NOTE_MAX_LENGTH))}
            editable={!pending}
            placeholder={t('auction.removeBid.notePlaceholder')}
            placeholderTextColor={colors.textMuted}
            maxLength={NOTE_MAX_LENGTH}
            multiline={false}
            accessibilityLabel={t('auction.removeBid.noteLabel')}
            style={[
              styles.noteInput,
              // The department's own input grammar (AuctionListingPickerSheet):
              // a theme-aware recessed fill, the shared field outline, text on
              // the primary tone.
              {
                color: colors.textPrimary,
                borderColor: colors.border,
                backgroundColor: colors.surfaceAlt,
              },
            ]}
          />

          {error ? (
            <View style={styles.errorRow} accessibilityRole="alert" accessibilityLiveRegion="polite">
              {/* The row is an alert and the message carries it; the glyph is reinforcement. */}
              <AppIcon name="alert-circle-outline" size={IconSize.xs} color="dangerText" decorative />
              <Text style={[styles.errorText, { color: colors.dangerText }]}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <AppButton
              title={t('auction.removeBid.confirmCta')}
              onPress={() => onConfirm(note.trim() || undefined)}
              variant="danger"
              size="lg"
              disabled={pending}
              loading={pending}
              accessibilityLabel={t('auction.removeBid.confirmCta')}
              accessibilityHint={t('auction.removeBid.confirmHint')}
            />
            <AppButton
              title={t('auction.removeBid.keepCta')}
              onPress={handleDismiss}
              variant="ghost"
              size="md"
              disabled={pending}
              accessibilityLabel={t('auction.removeBid.keepCta')}
              accessibilityHint={t('auction.removeBid.keepHint')}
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
  noteLabel: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: FontFamily.medium,
    marginBottom: Space.xs,
  },
  noteInput: {
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    minHeight: Control.row,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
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
  actions: {
    marginTop: 'auto',
    paddingTop: Space.lg,
    gap: Space.sm,
  },
});