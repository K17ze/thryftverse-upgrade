import React, { useMemo } from 'react';
import { View } from 'react-native';
import { SkeletonLoader } from '../SkeletonLoader';
import { Radius, Space } from '../../theme/designTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { createUnifiedDiscoveryStyles } from '../../presentation/unifiedDiscoveryStyles';

/** Reserve the same avatar/name rows that people search will render. */
export function DiscoveryPeopleSkeleton() {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('discovery');
  const loadingLabel = t('people.loading');
  const styles = useMemo(() => createUnifiedDiscoveryStyles(colors), [colors]);
  return (
    <View style={styles.peopleList} accessible accessibilityRole="progressbar" accessibilityLabel={loadingLabel} accessibilityState={{ busy: true }}>
      {Array.from({ length: 6 }, (_, index) => (
        <View key={index} style={styles.peopleRow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <SkeletonLoader width={44} height={44} borderRadius={Radius.full} />
          <View style={styles.peopleInfo}>
            <SkeletonLoader width="48%" height={16} borderRadius={Radius.sm} />
            <SkeletonLoader width="30%" height={12} borderRadius={Radius.sm} style={{ marginTop: Space.xxs }} />
          </View>
        </View>
      ))}
    </View>
  );
}
