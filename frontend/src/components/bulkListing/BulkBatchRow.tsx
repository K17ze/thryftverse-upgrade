import React from 'react';
import { View, Text, TextInput } from 'react-native';
import Reanimated, { useAnimatedStyle, withTiming, useSharedValue } from 'react-native-reanimated';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppButton } from '../ui/AppButton';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Motion } from '../../theme/motionTokens';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { t } from '../../i18n';
import { PriceInput } from '../ui/PriceInput';
import type { BulkListingItem } from '../../services/bulkListingApi';
import { bulkListingStyles as styles, useBulkListingThemedStyles } from './bulkListingStyles';

const STATUS_COLOR: Record<BulkListingItem['status'], 'textMuted' | 'warningText' | 'successText' | 'dangerText'> = {
  pending: 'textMuted',
  validating: 'warningText',
  ready: 'successText',
  error: 'dangerText' };

function statusLabelFor(status: BulkListingItem['status']): string {
  switch (status) {
    case 'pending': return t('bulkListing.status.pending');
    case 'validating': return t('bulkListing.status.validating');
    case 'ready': return t('bulkListing.status.ready');
    case 'error': return t('bulkListing.status.error');
  }
}

interface BulkBatchRowProps {
  item: BulkListingItem;
  expanded: boolean;
  onToggleExpand: () => void;
  onTitleChange: (text: string) => void;
  onPriceChange: (text: string) => void;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * One draft in the batch — a flat row (hairline-separated, no card chrome).
 *
 * The inline title/price edit is deliberately a SIBLING of the expand
 * pressable, never a child: the old row wrapped its TextInputs in the
 * toggle, so every tap meant to focus a field also collapsed/expanded the
 * row underneath the keyboard. The expand affordance is the thumbnail and a
 * transparent 44pt chevron target; the fields are plain siblings.
 */
export const BulkBatchRow = React.memo(function BulkBatchRow({
  item,
  expanded,
  onToggleExpand,
  onTitleChange,
  onPriceChange,
  onEdit,
  onDelete }: BulkBatchRowProps) {
  const { colors } = useAppTheme();
  const themed = useBulkListingThemedStyles();
  const statusLabel = statusLabelFor(item.status);
  const statusColor = colors[STATUS_COLOR[item.status]];
  const reducedMotion = useReducedMotion();
  const rotate = useSharedValue(expanded ? 1 : 0);

  React.useEffect(() => {
    rotate.value = withTiming(expanded ? 1 : 0, { duration: reducedMotion ? 0 : Motion.duration.normal });
  }, [expanded, rotate, reducedMotion]);

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotate.value * 180}deg` }] }));

  const rowA11y = `${t('bulkListing.rowA11y', { title: item.title || t('bulkListing.untitled'), status: statusLabel })} ${t('bulkListing.tapToExpand')}`;

  return (
    <View style={themed.row}>
      <View style={styles.row}>
        {/* Thumbnail — the row's expand anchor. */}
        <AnimatedPressable
          style={styles.thumbWrap}
          onPress={onToggleExpand}
          scaleValue={0.97}
          accessibilityRole="button"
          accessibilityLabel={rowA11y}
          accessibilityState={{ expanded }}
        >
          {item.images[0] ? (
            <CachedImage uri={item.images[0]} style={styles.thumb} containerStyle={styles.thumbWrap} contentFit="cover" />
          ) : (
            <View style={[styles.thumbWrap, styles.thumbFallback, themed.thumbWrap]}
              accessible={false}
            >
              <AppIcon concept="image" size={IconSize.compact} color="textMuted" accessible={false} />
            </View>
          )}
        </AnimatedPressable>

        {/* Inline-editable title + price — siblings of the pressable. */}
        <View style={styles.rowBody}>
          <TextInput
            style={[styles.rowTitleInput, themed.rowTitleInput]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            value={item.title}
            placeholder={t('bulkListing.untitled')}
            onChangeText={onTitleChange}
            numberOfLines={1}
            accessibilityLabel={t('bulkListing.a11y.editTitle')}
          />
          {/* Shared money entry — `item.price` publishes as `priceGbp`
              verbatim, so the field is GBP-denominated (DEP-048). */}
          <PriceInput
            variant="field"
            currencyCode="GBP"
            value={item.price > 0 ? String(item.price) : ''}
            placeholder="0.00"
            onChangeText={onPriceChange}
            accessibilityLabel={t('bulkListing.a11y.editPrice')}
          />
          <View style={styles.rowStatusRow}>
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusText, { color: statusColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{statusLabel}</Text>
            {item.images.length > 0 && (
              <Text style={[styles.metaText, themed.metaText]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('bulkListing.photoCount', { count: item.images.length, plural: item.images.length === 1 ? '' : 's' })}
              </Text>
            )}
          </View>
        </View>

        {/* Explicit expand toggle — the only pressable over the row chrome. */}
        <AnimatedPressable
          style={styles.chevronBtn}
          onPress={onToggleExpand}
          accessibilityRole="button"
          accessibilityLabel={t('bulkListing.tapToExpand')}
          accessibilityState={{ expanded }}
        >
          <Reanimated.View style={chevronStyle}>
            <AppIcon name="chevron-down" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
          </Reanimated.View>
        </AnimatedPressable>
      </View>

      {/* Expanded detail — validation first (the reason to expand), then the
          draft's own facts, then the row actions. */}
      {expanded && (
        <View style={styles.expandedBody}>
          {item.errors && item.errors.length > 0 && (
            <View style={styles.errorList} accessibilityLiveRegion="polite">
              {item.errors.map((err, i) => (
                <Text key={i} style={[styles.errorText, themed.errorText]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {err}
                </Text>
              ))}
            </View>
          )}
          <View style={styles.expandedMetaRow}>
            <Text style={[styles.expandedMetaText, item.category ? themed.expandedMetaText : themed.metaText]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {item.category
                ? (item.subcategory ? `${item.category} · ${item.subcategory}` : item.category)
                : t('bulkListing.noCategory')}
            </Text>
            <Text style={[styles.expandedMetaText, item.condition ? themed.expandedMetaText : themed.metaText]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {item.condition || t('bulkListing.noCondition')}
            </Text>
          </View>
          {item.description ? (
            <Text style={[styles.expandedDesc, themed.expandedDesc]} numberOfLines={3} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {item.description}
            </Text>
          ) : null}
          <View style={styles.expandedActions}>
            <AppButton title={t('bulkListing.edit')} variant="secondary" size="sm" onPress={onEdit} hapticFeedback="light" />
            <AppButton
              title={t('bulkListing.delete')}
              variant="ghost"
              size="sm"
              onPress={onDelete}
              titleStyle={{ color: colors.dangerText }}
              hapticFeedback="medium"
              accessibilityLabel={t('bulkListing.a11y.deleteDraft')}
            />
          </View>
        </View>
      )}
    </View>
  );
});