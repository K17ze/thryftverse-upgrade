/**
 * bidderIdentityParity.test.ts — contract 857faa40: the raw bidder id on
 * a public bid read is owner-only (`string | null`). The privacy
 * projection nulls it for every viewer but the bidder, because a raw UUID
 * beside the masked handle resolves the bidder through the public profile
 * endpoint. These tests pin the web side of that contract:
 *
 *   1. The shared contract (packages/contracts/auctions.d.ts) marks
 *      bidderId owner-only nullable, and the web view model widens to
 *      match — a consumer that assumed `string` fails to compile against
 *      the mapper, and the pin below catches a reverted widening.
 *   2. The mapper passes the wire's null through untouched — it never
 *      backfills, masks or fabricates an id.
 *   3. Ownership resolves through the shared rule
 *      (packages/domain/auctionBidLedger `isBidRowOwnedBy`): the
 *      server-declared flag wins, a null id resolves as "not you", and a
 *      null viewer id claims nothing. BidPanel/BidHistory read through it
 *      instead of raw `===` comparisons.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mapAuctionBidActivity } from '@/lib/api/mappers';
import { isBidRowOwnedBy } from '../../../packages/domain/auctionBidLedger';

const CONTRACT_PATH = fileURLToPath(
  new URL('../../../packages/contracts/auctions.d.ts', import.meta.url),
);
const AUCTION_CONTRACT_PATH = fileURLToPath(
  new URL('../lib/contracts/auction.ts', import.meta.url),
);
const BID_PANEL_PATH = fileURLToPath(
  new URL('../components/auctions/BidPanel.tsx', import.meta.url),
);

const contractSrc = readFileSync(CONTRACT_PATH, 'utf-8');
const viewSrc = readFileSync(AUCTION_CONTRACT_PATH, 'utf-8');
const panelSrc = readFileSync(BID_PANEL_PATH, 'utf-8');

describe('contract — bidderId is owner-only string | null', () => {
  it('the shared auctions contract declares the nullable projection', () => {
    expect(contractSrc).toMatch(/bidderId: string \| null;/);
  });

  it('the web view model widens AuctionBid.bidderId to match', () => {
    expect(viewSrc).toMatch(/bidderId: string \| null;/);
  });
});

describe('mapAuctionBidActivity — null passes through', () => {
  const wire = {
    id: 42,
    bidderId: null,
    bidderUsername: 'u***',
    amountGbp: 120,
    createdAt: '2026-12-15T12:00:00.000Z',
    isAuto: false,
    retractedAt: null,
    retractedReason: null,
  };

  it('a third-party row keeps its null id and its masked handle', () => {
    const bid = mapAuctionBidActivity(wire, 'auction-1');
    expect(bid.bidderId).toBeNull();
    expect(bid.bidderName).toBe('u***');
    expect(bid.amount).toBe(120);
  });

  it('the owner row keeps its own id', () => {
    const bid = mapAuctionBidActivity({ ...wire, bidderId: 'owner-1' }, 'auction-1');
    expect(bid.bidderId).toBe('owner-1');
  });
});

describe('isBidRowOwnedBy — the shared ownership rule', () => {
  it('a null bidder id resolves as "not you" for every viewer', () => {
    expect(isBidRowOwnedBy({ bidderId: null }, 'viewer-1')).toBe(false);
    expect(isBidRowOwnedBy({ bidderId: null }, undefined)).toBe(false);
    expect(isBidRowOwnedBy({ bidderId: null }, null)).toBe(false);
  });

  it('the bare id comparison binds the owner only', () => {
    expect(isBidRowOwnedBy({ bidderId: 'v1' }, 'v1')).toBe(true);
    expect(isBidRowOwnedBy({ bidderId: 'v1' }, 'v2')).toBe(false);
  });

  it('the server-declared flag wins where the projection carries it', () => {
    expect(isBidRowOwnedBy({ isViewer: true, bidderId: null }, 'someone')).toBe(true);
  });
});

describe('consumers — no raw bidderId identity claims', () => {
  it('BidPanel resolves ownership through the shared rule', () => {
    expect(panelSrc).toMatch(/isBidRowOwnedBy\(bid, user\?\.id\)/);
    // The raw comparison that predated the contract must not return.
    expect(panelSrc).not.toMatch(/bid\.bidderId === user\?\.id/);
  });
});