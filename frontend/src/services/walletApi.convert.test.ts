import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ fetchJson }));

import { lookupConversionByIdempotencyKey } from './walletApi';

describe('lookupConversionByIdempotencyKey', () => {
  beforeEach(() => vi.clearAllMocks());

  it('treats a lookup 404 as processing because the original transaction may still commit', async () => {
    fetchJson.mockRejectedValue({ status: 404 });

    await expect(lookupConversionByIdempotencyKey('user/one', 'convert_original'))
      .resolves.toEqual({ status: 'processing' });
    expect(fetchJson).toHaveBeenCalledWith(
      '/wallet/1ze/user%2Fone/conversions/lookup-by-key/convert_original',
    );
  });

  it('returns the stored conversion only for an acknowledged result', async () => {
    const conversion = { izeAmount: 10, netFiatAmount: 9.8, fiatCurrency: 'GBP' };
    fetchJson.mockResolvedValue({ ok: true, status: 'acknowledged', conversion });

    await expect(lookupConversionByIdempotencyKey('user_one', 'convert_original'))
      .resolves.toEqual({ status: 'acknowledged', value: conversion });
  });
});
