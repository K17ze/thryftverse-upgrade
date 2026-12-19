/**
 * LivePastShowsSheet — the seller's durable show history: the persisted
 * per-session performance records (backend migration 412), most recent
 * first. One honest list — the show's title, when it ended, what it sold —
 * not an analytics dashboard.
 *
 * A row re-opens that show's summary (the screen swaps to the summary
 * surface in view mode). A session with no persisted record (ended before
 * migration 412) is simply not in the list — there is no evidence to
 * render, and the surface stays fail-closed rather than inventing a row.
 *
 * The sheet grammar is the family's: LiveSheetScaffold chrome, the setup
 * phase's lotSelectRow row anatomy, the bid ledger's quiet state texts
 * (loading / empty / error + retry) — one system, not three.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Pressable, useWindowDimensions } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { AnimatedPressable } from '../AnimatedPressable';
import { SkeletonTextLine } from '../flagship';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  fetchHostSessionSummaries,
  type HostSessionSummary } from '../../services/liveBroadcastApi';
import { formatShortDate } from '../../utils/dateFormat';
import { LiveSheetScaffold } from './LiveSheetScaffold';
import { useSellerStyles } from './liveSellerStyles';

interface LivePastShowsSheetProps {
  onDismiss: () => void;
  /** Row tap — the screen opens that show's summary in view mode. */
  onSelect: (summary: HostSessionSummary) => void;
}

/**
 * Mount-gated like the family's other sheets (the screen mounts it only
 * while open) — every mount re-reads, so a show ended since the last open
 * is already here.
 */
export function LivePastShowsSheet({
  onDismiss,
  onSelect }: LivePastShowsSheetProps) {
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const styles = useSellerStyles();
  const { t } = useAppTranslation('liveSeller');
  const { height: screenHeight } = useWindowDimensions();
  // The list caps so the sheet stays a sheet — the same bounded-list cap
  // the queue sheet uses.
  const listMaxHeight = Math.round(screenHeight * 0.55);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [summaries, setSummaries] = useState<HostSessionSummary[] | null>(null);

  // Load on mount — the list is host-scoped and cheap; the sheet mounts
  // only while open, so every open re-reads (the same stance the bid
  // ledger takes), and a show ended since the last open is already here.
  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const rows = await fetchHostSessionSummaries({ limit: 30 });
      setSummaries(rows);
    } catch {
      // The read failing is stated here, at the list — an honest error
      // state with retry, never an empty list pretending the read worked.
      setError(true);
      setSummaries(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const renderRow = (summary: HostSessionSummary) => {
    const date = summary.endedAt ? formatShortDate(summary.endedAt) : null;
    const metaParts: string[] = [];
    if (date) metaParts.push(date);
    // "3 sold" — plural-invariant, no plural grammar to drift.
    metaParts.push(t('past.soldCount', { sold: summary.lotsSold }));
    // £0 sales is a real fact but noise in a list; the money line appears
    // only when the show actually moved something.
    if (summary.gmvMinor > 0) {
      metaParts.push(formatFromFiat(summary.gmvMinor / 100, 'GBP') ?? '');
    }
    return (
      <AnimatedPressable
        key={summary.sessionId}
        testID={`live-past-show-${summary.sessionId}`}
        onPress={() => onSelect(summary)}
        style={[styles.lotSelectRow, { borderBottomColor: colors.border }]}
        hapticFeedback="selection"
        scaleValue={0.985}
        accessibilityRole="button"
        accessibilityLabel={t('past.rowA11y', {
          title: summary.title,
          date: date ?? '',
          sold: summary.lotsSold,
        })}
      >
        <View style={styles.lotSelectInfo}>
          <Text
            style={[styles.lotSelectTitle, { color: colors.textPrimary }]}
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
          >
            {summary.title}
          </Text>
          <Text
            style={[styles.lotSelectPrice, { color: colors.textSecondary }]}
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {metaParts.join(' · ')}
          </Text>
        </View>
      </AnimatedPressable>
    );
  };

  return (
    <LiveSheetScaffold onClose={onDismiss} overlayAccessibilityLabel={t('past.closeA11y')}>
      <Text style={[styles.pastShowsTitle, { color: colors.textPrimary }]}>
        {t('past.title')}
      </Text>

      {error ? (
        <View style={styles.pastShowsStateBlock}>
          <Text
            style={[styles.pastShowsStateText, { color: colors.textMuted }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {t('past.loadFailedTitle')}
          </Text>
          {/* The bid ledger's retry grammar — a plain text control, the
              same words from the same namespace. */}
          <Pressable
            onPress={() => void load()}
            accessibilityRole="button"
            accessibilityLabel={t('setup.retry')}
            style={({ pressed }) => (pressed ? { opacity: 0.5 } : undefined)}
          >
            <Text
              style={[styles.pastShowsRetry, { color: colors.brand }]}
              maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            >
              {t('setup.retry')}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {loading && summaries == null ? (
        // Skeletons that resemble the final rows — not a centred spinner.
        <View>
          {[0, 1].map((i) => (
            <View
              key={`past-skel-${i}`}
              style={[styles.lotSelectRow, { borderBottomColor: colors.border }]}
            >
              <View style={styles.lotSelectInfo}>
                <SkeletonTextLine width="55%" height={14} />
                <SkeletonTextLine width="35%" height={12} />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {!loading && !error && summaries != null && summaries.length === 0 ? (
        // A quiet two-line message — no illustration, no CTA. The seller's
        // next ended show is the only way this list fills.
        <View style={styles.pastShowsStateBlock}>
          <Text
            style={[styles.pastShowsEmptyTitle, { color: colors.textSecondary }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
          >
            {t('past.emptyTitle')}
          </Text>
          <Text
            style={[styles.pastShowsStateText, { color: colors.textMuted }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {t('past.emptySubtitle')}
          </Text>
        </View>
      ) : null}

      {summaries != null && summaries.length > 0 ? (
        <ScrollView
          style={{ maxHeight: listMaxHeight }}
          showsVerticalScrollIndicator={false}
        >
          {summaries.map(renderRow)}
        </ScrollView>
      ) : null}
    </LiveSheetScaffold>
  );
}