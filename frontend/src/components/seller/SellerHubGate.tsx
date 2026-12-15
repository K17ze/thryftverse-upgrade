/**
 * SellerHubGate — the full-surface fallback rendered before the hub has a
 * usable overview:
 *   loading → SellerHubSkeleton while the initial load is in flight
 *   error   → retryable FlagshipState when the overview fetch failed
 *             with no data to show
 *   empty   → "no store data yet" with a list-an-item escape hatch
 *
 * Once an overview exists, none of these can reappear — a failed refresh
 * degrades rails inline, never tears down the surface.
 */
import React from 'react';
import { FlagshipScreen, FlagshipHeader, FlagshipState, SellerHubSkeleton } from '../flagship';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export type SellerHubGatePhase = 'loading' | 'error' | 'empty';

export interface SellerHubGateProps {
  phase: SellerHubGatePhase;
  onBack: () => void;
  onRetry: () => void;
  onListItem: () => void;
}

export const SellerHubGate: React.FC<SellerHubGateProps> = ({ phase, onBack, onRetry, onListItem }) => {
  const { t } = useAppTranslation('myProfile');
  return (
    <FlagshipScreen
      // The gate is the same surface as the loaded hub — it takes its title
      // from the same catalogue entry the loaded screen resolves, so the
      // loading state cannot announce a differently-cased screen name.
      header={<FlagshipHeader title={t('sellerHub.title')} onBack={onBack} />}
      scrollEnabled={false}
    >
      {phase === 'loading' ? (
        <SellerHubSkeleton />
      ) : phase === 'error' ? (
        <FlagshipState
          variant="error"
          title={t('sellerHub.gate.loadFailedTitle')}
          subtitle={t('sellerHub.gate.loadFailedBody')}
          actionLabel={t('common:buttons.retry')}
          onAction={onRetry}
        />
      ) : (
        <FlagshipState
          variant="empty"
          title={t('sellerHub.gate.emptyTitle')}
          subtitle={t('sellerHub.gate.emptyBody')}
          actionLabel={t('sellerHub.gate.emptyAction')}
          onAction={onListItem}
        />
      )}
    </FlagshipScreen>
  );
};
