import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { HitSlop, Space } from '../../theme/designTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ListingAutofillSuggestion } from '../../hooks/useListingAutofill';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';

interface SellAssistSectionProps {
  /** Feature-flagged AI assist banner — additive surface shown only when
   *  `ai_listing_assist` is on AND media exists to analyse. */
  showAiAssistBanner: boolean;
  /** Tapping the banner navigates to the AI-powered listing flow
   *  ('AIPoweredListing' — GAP FE1: the assist entry is a route, not a
   *  static banner). */
  onAiAssistPress?: () => void;
  suggestion: ListingAutofillSuggestion;
  dismissed: boolean;
  onDismiss: () => void;
  onApply: () => void;
}

/**
 * Suggestion surfaces between media and the authored fields: the flagged
 * AI-assist banner plus the neutral photo-filename autofill card. Inline
 * suggestion — subtle tint, no heavy card chrome (§4 surface budget);
 * reads as a helpful nudge, not a separate panel.
 */
export function SellAssistSection({
  showAiAssistBanner,
  onAiAssistPress,
  suggestion,
  dismissed,
  onDismiss,
  onApply,
}: SellAssistSectionProps) {
  const themed = useSellFormThemedStyles();
  const { t } = useAppTranslation('listing');
  return (
    <>
      {showAiAssistBanner ? (
        <AnimatedPressable
          style={[styles.autofillCard, themed.autofillCard, { flexDirection: 'row', alignItems: 'center', gap: Space.sm }]}
          scaleValue={0.98}
          hapticFeedback="light"
          onPress={onAiAssistPress}
          disabled={!onAiAssistPress}
          accessibilityRole="button"
          accessibilityLabel={t('create.aiAssist')}
          accessibilityHint={t('create.aiAssistDesc')}
          testID="sell-ai-assist-entry"
        >
          <AppIcon concept="sparkle" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.autofillTitle, themed.autofillTitle]}>{t('create.aiAssist')}</Text>
            <Text style={[themed.autofillDesc, { marginTop: Space.xxs }]}>
              {t('create.aiAssistDesc')}
            </Text>
          </View>
          <AppIcon name="forward" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
        </AnimatedPressable>
      ) : null}

      {suggestion.hasSuggestions && !dismissed ? (
        <View style={[styles.autofillCard, themed.autofillCard]}>
          <View style={styles.autofillHeader}>
            <AppIcon concept="sparkle" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
            <Text style={[styles.autofillTitle, themed.autofillTitle]}>{t('create.suggestedDetails')}</Text>
            <AnimatedPressable
              hitSlop={{ top: HitSlop.around(IconSize.sm), bottom: HitSlop.around(IconSize.sm), left: 8, right: 8 }}
              onPress={onDismiss}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityLabel="Dismiss suggestions"
              accessibilityRole="button"
            >
              <AppIcon name="close" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
            </AnimatedPressable>
          </View>
          {/* Flattened rows — no nested bordered chips (AGENTS.md §4: no card-on-card) */}
          {suggestion.title ? (
            <View style={styles.autofillRow}>
              <Text style={[styles.autofillRowLabel, themed.autofillChipLabel]}>{t('create.listingTitle')}</Text>
              <Text style={[styles.autofillRowValue, themed.autofillChipValue]} numberOfLines={2}>{suggestion.title}</Text>
            </View>
          ) : null}
          {suggestion.brand ? (
            <View style={styles.autofillRow}>
              <Text style={[styles.autofillRowLabel, themed.autofillChipLabel]}>{t('create.brand')}</Text>
              <Text style={[styles.autofillRowValue, themed.autofillChipValue]} numberOfLines={2}>{suggestion.brand}</Text>
            </View>
          ) : null}
          {suggestion.category ? (
            <View style={styles.autofillRow}>
              <Text style={[styles.autofillRowLabel, themed.autofillChipLabel]}>{t('create.category')}</Text>
              <Text style={[styles.autofillRowValue, themed.autofillChipValue]} numberOfLines={2}>{suggestion.category}</Text>
            </View>
          ) : null}
          <AnimatedPressable
            style={[styles.autofillApplyBtn, themed.autofillApplyBtn]}
            scaleValue={0.98}
            hapticFeedback="light"
            onPress={onApply}
            accessibilityLabel="Apply suggested fields"
            accessibilityRole="button"
          >
            <AppIcon name="checkmark-circle" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
            <Text style={[styles.autofillApplyText, themed.autofillApplyText]}>{t('create.applyToEmptyFields')}</Text>
          </AnimatedPressable>
        </View>
      ) : null}
    </>
  );
}
