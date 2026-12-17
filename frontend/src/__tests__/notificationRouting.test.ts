import { describe, it, expect } from 'vitest';
import { resolveNotificationRoute, extractRouteFromPushData } from '../utils/notificationRouting';

describe('resolveNotificationRoute', () => {
  it('resolves OrderDetail route with orderId', () => {
    const result = resolveNotificationRoute({ screen: 'OrderDetail', params: { orderId: 'ord_123' } });
    expect(result).toEqual({ screen: 'OrderDetail', params: { orderId: 'ord_123' } });
  });

  it('resolves ItemDetail route with itemId', () => {
    const result = resolveNotificationRoute({ screen: 'ItemDetail', params: { itemId: 'item_456' } });
    expect(result).toEqual({ screen: 'ItemDetail', params: { itemId: 'item_456' } });
  });

  it('resolves SupportTicketDetail route with ticketId', () => {
    const result = resolveNotificationRoute({ screen: 'SupportTicketDetail', params: { ticketId: 'tkt_789' } });
    expect(result).toEqual({ screen: 'SupportTicketDetail', params: { ticketId: 'tkt_789' } });
  });

  it('resolves Wallet route without params', () => {
    const result = resolveNotificationRoute({ screen: 'Wallet' });
    expect(result).toEqual({ screen: 'Wallet' });
  });

  it('resolves BalanceHistory route without params', () => {
    const result = resolveNotificationRoute({ screen: 'BalanceHistory' });
    expect(result).toEqual({ screen: 'BalanceHistory' });
  });

  it('resolves NotificationsList route without params', () => {
    const result = resolveNotificationRoute({ screen: 'NotificationsList' });
    expect(result).toEqual({ screen: 'NotificationsList' });
  });

  it('resolves UserProfile route with userId', () => {
    const result = resolveNotificationRoute({ screen: 'UserProfile', params: { userId: 'usr_abc' } });
    expect(result).toEqual({ screen: 'UserProfile', params: { userId: 'usr_abc' } });
  });

  it('resolves Chat route with conversationId and partnerUserId', () => {
    const result = resolveNotificationRoute({ screen: 'Chat', params: { conversationId: 'conv_1', partnerUserId: 'usr_2' } });
    expect(result).toEqual({ screen: 'Chat', params: { conversationId: 'conv_1', partnerUserId: 'usr_2' } });
  });

  it('resolves Chat route with conversationId only', () => {
    const result = resolveNotificationRoute({ screen: 'Chat', params: { conversationId: 'conv_1' } });
    expect(result).toEqual({ screen: 'Chat', params: { conversationId: 'conv_1', partnerUserId: undefined } });
  });

  it('resolves AuctionDetail route with auctionId', () => {
    const result = resolveNotificationRoute({ screen: 'AuctionDetail', params: { auctionId: 'auc_123' } });
    expect(result).toEqual({ screen: 'AuctionDetail', params: { auctionId: 'auc_123', openBidSheet: false, initialBidAmount: undefined } });
  });

  it('resolves Browse route for saved-search match notifications', () => {
    const result = resolveNotificationRoute({
      screen: 'Browse',
      params: { categoryId: 'search', searchQuery: 'nike jordan', title: 'Search: "nike jordan"' },
    });
    expect(result).toEqual({
      screen: 'Browse',
      params: { categoryId: 'search', searchQuery: 'nike jordan', title: 'Search: "nike jordan"' },
    });
  });

  it('drops a Browse route missing required params', () => {
    const result = resolveNotificationRoute({ screen: 'Browse', params: { categoryId: 'search' } });
    expect(result).toBeNull();
  });

  it('resolves AuctionHome as valid screen', () => {
    const result = resolveNotificationRoute({ screen: 'AuctionHome' });
    expect(result).toEqual({ screen: 'AuctionHome' });
  });

  it('resolves MyBids as valid screen', () => {
    const result = resolveNotificationRoute({ screen: 'MyBids' });
    expect(result).toEqual({ screen: 'MyBids' });
  });

  it('falls back to payload orderId when route is null', () => {
    const result = resolveNotificationRoute(null, { orderId: 'ord_fallback' });
    expect(result).toEqual({ screen: 'OrderDetail', params: { orderId: 'ord_fallback' } });
  });

  it('falls back to payload listingId when route is null', () => {
    const result = resolveNotificationRoute(null, { listingId: 'list_fb' });
    expect(result).toEqual({ screen: 'ItemDetail', params: { itemId: 'list_fb' } });
  });

  it('falls back to payload ticketId when route is null', () => {
    const result = resolveNotificationRoute(null, { ticketId: 'tkt_fb' });
    expect(result).toEqual({ screen: 'SupportTicketDetail', params: { ticketId: 'tkt_fb' } });
  });

  it('falls back to payload auctionId when route is null', () => {
    const result = resolveNotificationRoute(null, { auctionId: 'auc_fb' });
    expect(result).toEqual({ screen: 'AuctionDetail', params: { auctionId: 'auc_fb', openBidSheet: false, initialBidAmount: undefined } });
  });

  it('returns null when no route or payload identifiers', () => {
    const result = resolveNotificationRoute(null, { foo: 'bar' });
    expect(result).toBeNull();
  });

  it('returns null when route screen is unknown', () => {
    const result = resolveNotificationRoute({ screen: 'NonExistentScreen' });
    expect(result).toBeNull();
  });

  it('returns null when route screen is valid but missing required params', () => {
    const result = resolveNotificationRoute({ screen: 'OrderDetail' });
    expect(result).toBeNull();
  });

  it('returns null when AuctionDetail route is missing auctionId', () => {
    const result = resolveNotificationRoute({ screen: 'AuctionDetail' });
    expect(result).toBeNull();
  });

  it('passes openBidSheet and initialBidAmount from route params for outbid notifications', () => {
    const result = resolveNotificationRoute({
      screen: 'AuctionDetail',
      params: { auctionId: 'auc_1', openBidSheet: true, initialBidAmount: 155.00 },
    });
    expect(result).toEqual({
      screen: 'AuctionDetail',
      params: { auctionId: 'auc_1', openBidSheet: true, initialBidAmount: 155.00 },
    });
  });

  it('passes openBidSheet and initialBidAmount from payload for outbid notifications', () => {
    const result = resolveNotificationRoute(null, {
      auctionId: 'auc_2',
      openBidSheet: true,
      minimumNextBidGbp: 150.00,
    });
    expect(result).toEqual({
      screen: 'AuctionDetail',
      params: { auctionId: 'auc_2', openBidSheet: true, initialBidAmount: 150.00 },
    });
  });

  it('resolves VerificationResponse when payload carries a string demandId (BIGSERIAL)', () => {
    // coown_verification_demanded/responded payloads persist demand.id —
    // an int8 column surfaced as a string by node-pg. It must still reach
    // the seller's response form, not degrade to AssetDetail.
    const result = resolveNotificationRoute(null, { assetId: 'ast_1', demandId: '7' });
    expect(result).toEqual({ screen: 'VerificationResponse', params: { assetId: 'ast_1', demandId: 7 } });
  });

  it('resolves VerificationResponse when payload carries a numeric demandId', () => {
    const result = resolveNotificationRoute(null, { assetId: 'ast_1', demandId: 7 });
    expect(result).toEqual({ screen: 'VerificationResponse', params: { assetId: 'ast_1', demandId: 7 } });
  });

  it('falls back to AssetDetail when demandId is absent or malformed', () => {
    expect(resolveNotificationRoute(null, { assetId: 'ast_1' })).toEqual({
      screen: 'AssetDetail',
      params: { assetId: 'ast_1' },
    });
    expect(resolveNotificationRoute(null, { assetId: 'ast_1', demandId: 'abc' })).toEqual({
      screen: 'AssetDetail',
      params: { assetId: 'ast_1' },
    });
  });

  it('returns null when all inputs are null/undefined', () => {
    const result = resolveNotificationRoute(null, null);
    expect(result).toBeNull();
  });

  // Offer lifecycle events deep-link to the Offers list with the segment
  // that contains the row for the recipient (authorship-keyed on the
  // backend drain). The chat-thread case keeps Chat — the drain only
  // emits Offers when the offer has no conversation.
  it('resolves the Offers route with listingId and segment', () => {
    const result = resolveNotificationRoute({
      screen: 'Offers',
      params: { listingId: 'lst_1', segment: 'received' },
    });
    expect(result).toEqual({
      screen: 'Offers',
      params: { listingId: 'lst_1', segment: 'received' },
    });
  });

  it('resolves the unscoped Offers route', () => {
    const result = resolveNotificationRoute({ screen: 'Offers', params: {} });
    expect(result).toEqual({ screen: 'Offers', params: { listingId: undefined, segment: undefined } });
  });

  it('drops a malformed Offers segment instead of letting it pick the tab', () => {
    const result = resolveNotificationRoute({
      screen: 'Offers',
      params: { listingId: 'lst_1', segment: 'bogus' },
    });
    expect(result).toEqual({
      screen: 'Offers',
      params: { listingId: 'lst_1', segment: undefined },
    });
  });
});

describe('extractRouteFromPushData', () => {
  it('extracts route from push data with route object', () => {
    const data = { route: { screen: 'OrderDetail', params: { orderId: 'ord_1' } } };
    const result = extractRouteFromPushData(data);
    expect(result).toEqual({ screen: 'OrderDetail', params: { orderId: 'ord_1' } });
  });

  it('falls back to payload fields when no route object', () => {
    const data = { orderId: 'ord_2' };
    const result = extractRouteFromPushData(data);
    expect(result).toEqual({ screen: 'OrderDetail', params: { orderId: 'ord_2' } });
  });

  it('returns null when data is null', () => {
    const result = extractRouteFromPushData(null);
    expect(result).toBeNull();
  });

  it('returns null when data is undefined', () => {
    const result = extractRouteFromPushData(undefined);
    expect(result).toBeNull();
  });

  it('returns null when data is empty', () => {
    const result = extractRouteFromPushData({});
    expect(result).toBeNull();
  });
});
