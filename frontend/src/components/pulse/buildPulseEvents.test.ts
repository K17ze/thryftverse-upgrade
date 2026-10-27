import { describe, it, expect } from 'vitest';
import { buildPulseEvents, type PulseCopy, type PulseListingInput, type PulseAuctionInput } from './buildPulseEvents';

const copy: PulseCopy = {
  auctionSubtitle: (bid) => `bid:${bid}`,
  auctionMeta: (ends) => `ends:${ends}`,
  freshDropTitle: () => 'New listing',
  freshDropSubtitle: () => 'Thryftverse',
  freshDropMeta: (l) => `price:${l.price}`,
  priceDropTitle: () => 'item',
  priceDropSubtitle: () => 'Thryftverse',
  priceDropMeta: (_l, pct) => `-${pct}%` };

const NOW = Date.parse('2026-10-25T12:00:00Z');

const listing: PulseListingInput = {
  id: 'l1',
  title: 'Jacket',
  brand: 'Carhartt',
  price: 40,
  createdAt: '2026-10-25T08:00:00Z',
  images: ['img://jacket'] };

const liveAuction: PulseAuctionInput = {
  id: 'a1',
  listingId: 'l9',
  title: 'Live auction',
  image: 'img://a1',
  currentBid: 55,
  startsAt: '2026-10-25T10:00:00Z',
  endsAt: '2026-10-25T14:00:00Z' };

describe('buildPulseEvents', () => {
  it('emits only auctions that are actually live', () => {
    const events = buildPulseEvents([], [
      liveAuction,
      { ...liveAuction, id: 'future', startsAt: '2026-10-26T00:00:00Z', endsAt: '2026-10-26T06:00:00Z' },
      { ...liveAuction, id: 'past', startsAt: '2026-10-24T00:00:00Z', endsAt: '2026-10-24T06:00:00Z' },
    ], NOW, copy);
    expect(events.map((e) => e.id)).toEqual(['auction_a1']);
  });

  it('emits fresh drops newest-first, capped at 10', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ ...listing, id: `l${i}`, createdAt: `2026-10-2${i % 4}T0${i % 10}:00:00Z` }));
    const events = buildPulseEvents(many, [], NOW, copy);
    const drops = events.filter((e) => e.type === 'fresh_drop');
    expect(drops).toHaveLength(10);
    const parsed = drops.map((e) => e.timestamp);
    expect(parsed).toEqual([...parsed].sort((a, b) => b - a));
  });

  it('emits a price_drop only when originalPrice really exceeds price', () => {
    const events = buildPulseEvents([
      { ...listing, id: 'pd', originalPrice: 80, price: 40 },
      { ...listing, id: 'notpd', originalPrice: 30, price: 40 },
      { ...listing, id: 'equal', originalPrice: 40, price: 40 },
    ], [], NOW, copy);
    const drops = events.filter((e) => e.type === 'price_drop');
    expect(drops.map((e) => e.id)).toEqual(['drop_pd_price']);
    expect(drops[0].meta).toBe('-50%');
  });

  it('carries media provenance (blurhash/lqip/focal/derivatives) onto events', () => {
    const withMedia: PulseListingInput = {
      ...listing,
      media: [{ uri: 'm://1', blurhash: 'BH', lqip: 'lq', focalPoint: { x: 0.5, y: 0.4 }, derivatives: [{ variant: 'jpeg_400', url: 'd', width: 64, height: 64, format: 'jpeg', contentType: 'image/jpeg' }] }] };
    const events = buildPulseEvents([withMedia], [], NOW, copy);
    const drop = events.find((e) => e.id === 'drop_l1')!;
    expect(drop.image).toBe('m://1');
    expect(drop.blurhash).toBe('BH');
    expect(drop.lqip).toBe('lq');
    expect(drop.focalPoint).toEqual({ x: 0.5, y: 0.4 });
    expect(drop.derivatives).toHaveLength(1);
  });

  it('prefers media.uri over images[0]', () => {
    const withMedia: PulseListingInput = { ...listing, media: [{ uri: 'm://primary' }] };
    const events = buildPulseEvents([withMedia], [], NOW, copy);
    expect(events.find((e) => e.id === 'drop_l1')!.image).toBe('m://primary');
  });

  it('produces no sold-type events — the type does not exist', () => {
    const events = buildPulseEvents([listing], [liveAuction], NOW, copy);
    expect(events.every((e) => e.type !== ('sold' as string))).toBe(true);
  });

  it('sorts the merged feed newest-first by timestamp', () => {
    const events = buildPulseEvents([listing], [liveAuction], NOW, copy);
    for (let i = 1; i < events.length; i++) {
      expect(events[i - 1].timestamp).toBeGreaterThanOrEqual(events[i].timestamp);
    }
  });
});
