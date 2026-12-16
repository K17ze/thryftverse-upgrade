import type { UserListingBrowseOptions } from '../../services/listingsApi';
import type { CatalogueFacetRequest } from '../../services/catalogueFacetsApi';
import type { PriceHistogramRequest } from '../../services/priceHistogramApi';

export const queryKeys = {
  user: {
    profile: (userId?: string) => ['user', 'profile', userId] as const,
    listings: (userId: string, status?: string, browse: UserListingBrowseOptions = {}) => {
      const base = ['user', 'listings', userId, status ?? 'all'] as const;
      const q = browse.q?.trim() ?? '';
      const sort = browse.sort ?? 'newest';
      return q || sort !== 'newest' ? [...base, { q, sort }] as const : base;
    },
    // Prefix key for invalidating every status variant of a user's listings
    // ('active' | 'sold' | 'all'). Invalidating `listings(userId)` alone only
    // matches the 'all' variant — status-filtered keys differ at index 3.
    listingsAll: (userId: string) => ['user', 'listings', userId] as const,
    orders: (userId: string) => ['user', 'orders', userId] as const,
    collections: (userId: string) => ['user', 'collections', userId] as const,
    looks: (userId: string) => ['user', 'looks', userId] as const,
    reviews: (userId: string) => ['user', 'reviews', userId] as const,
    followers: (userId: string) => ['user', 'followers', userId] as const,
    following: (userId: string) => ['user', 'following', userId] as const,
  },
  listing: {
    detail: (id: string) => ['listing', 'detail', id] as const,
    search: (query: string) => ['listing', 'search', query] as const,
    catalogueFacets: (request: CatalogueFacetRequest) => ['listing', 'catalogue-facets', request] as const,
    priceHistogram: (request: PriceHistogramRequest) => ['listing', 'price-histogram', request] as const,
    category: (category: string) => ['listing', 'category', category] as const,
    recommendations: (id: string, sections?: string[]) =>
      ['listing', 'recommendations', id, sections ?? 'all'] as const,
  },
  auction: {
    detail: (id: string) => ['auction', 'detail', id] as const,
    bids: (auctionId: string) => ['auction', 'bids', auctionId] as const,
  },
  chat: {
    conversations: ['chat', 'conversations'] as const,
    messages: (conversationId: string) => ['chat', 'messages', conversationId] as const,
  },
  wishlist: {
    items: ['wishlist'] as const,
  },
  discover: {
    feed: ['discover', 'feed'] as const,
    editorial: ['discover', 'editorial'] as const,
  },
  notifications: {
    unreadCount: ['notifications', 'unread-count'] as const,
  },
  coOwn: {
    asset: (assetId: string) => ['coOwn', 'asset', assetId] as const,
    orderBook: (assetId: string) => ['coOwn', 'orderBook', assetId] as const,
    holdings: (userId: string) => ['coOwn', 'holdings', userId] as const,
    recourse: (assetId: string) => ['coOwn', 'recourse', assetId] as const,
  },
} as const;
