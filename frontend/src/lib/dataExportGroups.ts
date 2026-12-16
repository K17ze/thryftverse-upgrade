/**
 * Every category this app exports, and the group it belongs to.
 *
 * This exists so a claim can be checked instead of asserted. The export screen tells a person their
 * data falls into eight groups; the server produces twenty-eight categories. "The groups cover
 * everything" is the kind of sentence that goes false quietly, the same way the earlier thirteen-entry
 * category list went false while the export grew. So the mapping is data here, and
 * dataExportCopyContract.test.ts fails if a category is in no group, in two groups, or in a group that
 * no longer exists.
 *
 * The wording of each group lives in the catalogues (settings.dataExport.groups.*); which categories a
 * group is about is a fact about the export, so it lives here.
 */

export type DataExportGroupKey =
  | 'account'
  | 'trade'
  | 'coown'
  | 'money'
  | 'activity'
  | 'network'
  | 'identity'
  | 'choices';

export interface DataExportGroup {
  key: DataExportGroupKey;
  icon: string;
  titleKey: string;
  detailKey: string;
  /** Category field names, matching the export payload and accountApi's category list. */
  categories: string[];
}

export const DATA_EXPORT_GROUPS: DataExportGroup[] = [
  {
    key: 'account',
    icon: 'person-outline',
    titleKey: 'dataExport.groups.account.title',
    detailKey: 'dataExport.groups.account.detail',
    categories: ['user', 'addresses', 'paymentMethods', 'sessions'],
  },
  {
    key: 'trade',
    icon: 'bag-handle-outline',
    titleKey: 'dataExport.groups.trade.title',
    detailKey: 'dataExport.groups.trade.detail',
    categories: ['listings', 'orders', 'auctionBids', 'orderReviews'],
  },
  {
    key: 'coown',
    icon: 'share',
    titleKey: 'dataExport.groups.coown.title',
    detailKey: 'dataExport.groups.coown.detail',
    categories: ['coOwnOrders', 'coOwnHoldings'],
  },
  {
    key: 'money',
    icon: 'wallet-outline',
    titleKey: 'dataExport.groups.money.title',
    detailKey: 'dataExport.groups.money.detail',
    categories: ['walletLedger', 'walletOperations', 'payoutRequests'],
  },
  {
    key: 'activity',
    icon: 'analytics',
    titleKey: 'dataExport.groups.activity.title',
    detailKey: 'dataExport.groups.activity.detail',
    categories: ['interactions', 'aiUsageEvents', 'savedListings', 'savedSearches'],
  },
  {
    key: 'network',
    icon: 'chatbubble-outline',
    titleKey: 'dataExport.groups.network.title',
    detailKey: 'dataExport.groups.network.detail',
    categories: ['chatMessages', 'follows', 'blocks'],
  },
  {
    key: 'identity',
    icon: 'lock',
    titleKey: 'dataExport.groups.identity.title',
    detailKey: 'dataExport.groups.identity.detail',
    categories: ['kycCases', 'amlAlerts', 'complianceProfile'],
  },
  {
    key: 'choices',
    icon: 'notifications',
    titleKey: 'dataExport.groups.choices.title',
    detailKey: 'dataExport.groups.choices.detail',
    categories: ['consents', 'privacyConsents', 'notificationPreferences', 'emailPreferences', 'gdprHistory'],
  },
];
