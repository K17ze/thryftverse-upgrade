/**
 * replayClipsParity.test.ts — item 6 (sub-wave 3): per-lot clips on the
 * replay (commit 30f06d254). The backend has emitted clipUrl +
 * clipEgressStatus on the lot DTO since migration 353, but the web replay
 * rendered its lots as a commerce list with no clip facts — the egress
 * lifecycle had no consumer. This wave ports the native honest grammar:
 * a confirmed clip plays on the stage (chapter mode), a pending egress
 * says "Clip processing" inert, a failed one says "Clip unavailable"
 * inert — never a dead player.
 *
 * Pinned here:
 *   1. The DTO mapping is schema-guarded — an unadmitted egress status is
 *      not evidence (null), an empty URL is not a URL (null), and a
 *      pre-353 row states nothing rather than guessing 'none'.
 *   2. The playable condition is the native one — 'ended' AND a URL —
 *      and the three honest labels match the native locale copy.
 *   3. The stage renders a video only from a confirmed clip URL; the
 *      chapter escape and the lots re-read on playback retry are wired.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
  parseApiError: (_error: unknown, fallback = 'Request failed') => ({ message: fallback }),
  ApiRequestError: class ApiRequestError extends Error {},
}));

import { fetchSessionLots, lotClipEgressStatus } from '@/lib/api/services/live';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const NATIVE_CARDS = read('../../../frontend/src/components/live/SessionCards.tsx');
const NATIVE_LOCALE = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../frontend/src/i18n/locales/en.json', import.meta.url)), 'utf-8'),
) as { liveReplay?: { lots?: Record<string, string> } };

const WEB_SERVICE = read('../lib/api/services/live.ts');
const WEB_ITEMS = read('../app/live/[id]/replay/ReplayItems.tsx');
const WEB_STAGE = read('../app/live/[id]/replay/ReplayStage.tsx');
const WEB_CLIENT = read('../app/live/[id]/replay/ReplayClient.tsx');
const WEB_WORKFLOW = read('../app/live/[id]/replay/useReplayWorkflow.ts');

const lotRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'lot-1',
  sessionId: 'sess-1',
  listingId: 'lst-1',
  lotNumber: 1,
  position: 0,
  status: 'sold',
  startPriceMinor: 5000,
  reservePriceMinor: null,
  buyNowPriceMinor: null,
  minIncrementMinor: 100,
  highBidMinor: 6000,
  highBidderId: null,
  winnerId: null,
  orderId: null,
  opensAt: null,
  closesAt: null,
  extensionCount: 0,
  snapshot: { title: 'Lot one', imageUrl: null },
  ...overrides,
});

describe('lotClipEgressStatus — an unadmitted string is not evidence', () => {
  it('admits exactly the migration-353 lifecycle', () => {
    expect(lotClipEgressStatus('none')).toBe('none');
    expect(lotClipEgressStatus('recording')).toBe('recording');
    expect(lotClipEgressStatus('ended')).toBe('ended');
    expect(lotClipEgressStatus('failed')).toBe('failed');
  });

  it('everything else — including absence — is null', () => {
    expect(lotClipEgressStatus(undefined)).toBeNull();
    expect(lotClipEgressStatus(null)).toBeNull();
    expect(lotClipEgressStatus('complete')).toBeNull();
    expect(lotClipEgressStatus(42)).toBeNull();
  });

  it('the native guard is the same enum', () => {
    expect(NATIVE_CARDS).toMatch(/clipEgressStatus === 'ended' && !!lot\.clipUrl/);
    expect(WEB_SERVICE).toMatch(
      /value === 'none' \|\| value === 'recording' \|\| value === 'ended' \|\| value === 'failed'/,
    );
  });
});

describe('the lot DTO carries the egress facts through the guard', () => {
  beforeEach(() => transport.fetchJson.mockReset());

  const mapped = async (overrides: Record<string, unknown>) => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true, lots: [lotRow(overrides)] });
    const [lot] = await fetchSessionLots('sess-1');
    return lot;
  };

  it('a confirmed clip maps through with its URL', async () => {
    const lot = await mapped({ clipEgressStatus: 'ended', clipUrl: 'https://cdn/clip-1.m3u8' });
    expect(lot.clipEgressStatus).toBe('ended');
    expect(lot.clipUrl).toBe('https://cdn/clip-1.m3u8');
  });

  it('pending and terminal-failure states map through', async () => {
    expect((await mapped({ clipEgressStatus: 'recording' })).clipEgressStatus).toBe('recording');
    expect((await mapped({ clipEgressStatus: 'failed' })).clipEgressStatus).toBe('failed');
  });

  it('an unadmitted status states nothing rather than guessing', async () => {
    const lot = await mapped({ clipEgressStatus: 'complete', clipUrl: 'https://cdn/x' });
    expect(lot.clipEgressStatus).toBeNull();
  });

  it('a pre-353 row states no clip facts at all', async () => {
    const lot = await mapped({});
    expect(lot.clipEgressStatus).toBeNull();
    expect(lot.clipUrl).toBeNull();
  });

  it('an empty URL is not a URL', async () => {
    const lot = await mapped({ clipEgressStatus: 'ended', clipUrl: '' });
    expect(lot.clipUrl).toBeNull();
  });
});

describe('the replay items — the honest egress grammar', () => {
  it('only a webhook-confirmed URL is playable — the native condition', () => {
    expect(WEB_ITEMS).toMatch(
      /lot\.clipEgressStatus === 'ended' && lot\.clipUrl/,
    );
    expect(NATIVE_CARDS).toMatch(/const playable = lot\.clipEgressStatus === 'ended'/);
  });

  it('the three honest labels match the native locale copy', () => {
    const lots = NATIVE_LOCALE.liveReplay?.lots ?? {};
    expect(lots.clipProcessing).toBe('Clip processing');
    expect(lots.clipFailed).toBe('Clip unavailable');
    expect(lots.playClip).toBe('Play clip');
    expect(lots.playing).toBe('Playing clip');
    expect(lots.backToFullShow).toBe('Back to full show');
    // The web surface speaks the same words.
    expect(WEB_ITEMS).toContain('Clip processing');
    expect(WEB_ITEMS).toContain('Clip unavailable');
    expect(WEB_ITEMS).toContain('Play clip');
    expect(WEB_ITEMS).toContain('Playing clip');
    expect(WEB_CLIENT).toContain('Back to full show');
  });

  it('pending and failed states are inert — never a player', () => {
    // The inert lines are plain spans; the only player path is the
    // playable branch's button.
    expect(WEB_ITEMS).toMatch(/\) : \(\s*<span className="shrink-0 text-meta text-text-muted">/);
    expect(WEB_ITEMS).not.toMatch(/<video/);
  });

  it('fixture rows carry no clip facts — fail-closed', () => {
    expect(WEB_ITEMS).toMatch(/clip: null,/);
  });
});

describe('the stage — one player, chapter mode, no dead player', () => {
  it('the video element exists only inside the confirmed-clip branch', () => {
    // The stage renders the clip <video> solely from the derived clip
    // prop (the caller's 'ended' + URL check); the full-recording path
    // stays LivePlayer's.
    expect(WEB_STAGE).toMatch(/\) : clip \? \(/);
    expect(WEB_STAGE).toMatch(/src=\{clip\.url\}/);
    expect(WEB_STAGE).toMatch(/<LivePlayer/);
  });

  it('the chapter selection is derived, never trusted', () => {
    // watchingLot resolves only a lot whose egress confirmed a playable
    // clip — a stale selection or an unadmitted state falls back to the
    // full recording.
    expect(WEB_WORKFLOW).toMatch(
      /lot\.clipEgressStatus === 'ended' &&\s*\n?\s*Boolean\(lot\.clipUrl\)/,
    );
  });

  it('playback retry re-reads the lots — signed clip URLs age', () => {
    expect(WEB_WORKFLOW).toMatch(
      /invalidateQueries\(\{ queryKey: \['live-lots', sessionId\] \}\)/,
    );
  });

  it('the failed lots read omits the section — the replay stays primary', () => {
    // ReplayItems returns null on an empty (or failed) read; the stage
    // and metadata never depend on the lots.
    expect(WEB_ITEMS).toMatch(/if \(items\.length === 0\) return null;/);
  });
});