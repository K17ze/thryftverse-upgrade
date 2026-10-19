import React from 'react';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { EmptyState } from '../EmptyState';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { RootStackParamList } from '../../navigation/types';
import type { InboxSegment } from '../../hooks/inbox';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface InboxEmptyStateProps {
  syncError: string;
  isOffline: boolean;
  listingFilterId?: string;
  searchQuery: string;
  segment: InboxSegment;
  onRetry: () => Promise<void>;
  onShowAll: () => void;
  onClearSearch: () => void;
  onViewAll: () => void;
}

export function InboxEmptyState({
  syncError,
  isOffline,
  listingFilterId,
  searchQuery,
  segment,
  onRetry,
  onShowAll,
  onClearSearch,
  onViewAll,
}: InboxEmptyStateProps) {
  const navigation = useNavigation<NavT>();
  const { t } = useAppTranslation('messaging');

  // A failed load with an empty list is an error state, not
  // "no conversations" — never let the two collapse together.
  if (syncError) {
    return (
      <EmptyState
        icon="cloud-offline-outline"
        title={t('inbox.loadError')}
        subtitle={isOffline ? t('inbox.loadErrorOffline') : t('inbox.loadErrorSub')}
        ctaLabel={t('common.retry')}
        onCtaPress={() => void onRetry()}
      />
    );
  }
  if (listingFilterId) {
    return (
      <EmptyState
        icon="chatbubbles-outline"
        title={t('inbox.noListingConversations')}
        subtitle={t('inbox.noListingConversationsSub')}
        ctaLabel={t('inbox.showAll')}
        onCtaPress={onShowAll}
      />
    );
  }
  if (searchQuery.trim()) {
    return (
      <EmptyState
        icon="search-outline"
        title={t('inbox.noMatches')}
        subtitle={t('inbox.noMatchesSub')}
        ctaLabel={t('inbox.clearSearch')}
        onCtaPress={onClearSearch}
      />
    );
  }
  switch (segment) {
    case 'unread':
      return (
        <EmptyState
          icon="mail-open-outline"
          title={t('inbox.noUnread')}
          subtitle={t('inbox.noUnreadSub')}
          ctaLabel={t('inbox.viewAll')}
          onCtaPress={onViewAll}
        />
      );
    case 'requests':
      return (
        <EmptyState
          icon="mail-unread-outline"
          title={t('requests.noRequests')}
          subtitle={t('requests.noRequestsSubtitle')}
          ctaLabel={t('inbox.viewAll')}
          onCtaPress={onViewAll}
        />
      );
    case 'archived':
      return (
        <EmptyState
          icon="archive-outline"
          title={t('archived.noArchived')}
          subtitle={t('archived.noArchivedSubtitle')}
          ctaLabel={t('inbox.viewAll')}
          onCtaPress={onViewAll}
        />
      );
    case 'groups':
      return (
        <EmptyState
          icon="people-outline"
          title={t('inbox.noGroups')}
          subtitle={t('inbox.noGroupsSub')}
          ctaLabel={t('inbox.createGroup')}
          onCtaPress={() => navigation.navigate('CreateGroupChat')}
        />
      );
    case 'buying':
      return (
        <EmptyState
          icon="cart-outline"
          title={t('inbox.noBuying')}
          subtitle={t('inbox.noBuyingSub')}
          ctaLabel={t('newMessage.browseListings')}
          onCtaPress={() => navigation.navigate('MainTabs')}
        />
      );
    case 'selling':
      return (
        <EmptyState
          icon="pricetag-outline"
          title={t('inbox.noSelling')}
          subtitle={t('inbox.noSellingSub')}
          ctaLabel={t('inbox.viewAll')}
          onCtaPress={onViewAll}
        />
      );
    default:
      return (
        <EmptyState
          icon="chatbubbles-outline"
          title={t('inbox.noConversations')}
          subtitle={t('inbox.noConversationsSub')}
          ctaLabel={t('newMessage.browseListings')}
          onCtaPress={() => navigation.navigate('MainTabs')}
        />
      );
  }
}
