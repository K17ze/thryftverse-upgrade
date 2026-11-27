import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { ListingCompletenessBar } from '../listing/ListingCompletenessBar';
import { formatReviewSummary } from '../../utils/sellScreenLogic';
import { formatShortDateTime } from '../../utils/dateFormat';
import { getI18nLocale } from '../../i18n/i18n';
import type { ListingMode } from '../../constants/listingModes';
import { SellHairline, SellPickerRow } from './SellFieldChrome';
import type { SellSheetPickerRequest } from './sellSectionTargets';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';

/** eBay caps scheduled listings at ≤21 days ahead (GAP #5) — every
 *  generated option honours the cap, so the sheet can never offer an
 *  out-of-range instant. */
export const SELL_SCHEDULE_MAX_DAYS_AHEAD = 21;

export interface ScheduleOption {
  label: string;
  /** '' = publish immediately. */
  iso: string;
}

/**
 * The schedule sheet's option list — Immediately / Tonight 8 pm /
 * Tomorrow 10 am / each further day at 10 am up to the 21-day cap.
 * Pure (exported for tests); labels for the named presets come from the
 * caller's i18n strings, generated days format through the shared
 * date contract.
 */
export function buildScheduleOptions(
  labels: { immediately: string; tonight: string; tomorrow: string },
  locale: string = getI18nLocale(),
): ScheduleOption[] {
  const options: ScheduleOption[] = [{ label: labels.immediately, iso: '' }];
  const now = Date.now();
  const tonight = new Date();
  tonight.setHours(20, 0, 0, 0);
  // "Tonight" only exists while 8 pm is still ahead — after that the
  // label would promise an instant already gone.
  if (tonight.getTime() > now) {
    options.push({ label: labels.tonight, iso: tonight.toISOString() });
  }
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(10, 0, 0, 0);
  options.push({ label: labels.tomorrow, iso: tomorrow.toISOString() });
  const capMs = now + SELL_SCHEDULE_MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000;
  for (let d = 2; d <= SELL_SCHEDULE_MAX_DAYS_AHEAD; d++) {
    const day = new Date();
    day.setDate(day.getDate() + d);
    day.setHours(10, 0, 0, 0);
    // The cap is measured against the instant, not the day index — a
    // 10 am slot 21 days out is already past the cap late in the day.
    if (day.getTime() <= capMs) {
      options.push({ label: formatShortDateTime(day, locale), iso: day.toISOString() });
    }
  }
  return options;
}

interface SellPublishMetaSectionProps {
  /** Publish-stage message — rendered regardless of publicationStage so
   *  recoverable failures surface inline, above the footer. */
  errorMsg: string | null;
  canActivate: boolean;
  completenessLabel: string;
  recommendedLabel: string | null;
  completenessScore: number;
  /* review summary (auction/co_own only, publishReady only) */
  listingMode: ListingMode;
  publishReady: boolean;
  auctionDurationHours: number;
  numericStartingBid: number;
  reservePrice: string;
  currencySymbol: string;
  parsedShareCount: number;
  parsedSharePrice: number;
  authPhotosCount: number;
  /* scheduled go-live (GAP #5) — '' = immediately. The sheet request
   *  bubbles to the screen (sections can't host absolute-fill sheets). */
  scheduledAt: string;
  onScheduledAtChange: (iso: string) => void;
  onOpenSheet: (request: SellSheetPickerRequest) => void;
}

/**
 * Pre-publish meta rows: the inline error line, the category-aware
 * completeness indicator (truthful "Ready to publish" / "Missing: …"
 * backed by the policy, not universal brand/size assumptions), and the
 * compact review summary for high-value formats — flat inline, no card
 * chrome (§4 surface budget).
 */
export function SellPublishMetaSection({
  errorMsg,
  canActivate,
  completenessLabel,
  recommendedLabel,
  completenessScore,
  listingMode,
  publishReady,
  auctionDurationHours,
  numericStartingBid,
  reservePrice,
  currencySymbol,
  parsedShareCount,
  parsedSharePrice,
  authPhotosCount,
  scheduledAt,
  onScheduledAtChange,
  onOpenSheet,
}: SellPublishMetaSectionProps) {
  const { colors } = useAppTheme();
  const themed = useSellFormThemedStyles();
  const { t: tSell } = useAppTranslation('sell');

  const scheduledLabel = scheduledAt
    ? formatShortDateTime(scheduledAt)
    : tSell('progress.schedule.immediately');

  const openScheduleSheet = () => {
    const options = buildScheduleOptions({
      immediately: tSell('progress.schedule.immediately'),
      tonight: tSell('progress.schedule.tonight'),
      tomorrow: tSell('progress.schedule.tomorrow'),
    });
    onOpenSheet({
      title: tSell('progress.schedule.label'),
      options: options.map((o) => o.label),
      selectedValue: scheduledLabel,
      searchable: true,
      onSelect: (picked) => {
        const match = options.find((o) => o.label === picked);
        if (match) onScheduledAtChange(match.iso);
      },
    });
  };

  return (
    <>
      {/* Schedule listing — eBay's go-live grammar (R2§4): a disclosure
          row into a bottom-sheet list, no native date-picker dep. The
          row reads "Immediately" until the seller picks an instant. */}
      <SellPickerRow
        label={tSell('progress.schedule.label')}
        value={scheduledAt ? scheduledLabel : ''}
        placeholder={tSell('progress.schedule.immediately')}
        status={scheduledAt ? 'filled' : 'optional'}
        onPress={openScheduleSheet}
        accessibilityLabel={tSell('progress.schedule.label')}
        icon="calendar-outline"
      />
      <SellHairline />

      {errorMsg ? (
        <View style={styles.inlineErrorRow}>
          <AppIcon name="alert-circle-outline" size={IconSize.sm} color="dangerText" opticalCenter accessible={false} />
          <Text style={[styles.inlineErrorText, themed.inlineErrorText]}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* Category-aware completeness — "Ready to publish" when
          canActivate, "Missing: size, condition" otherwise; recommended
          suggestions appear below when present. */}
      <View style={styles.completenessRow}>
        <AppIcon
          name={canActivate ? 'checkmark-circle' : 'alert-circle-outline'}
          size={IconSize.sm}
          color={canActivate ? colors.successText : colors.warningText}
          opticalCenter
          accessible={false}
        />
        <View style={styles.completenessTextWrap}>
          <Text style={[styles.completenessLabel, { color: canActivate ? colors.successText : colors.textSecondary }]}>
            {completenessLabel}
          </Text>
          {recommendedLabel && !canActivate ? (
            <Text style={[styles.completenessHint, { color: colors.textMuted }]}>
              {recommendedLabel}
            </Text>
          ) : null}
          <ListingCompletenessBar
            score={completenessScore}
            complete={canActivate}
          />
        </View>
      </View>

      {/* Compact review state before publish for auction/Co-Own — key
          listing facts the seller verifies without scrolling back up.
          sell_now is simple enough that Preview suffices. */}
      {(listingMode === 'auction' || listingMode === 'co_own') && publishReady ? (
        <View style={styles.reviewSummaryRow}>
          <AppIcon
            name={listingMode === 'auction' ? 'hammer-outline' : 'people-outline'}
            size={IconSize.sm}
            color={colors.textSecondary}
            opticalCenter
            accessible={false}
          />
          <Text style={[styles.reviewSummaryText, { color: colors.textSecondary }]} numberOfLines={2}>
            {formatReviewSummary(
              listingMode,
              auctionDurationHours,
              numericStartingBid,
              reservePrice,
              currencySymbol,
              parsedShareCount,
              parsedSharePrice,
              authPhotosCount,
            )}
          </Text>
        </View>
      ) : null}
    </>
  );
}
