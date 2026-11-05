import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));
const stripeApi = vi.hoisted(() => ({ loadStripe: vi.fn() }));
const pushLifecycle = vi.hoisted(() => ({ deactivateBrowserPushDevice: vi.fn() }));
const paymentStatus = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@/lib/api/http', () => ({ fetchJson: transport.fetchJson, ApiRequestError: class ApiRequestError extends Error { constructor(message: string, readonly status: number) { super(message); } } }));
vi.mock('@stripe/stripe-js', () => ({ loadStripe: stripeApi.loadStripe }));
vi.mock('@/lib/api/services/checkout', () => ({ createStripeOrderIntent: vi.fn() }));
vi.mock('@/lib/api/services/commerce', () => ({ getPaymentIntentStatus: paymentStatus.get }));
vi.mock('@/lib/api/services/notifications', () => ({ deactivateBrowserPushDevice: pushLifecycle.deactivateBrowserPushDevice }));

import { createStripeOrderIntent } from '@/lib/api/services/checkout';
import { confirmOrderPaymentInBrowser } from '@/lib/commerce/payments';
import { checkoutPaymentReturnUrl, waitForPaymentSettlement } from '@/lib/commerce/payments';
import { clearUnresolvedConvertAttempt, loadUnresolvedConvertAttempt, saveUnresolvedConvertAttempt } from '@/components/wallet/convertAttemptStorage';
import { lookupConvertAttempt } from '@/lib/api/services/payouts';
import { saveChatOutbox, readChatOutbox, removeChatOutbox } from '@/components/inbox/panel/chatOutbox';
import { requestConversationHandoff } from '@/lib/api/services/support';
import { deleteMyAccount } from '@/lib/api/services/users';
import { exportRequestIdForOwner } from '@/components/settings/data/exportRequestOwner';
import { unregisterBrowserPushForOwner } from '@/lib/api/services/browserPushLifecycle';
import { ApiRequestError } from '@/lib/api/http';
import { clearPendingTopupReturn, loadPendingTopupReturn, savePendingTopupReturn, walletTopupReturnUrl } from '@/components/wallet/topupReturnRecovery';
import { buyerMayChangeReturnEvidence, buyerMayWithdrawReturn } from '@/components/orders/return/returnCaseEligibility';
import { sendChatMessage } from '@/lib/api/services/chat';
import transferCorpus from '../../../packages/contracts/transfers.responses.json';
import { parseBeneficiaryPayload, parseCreateTransferResponse, parseFxDomainErrorResponse, parseTransferPayload, parseTransfersResponse } from '../../../packages/contracts/transfers';

const memoryStorage = () => {
  const rows = new Map<string, string>();
  return {
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => { rows.set(key, value); },
    removeItem: (key: string) => { rows.delete(key); },
  };
};

afterEach(() => {
  if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase('thryftverse-chat-outbox-v1');
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('browser parity service behavior', () => {
  it('consumes the shared beneficiary and transfer response corpus without coercing money', () => {
    const corpus = transferCorpus;
    expect(parseBeneficiaryPayload(corpus.activeBeneficiary).createdAt).toBeNull();
    const created = parseCreateTransferResponse({ ...corpus.createResponse, transfer: corpus.pendingTransfer });
    expect(created.replayed).toBe(true);
    expect(created.transfer.sourceAmountMinor).toBe('9007199254740993123');
    const listed = parseTransfersResponse({ ...corpus.listResponse, transfers: [corpus.pendingTransfer, corpus.completedTransfer, corpus.failedTransfer] });
    expect(listed.transfers.map((item) => item.state)).toEqual(['AWAITING_FUNDS', 'COMPLETED', 'FAILED']);
    expect(() => parseTransferPayload(corpus.invalidTransferNumber)).toThrow(/minor units/);
    expect(parseFxDomainErrorResponse(corpus.transferDomainError).code).toBe('FX_QUOTE_EXPIRED');
  });

  it('keeps a chat outbox key unresolved unless the API echoes that exact client message id', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true, message: { id: 'server-message-1', senderType: 'user', senderUserId: 'owner-a', body: 'hello', metadata: {}, createdAt: '2026-10-30T00:00:00.000Z', clientMessageId: 'different-key' } });
    await expect(sendChatMessage('conversation-a', { text: 'hello', clientMessageId: 'immutable-key' }, 'owner-a')).rejects.toThrow('did not confirm this message idempotency key');
    transport.fetchJson.mockResolvedValueOnce({ ok: true, message: { id: 'server-message-1', senderType: 'user', senderUserId: 'owner-a', body: 'hello', metadata: {}, createdAt: '2026-10-30T00:00:00.000Z', clientMessageId: 'immutable-key' } });
    await expect(sendChatMessage('conversation-a', { text: 'hello', clientMessageId: 'immutable-key' }, 'owner-a')).resolves.toMatchObject({ id: 'server-message-1', clientMessageId: 'immutable-key' });
  });

  it('confirms an authenticated card intent through Stripe.js and rejects an incomplete SCA result', async () => {
    vi.mocked(createStripeOrderIntent).mockResolvedValue({ publishableKey: 'pk_test', paymentIntentClientSecret: 'pi_secret' } as never);
    const confirmCardPayment = vi.fn().mockResolvedValue({ paymentIntent: { status: 'succeeded' } });
    stripeApi.loadStripe.mockResolvedValue({ confirmCardPayment });
    vi.stubGlobal('window', { location: { href: 'https://app.test/checkout?return=1' } });

    await expect(confirmOrderPaymentInBrowser('order-42')).resolves.toBeUndefined();
    expect(confirmCardPayment).toHaveBeenCalledWith('pi_secret', { return_url: 'https://app.test/checkout?return=1&payment_return_order_id=order-42' });

    confirmCardPayment.mockResolvedValueOnce({ paymentIntent: { status: 'requires_action' } });
    await expect(confirmOrderPaymentInBrowser('order-42')).rejects.toThrow('requires_action');
    confirmCardPayment.mockResolvedValueOnce({ error: { message: 'Authentication cancelled' } });
    await expect(confirmOrderPaymentInBrowser('order-42')).rejects.toThrow('Authentication cancelled');
  });

  it('keeps payment return identity tied to the existing order and never turns the provider result into server settlement', () => {
    expect(checkoutPaymentReturnUrl('order/42', 'https://app.test/checkout?return=1')).toBe('https://app.test/checkout?return=1&payment_return_order_id=order%2F42');
  });

  it('keeps checkout pending when Stripe accepts but the authoritative server intent is still processing', async () => {
    vi.mocked(createStripeOrderIntent).mockResolvedValue({ publishableKey: 'pk_test', paymentIntentClientSecret: 'pi_secret' } as never);
    stripeApi.loadStripe.mockResolvedValue({ confirmCardPayment: vi.fn().mockResolvedValue({ paymentIntent: { status: 'succeeded' } }) });
    vi.stubGlobal('window', { location: { href: 'https://app.test/checkout' } });
    await confirmOrderPaymentInBrowser('order-42');
    paymentStatus.get.mockResolvedValue({ status: 'processing' });
    vi.useFakeTimers();
    try {
      const settlement = waitForPaymentSettlement('pi_server-check');
      await vi.runAllTimersAsync();
      await expect(settlement).resolves.toBe('pending');
      expect(paymentStatus.get).toHaveBeenCalledWith('pi_server-check');
    } finally { vi.useRealTimers(); }
  });

  it('restores an unresolved conversion under its owner and checks that exact immutable key', async () => {
    const storage = memoryStorage();
    const attempt = { key: 'convert-exact-123', direction: 'ize_to_gbp' as const, amount: 12.5, currency: 'GBP', status: 'unresolved' as const };
    saveUnresolvedConvertAttempt(storage, 'owner-a', attempt);
    expect(loadUnresolvedConvertAttempt(storage, 'owner-a')).toEqual(attempt);
    expect(loadUnresolvedConvertAttempt(storage, 'owner-b')).toBeNull();

    transport.fetchJson.mockResolvedValue({ ok: true, status: 'acknowledged', conversion: { izeAmount: 12.5 } });
    await expect(lookupConvertAttempt('owner-a', attempt.key)).resolves.toMatchObject({ status: 'acknowledged' });
    expect(transport.fetchJson).toHaveBeenCalledWith('/wallet/1ze/owner-a/conversions/lookup-by-key/convert-exact-123');
    transport.fetchJson.mockResolvedValueOnce({ ok: true, status: 'processing' });
    await expect(lookupConvertAttempt('owner-a', attempt.key)).resolves.toEqual({ status: 'processing' });
    transport.fetchJson.mockRejectedValueOnce(new ApiRequestError('not found', 404));
    await expect(lookupConvertAttempt('owner-a', attempt.key)).resolves.toEqual({ status: 'retry_original' });
    expect(loadUnresolvedConvertAttempt(storage, 'owner-a')).toEqual(attempt);
    transport.fetchJson.mockRejectedValueOnce(new ApiRequestError('server error', 500));
    await expect(lookupConvertAttempt('owner-a', attempt.key)).resolves.toEqual({ status: 'processing' });
    clearUnresolvedConvertAttempt(storage, 'owner-a');
    expect(loadUnresolvedConvertAttempt(storage, 'owner-a')).toBeNull();
  });

  it('persists pending messages by owner/conversation/client id and removes the exact replay', async () => {
    const record = { ownerId: 'owner-a', conversationId: 'conv-a', clientMessageId: 'client-immutable-1', createdAt: '2026-10-30T00:00:00.000Z', state: 'failed' as const, input: { conversationId: 'conv-a', body: 'retry me', clientMessageId: 'client-immutable-1' } as never };
    await saveChatOutbox(record);
    await saveChatOutbox({ ...record, state: 'sending' });
    expect(await readChatOutbox('owner-a', 'conv-a')).toMatchObject([{ clientMessageId: record.clientMessageId, state: 'sending' }]);
    expect(await readChatOutbox('owner-b', 'conv-a')).toEqual([]);
    expect(await readChatOutbox('owner-a', 'conv-b')).toEqual([]);
    const second = { ...record, clientMessageId: 'client-immutable-2', input: { conversationId: 'conv-a', body: 'retry me', clientMessageId: 'client-immutable-2' } as never };
    await saveChatOutbox(second);
    await removeChatOutbox('owner-a', 'conv-a', record.clientMessageId);
    expect(await readChatOutbox('owner-a', 'conv-a')).toMatchObject([{ clientMessageId: second.clientMessageId }]);
  });

  it('fails a live send before network mutation when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(saveChatOutbox({ ownerId: 'owner-a', conversationId: 'conv-a', clientMessageId: 'immutable', createdAt: 'now', state: 'sending', input: {} as never })).rejects.toThrow('Durable message retry storage is unavailable');
  });

  it('sends a real conversation handoff command with its reason', async () => {
    transport.fetchJson.mockResolvedValue({ ok: true, handoff: { id: 'handoff-7' } });
    await requestConversationHandoff('conversation-5', 'Customer requested a specialist.');
    expect(transport.fetchJson).toHaveBeenCalledWith('/support/conversations/conversation-5/handoff', expect.objectContaining({ method: 'POST', body: JSON.stringify({ reason: 'Customer requested a specialist.' }) }), { maxRetries: 0 });
  });

  it('includes provider identity proof in the authoritative account deletion request', async () => {
    transport.fetchJson.mockResolvedValue({ ok: true, requestId: 'delete-9' });
    await deleteMyAccount({ confirmPhrase: 'DELETE', oauth: { provider: 'google', identityToken: 'verified-google-id-token' } });
    expect(transport.fetchJson).toHaveBeenCalledWith('/users/me', expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ confirmPhrase: 'DELETE', reason: undefined, password: undefined, totpCode: undefined, oauth: { provider: 'google', identityToken: 'verified-google-id-token' } }) }));
  });

  it('does not expose an export request ID across owner changes', () => {
    const request = { ownerId: 'owner-a', requestId: 'export-private-a' };
    expect(exportRequestIdForOwner(request, 'owner-a')).toBe('export-private-a');
    expect(exportRequestIdForOwner(request, 'owner-b')).toBeNull();
    expect(exportRequestIdForOwner(request, undefined)).toBeNull();
  });

  it('recovers only the exact wallet top-up attempt for the same owner after a browser return', () => {
    const storage = memoryStorage();
    savePendingTopupReturn(storage, 'owner-a', 'pi_immutable_42');
    expect(loadPendingTopupReturn(storage, 'owner-a')).toEqual({ ownerId: 'owner-a', intentId: 'pi_immutable_42' });
    expect(loadPendingTopupReturn(storage, 'owner-b')).toBeNull();
    expect(walletTopupReturnUrl('https://app.test', 'pi_immutable_42')).toBe('https://app.test/wallet?topup_return=pi_immutable_42');
    clearPendingTopupReturn(storage, 'owner-a', 'different-intent');
    expect(loadPendingTopupReturn(storage, 'owner-a')?.intentId).toBe('pi_immutable_42');
    clearPendingTopupReturn(storage, 'owner-a', 'pi_immutable_42');
    expect(loadPendingTopupReturn(storage, 'owner-a')).toBeNull();
  });

  it('offers return mutations only in server-eligible statuses', () => {
    expect(['requested', 'evidence_review'].every((status) => buyerMayChangeReturnEvidence(status as never))).toBe(true);
    expect(['approved', 'rejected', 'closed', 'refunded'].every((status) => !buyerMayChangeReturnEvidence(status as never))).toBe(true);
    expect(['requested', 'evidence_review', 'approved'].every((status) => buyerMayWithdrawReturn(status as never))).toBe(true);
    expect(['rejected', 'closed', 'refunded'].every((status) => !buyerMayWithdrawReturn(status as never))).toBe(true);
  });

  it('unsubscribes locally on logout even if authenticated server revocation fails', async () => {
    const storage = memoryStorage();
    storage.setItem('webpush-device-id:v1:owner-a', '91');
    const unsubscribe = vi.fn().mockResolvedValue(true);
    pushLifecycle.deactivateBrowserPushDevice.mockRejectedValue(new Error('session expired'));
    vi.stubGlobal('window', { localStorage: storage });
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: vi.fn().mockResolvedValue({ pushManager: { getSubscription: vi.fn().mockResolvedValue({ unsubscribe }) } }) } });
    await unregisterBrowserPushForOwner('owner-a');
    expect(pushLifecycle.deactivateBrowserPushDevice).toHaveBeenCalledWith(91);
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(storage.getItem('webpush-device-id:v1:owner-a')).toBeNull();
  });
});
