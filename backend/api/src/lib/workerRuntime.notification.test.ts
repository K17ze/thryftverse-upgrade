import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  enqueue: vi.fn(),
  recordDelivery: vi.fn(),
  publishRealtime: vi.fn(),
}));

vi.mock('../db/pool.js', () => ({ db: { query: mocks.query } }));
vi.mock('./queues.js', () => ({ enqueuePushNotificationJob: mocks.enqueue }));
vi.mock('./metrics.js', () => ({ recordPushDelivery: mocks.recordDelivery }));
vi.mock('./realtime.js', () => ({ publishRealtimeEvent: mocks.publishRealtime }));
vi.mock('../config.js', () => ({ config: { alertingAdminUserIds: [] } }));
vi.mock('./redis.js', () => ({ redis: {} }));
vi.mock('./logger.js', () => ({ logger: {} }));
vi.mock('./pricingEngine.js', () => ({ resolveCountryPricingQuoteByCurrency: vi.fn() }));
vi.mock('./money.js', () => ({ assetAmountFromOneze: vi.fn(), moneyFromMajorDecimal: vi.fn() }));
vi.mock('./walletMoneyPath.js', () => ({ applyWalletLedgerDelta: vi.fn() }));

import { queueUserNotification } from './workerRuntime.js';

const existingEvent = {
  id: 'evt_existing',
  user_id: 'usr_1',
  title: 'Auction won',
  body: 'You won the auction',
  payload: { auctionId: 'auc_1' },
  event_type: 'auction_won',
  actor_user_id: null,
  route: { screen: 'AuctionDetail', params: { auctionId: 'auc_1' } },
  status: 'queued',
};

describe('queueUserNotification idempotent retry preference gate', () => {
  beforeEach(() => {
    mocks.query.mockReset();
    mocks.enqueue.mockReset().mockResolvedValue(undefined);
    mocks.recordDelivery.mockReset();
    mocks.publishRealtime.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('re-enqueues an explicitly forced critical event without consulting changed preferences', async () => {
    mocks.query
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [existingEvent] });

    await expect(queueUserNotification({
      userId: 'usr_1',
      title: 'Auction won',
      body: 'You won the auction',
      eventType: 'auction_won',
      idempotencyKey: 'auction-won:auc_1',
      forcePush: true,
    })).resolves.toBe('evt_existing');

    expect(mocks.query).toHaveBeenCalledTimes(2);
    expect(mocks.enqueue).toHaveBeenCalledWith({
      eventId: 'evt_existing',
      userId: 'usr_1',
      title: 'Auction won',
      body: 'You won the auction',
      payload: { auctionId: 'auc_1' },
      eventType: 'auction_won',
      actorUserId: null,
      route: existingEvent.route,
    });
    expect(mocks.recordDelivery).not.toHaveBeenCalled();
  });

  it('marks an ordinary retry suppressed when the persisted master pause is off', async () => {
    mocks.query
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ ...existingEvent, event_type: 'order_dispatched' }],
      })
      .mockResolvedValueOnce({
        rowCount: 2,
        rows: [
          { category: 'master', enabled: false },
          { category: 'orderUpdates', enabled: true },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] });

    await expect(queueUserNotification({
      userId: 'usr_1',
      title: 'Order dispatched',
      body: 'Your order is on its way',
      eventType: 'order_dispatched',
      idempotencyKey: 'order-dispatched:ord_1',
    })).resolves.toBe('evt_existing');

    expect(mocks.query).toHaveBeenCalledTimes(4);
    expect(mocks.query.mock.calls[2][1]).toEqual(['usr_1', ['master', 'orderUpdates']]);
    expect(mocks.query.mock.calls[3][0]).toContain("suppression_reason = $2");
    expect(mocks.query.mock.calls[3][1]).toEqual(['evt_existing', 'master_paused']);
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.recordDelivery).toHaveBeenCalledWith({ provider: 'expo', status: 'suppressed' });
  });
});
