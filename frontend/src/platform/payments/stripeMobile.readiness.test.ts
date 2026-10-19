import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({ initStripe: vi.fn() }));
vi.mock('@stripe/stripe-react-native', () => ({ initStripe: sdk.initStripe }));
vi.mock('expo-linking', () => ({ createURL: (path: string) => `thryftverse://${path}` }));
vi.mock('expo-constants', () => ({ default: { appOwnership: 'standalone' } }));

beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); });

describe('native Stripe readiness', () => {
  it('notifies capability probes only after native initialization finishes', async () => {
    let finish!: () => void;
    sdk.initStripe.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const stripe = await import('./stripeMobile');
    const listener = vi.fn();
    const unsubscribe = stripe.subscribeStripeMobileReady(listener);
    const initialization = stripe.configureStripeMobile('pk_test_fixture');
    expect(stripe.isStripeMobileReady()).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    finish();
    await initialization;
    expect(stripe.isStripeMobileReady()).toBe(true);
    expect(listener).toHaveBeenCalledOnce();
    await stripe.configureStripeMobile('pk_test_fixture');
    expect(sdk.initStripe).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it('stays unavailable if native initialization rejects', async () => {
    sdk.initStripe.mockRejectedValueOnce(new Error('native setup failed'));
    const stripe = await import('./stripeMobile');
    const listener = vi.fn();
    const unsubscribe = stripe.subscribeStripeMobileReady(listener);
    await expect(stripe.configureStripeMobile('pk_test_fixture')).rejects.toThrow('native setup failed');
    expect(stripe.isStripeMobileReady()).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });
});
