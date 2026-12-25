import React from 'react';
import { View, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton } from '../ui/AppButton';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { t } from '../../i18n';
import { bulkListingStyles as styles, useBulkListingThemedStyles } from './bulkListingStyles';

interface BulkActionsBarProps {
  readyCount: number;
  errorCount: number;
  /** True while the batch submission is in flight. */
  isPublishing: boolean;
  /** Real per-item submission progress — the bar is determinate because the
   *  service reports done/total; never an indeterminate spinner. */
  publishProgress: { done: number; total: number };
  canPublish: boolean;
  onValidate: () => void;
  onPublish: () => void;
  onClearAll: () => void;
}

/**
 * The batch dock — the surface's one dominant panel (AGENTS.md §4 surface
 * budget). Flat utility structure: a status/progress line over one action
 * row, hairline above, no floating card.
 *
 * During a submission this replaces the old full-screen ActivityIndicator
 * scrim: the progress is determinate (done/total from the service), stated
 * in text, and the list behind it stays visible so the seller watches the
 * rows they are publishing resolve in place.
 */
export function BulkActionsBar({
  readyCount,
  errorCount,
  isPublishing,
  publishProgress,
  canPublish,
  onValidate,
  onPublish,
  onClearAll }: BulkActionsBarProps) {
  const { colors } = useAppTheme();
  const themed = useBulkListingThemedStyles();
  const insets = useSafeAreaInsets();

  const { done, total } = publishProgress;
  const fraction = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;

  return (
    <View style={[styles.dock, themed.dock, { paddingBottom: Math.max(insets.bottom, Space.sm) }]}>
      {/* Status / progress line — the batch's honest state at a glance. */}
      {isPublishing ? (
        <View style={styles.progressBlock}>
          <View style={[styles.progressTrack, themed.progressTrack]}>
            <View style={[styles.progressFill, themed.progressFill, { width: `${fraction * 100}%` }]} />
          </View>
          <Text style={[styles.progressText, themed.progressText]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityLiveRegion="polite">
            {t('bulkListing.publishing', { done, total })}
          </Text>
        </View>
      ) : (readyCount > 0 || errorCount > 0) ? (
        <View style={styles.summaryRow}>
          {readyCount > 0 && (
            <Text style={[styles.summaryText, { color: colors.successText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('bulkListing.readyCount', { count: readyCount })}
            </Text>
          )}
          {errorCount > 0 && (
            <Text style={[styles.summaryText, { color: colors.dangerText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('bulkListing.attentionCount', { count: errorCount })}
            </Text>
          )}
        </View>
      ) : null}

      {/* One action row: the destructive control is separated (left, ghost),
          the two forward actions right, publish dominant. */}
      <View style={styles.actionRow}>
        <AppButton
          title={t('bulkListing.clearAll')}
          variant="ghost"
          size="md"
          onPress={onClearAll}
          disabled={isPublishing}
          titleStyle={{ color: colors.dangerText }}
          style={{ flex: 1 }}
          accessibilityLabel={t('bulkListing.a11y.clearAll')}
        />
        <AppButton
          title={t('bulkListing.validateAll')}
          variant="secondary"
          size="md"
          onPress={onValidate}
          disabled={isPublishing}
          hapticFeedback="light"
          style={{ flex: 1 }}
          accessibilityLabel={t('bulkListing.a11y.validateAll')}
        />
        <AppButton
          title={t('bulkListing.publishAll')}
          variant="primary"
          size="md"
          onPress={onPublish}
          disabled={!canPublish}
          loading={isPublishing}
          hapticFeedback="light"
          style={{ flex: 1.4 }}
          accessibilityLabel={t('bulkListing.a11y.publishAll')}
        />
      </View>
    </View>
  );
}