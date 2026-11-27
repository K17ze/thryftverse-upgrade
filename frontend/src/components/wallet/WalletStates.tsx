import React from 'react';
import { View, ScrollView } from 'react-native';
import { FlagshipScreen, FlagshipHeader } from '../flagship';
import { CoOwnStateCanvas } from '../coown';
import { SkeletonLoader } from '../SkeletonLoader';
import { Space, Radius } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { walletScreenStyles as styles } from './walletScreenStyles';

interface WalletScaffoldProps {
  onBack: () => void;
  rightAction?: React.ReactNode;
  children: React.ReactNode;
}

/** Shared scaffold for the non-populated wallet states — same screen
 *  chrome (header, no scroll) as the populated surface. */
function WalletScaffold({ onBack, rightAction, children }: WalletScaffoldProps) {
  const { t } = useAppTranslation('commerce');
  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('commerce:wallet.title')}
          onBack={onBack}
          rightAction={rightAction}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      {children}
    </FlagshipScreen>
  );
}

/** Loading state — skeleton matching the final layout. */
export function WalletLoadingScreen({ onBack }: { onBack: () => void }) {
  return (
    <WalletScaffold onBack={onBack}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Balance hero skeleton */}
        <SkeletonLoader width="35%" height={13} borderRadius={Radius.sm} />
        <View style={{ height: Space.sm }} />
        <SkeletonLoader width="60%" height={40} borderRadius={Radius.sm} />
        <View style={{ height: Space.xs }} />
        <SkeletonLoader width="40%" height={14} borderRadius={Radius.sm} />
        {/* Action buttons skeleton */}
        <View style={{ height: Space.lg }} />
        <View style={styles.actionRow}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.actionBtn}>
              <SkeletonLoader width="100%" height={44} borderRadius={Radius.md} />
            </View>
          ))}
        </View>
        {/* Sub-balance rows skeleton */}
        <View style={{ height: Space.lg }} />
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.skeletonSubRow}>
            <SkeletonLoader width="35%" height={14} borderRadius={Radius.sm} />
            <View style={{ flex: 1 }} />
            <SkeletonLoader width={70} height={16} borderRadius={Radius.sm} />
          </View>
        ))}
      </ScrollView>
    </WalletScaffold>
  );
}

export interface WalletErrorScreenProps {
  onBack: () => void;
  onRetry: () => void;
}

/** Error state — full-canvas retry.
 *
 *  The retry label is the one the app already uses for every other failed load, in every
 *  language it ships: common:buttons.retry, the label ClosetListingSection, BrowseResults,
 *  CreatorPublishStates and DiscoverySearchResultsView all use. The wallet had its own wording
 *  for the same action in a table only three locales were ever written into. The headline and the
 *  sentence under it now come from the same stateCopy vocabulary every other state surface uses -
 *  the wallet names its own object, the failure wording is the app's, and both are in all
 *  thirteen languages the app ships. */
export function WalletErrorScreen({ onBack, onRetry }: WalletErrorScreenProps) {
  const { t } = useAppTranslation('commerce');
  return (
    <WalletScaffold onBack={onBack}>
      <CoOwnStateCanvas
        variant="error"
        subtitle={t('stateCopy:wallet.error')}
        actionLabel={t('common:buttons.retry')}
        onAction={onRetry}
      />
    </WalletScaffold>
  );
}

export interface WalletEmptyScreenProps {
  onBack: () => void;
  onAddMoney: () => void;
  activityAction: React.ReactNode;
  /** The AddMoneySheet modal — rendered by the screen so its props stay
   *  wired to wallet state. */
  children?: React.ReactNode;
}

/** Empty state — a wallet without balances can still have activity. */
export function WalletEmptyScreen({ onBack, onAddMoney, activityAction, children }: WalletEmptyScreenProps) {
  const { t } = useAppTranslation('commerce');
  return (
    <WalletScaffold onBack={onBack} rightAction={activityAction}>
      <CoOwnStateCanvas
        variant="empty"
        title={t('commerce:wallet.noBalanceYet')}
        subtitle={t('commerce:wallet.addMoneyToStart')}
        actionLabel={t('commerce:wallet.addMoney')}
        onAction={onAddMoney}
        emptyGraphicVariant="bag"
      />
      {children}
    </WalletScaffold>
  );
}
