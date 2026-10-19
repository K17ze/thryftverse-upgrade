import React from 'react';
import { View } from 'react-native';
import { FlagshipScreen, FlagshipHeader, FlagshipState, SkeletonBlock } from '../flagship';
import { Radius, Space, Control } from '../../theme/designTokens';
import type { BotBuilderStyles } from './botBuilderStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// Edit-mode hydration gate — shown while the bot's stored config is loading
// (skeleton) or when GET /bots/:id failed (error/offline state with retry).

export function HydrationGate({
  hydrateError,
  isOffline,
  onRetry,
  onBack,
  styles }: {
  hydrateError: boolean;
  isOffline: boolean;
  onRetry: () => void;
  onBack: () => void;
  styles: BotBuilderStyles;
}) {
  const { t } = useAppTranslation('agents');
  return (
    <FlagshipScreen
      header={
        <FlagshipHeader title={t('builder.titleEdit')} onBack={onBack} />
      }
      scrollEnabled={false}
    >
      {hydrateError ? (
        <FlagshipState
          variant={isOffline ? 'offline' : 'error'}
          title={isOffline ? t('common:states.youAreOffline') : t('builder.loadFailed')}
          subtitle={
            isOffline
              ? t('builder.loadFailedOfflineSub')
              : t('builder.loadFailedSub')
          }
          actionLabel={t('common:buttons.retry')}
          onAction={onRetry}
        />
      ) : (
        <View style={styles.hydrateWrap}>
          <SkeletonBlock width="100%" height={156} radius={Radius.md} />
          <SkeletonBlock width="60%" height={16} style={{ marginTop: Space.lg }} />
          <SkeletonBlock width="100%" height={Control.row} radius={Radius.md} style={{ marginTop: Space.sm }} />
          <SkeletonBlock width="100%" height={Control.row} radius={Radius.md} style={{ marginTop: Space.sm }} />
        </View>
      )}
    </FlagshipScreen>
  );
}
