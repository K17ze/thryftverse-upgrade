import React, { useMemo } from 'react';
import { View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { FlagshipMetricLine } from '../flagship';
import type { AudienceSplit } from '../../services/creatorAnalyticsApi';
import { createCreatorAnalyticsStyles } from './creatorAnalyticsStyles';
import { formatCount } from './creatorAnalyticsFormat';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Audience — follower vs discovery split ───────────────────────────
//
// Renders only when the backend served a real split. The suppressed
// callout (screen level) covers the absent case — this component never
// invents a split, and a null audience renders nothing. Aggregates only:
// no viewer identity exists in the payload.
//
// Denominator honesty: the "of N" figure is the split's own classified
// total (follower + non-follower), never the summary's headline views —
// the two agree today because every ingested event carries a viewer, and
// if that ever changes the split states its own population instead of
// silently misquoting the headline.
export function CreatorAnalyticsAudience({
  audience,
}: {
  audience: AudienceSplit | null | undefined;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('analytics');
  const styles = useMemo(() => createCreatorAnalyticsStyles(colors), [colors]);

  if (!audience) return null;

  const classifiedViews = audience.followerViews + audience.nonFollowerViews;
  const classifiedEngagement =
    audience.followerEngagement + audience.nonFollowerEngagement;

  return (
    <View style={styles.audienceSection}>
      <FlagshipMetricLine
        label={t('creator.audience.followers')}
        value={t('creator.audience.viewsSplit', {
          followers: formatCount(audience.followerViews),
          total: formatCount(classifiedViews),
        })}
        subLabel={
          classifiedEngagement > 0
            ? t('creator.audience.engagementSplit', {
              followers: formatCount(audience.followerEngagement),
              total: formatCount(classifiedEngagement),
            })
            : undefined
        }
        separated
      />
    </View>
  );
}