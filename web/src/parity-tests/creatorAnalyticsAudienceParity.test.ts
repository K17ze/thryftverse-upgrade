/**
 * creatorAnalyticsAudienceParity.test.ts — Item A: the audience dimension,
 * the dead tab slot the web UI already promised (native commit 4d47a3bd).
 * Before this wave the web summary contract carried NO audience field and
 * the hero rendered SUPPRESSED_DIMENSION_LABELS.audience as a permanent
 * callout — a dimension the backend serves, suppressed forever client-side.
 *
 * Pinned here:
 *   1. The wire contract: AudienceSplit's five aggregate counts (no
 *      identity value) and the nullable `audience` on the summary —
 *      source-scanned against the native service and the backend route.
 *   2. The mutual-exclusion contract: audience-or-callout, never both,
 *      never neither — the native screen's ternary and the web hero's.
 *   3. The suppression floors the backend enforces (views < 5, followers
 *      < 5) — the callout's reason, stated once, server-side.
 *   4. The denominator honesty rule: the "of N" figure is the split's own
 *      classified total, never the headline views.
 *   5. Behaviorally: the summary fetch carries the audience block (or its
 *      absence + the suppressed entry) through to the caller untouched.
 *
 * Recorded decision — attribution + category benchmark NOT ported: on the
 * native those live on the SELLER analytics surface (commerceApi stats /
 * backend routes/sellers.ts), not on the creator summary this item ports.
 * The web has no seller-analytics sub-surface consuming trafficBySource or
 * the benchmark (verified: zero references in web/src), so building new
 * web surfaces for them is out of scope — the audience dimension is the
 * only summary field 4d47a3bd added to the creator contract.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
  ApiRequestError: class ApiRequestError extends Error {},
}));

import { fetchAnalyticsSummary } from '@/lib/api/services/creatorAnalytics';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const NATIVE_SERVICE = read('../../../frontend/src/services/creatorAnalyticsApi.ts');
const NATIVE_SCREEN = read('../../../frontend/src/screens/CreatorAnalyticsDashboardScreen.tsx');
const NATIVE_AUDIENCE = read('../../../frontend/src/components/creatoranalytics/CreatorAnalyticsAudience.tsx');
const NATIVE_I18N = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../frontend/src/i18n/locales/en.json', import.meta.url)), 'utf-8'),
);
const BACKEND_ROUTE = read('../../../backend/api/src/routes/creatorAnalytics.ts');
const WEB_SERVICE = read('../lib/api/services/creatorAnalytics.ts');
const WEB_HERO = read('../components/creatorAnalytics/CreatorAnalyticsHero.tsx');
const WEB_AUDIENCE = read('../components/creatorAnalytics/CreatorAnalyticsAudience.tsx');

describe('the wire contract is the native contract', () => {
  it('both services declare AudienceSplit with the same five aggregate counts', () => {
    for (const source of [NATIVE_SERVICE, WEB_SERVICE]) {
      expect(source).toMatch(/export interface AudienceSplit/);
      expect(source).toMatch(/followerViews: number/);
      expect(source).toMatch(/nonFollowerViews: number/);
      expect(source).toMatch(/followerEngagement: number/);
      expect(source).toMatch(/nonFollowerEngagement: number/);
      expect(source).toMatch(/followerCount: number/);
    }
  });

  it('the summary carries a nullable audience beside suppressedDimensions', () => {
    for (const source of [NATIVE_SERVICE, WEB_SERVICE]) {
      expect(source).toMatch(/audience\?: AudienceSplit \| null/);
      expect(source).toMatch(/suppressedDimensions: SuppressedDimension\[\]/);
    }
  });

  it('the backend emits the split and the mutually-exclusive suppression entry', () => {
    expect(BACKEND_ROUTE).toMatch(/export const AUDIENCE_MIN_VIEWS = 5/);
    expect(BACKEND_ROUTE).toMatch(/export const AUDIENCE_MIN_FOLLOWERS = 5/);
    expect(BACKEND_ROUTE).toMatch(/audience: audienceProjection\.audience/);
    expect(BACKEND_ROUTE).toMatch(
      /suppressedDimensions: audienceProjection\.suppressed\s*\?\s*\[\{ dimension: 'audience', reason: 'insufficient_data' \}\]\s*:\s*\[\]/,
    );
  });
});

describe('audience-or-callout — mutually exclusive, never both, never neither', () => {
  it('the native screen and the web hero render the same ternary shape', () => {
    // Native: audience ? <Audience/> : suppressed.length > 0 ? <callout/> : null
    expect(NATIVE_SCREEN).toMatch(/currentSummary\.audience \? \(/);
    expect(NATIVE_SCREEN).toMatch(/CreatorAnalyticsAudience audience=\{currentSummary\.audience\}/);
    // Web: summary.audience ? <Audience/> : suppressed.length > 0 ? <callout/> : null
    expect(WEB_HERO).toMatch(/summary\.audience \? \(/);
    expect(WEB_HERO).toMatch(/<CreatorAnalyticsAudience audience=\{summary\.audience\} \/>/);
    expect(WEB_HERO).toMatch(/: summary\.suppressedDimensions\.length > 0 \? \(/);
  });

  it('the callout is no longer an unconditional dead slot', () => {
    // The old web hero rendered the suppressed callout whenever the array
    // was non-empty — with no split ever rendered. The callout now sits
    // in the else-branch of the audience check.
    expect(WEB_HERO).not.toMatch(/\{summary\.suppressedDimensions\.length > 0 \? \(\s*<div/);
  });

  it('the audience block renders nothing on a null split and states its own denominator', () => {
    expect(NATIVE_AUDIENCE).toMatch(/if \(!audience\) return null/);
    expect(WEB_AUDIENCE).toMatch(/if \(!audience\) return null/);
    // Denominator honesty: classified total, never the headline views.
    expect(NATIVE_AUDIENCE).toMatch(/audience\.followerViews \+ audience\.nonFollowerViews/);
    expect(WEB_AUDIENCE).toMatch(/audience\.followerViews \+ audience\.nonFollowerViews/);
    expect(WEB_AUDIENCE).toMatch(/audience\.followerEngagement \+ audience\.nonFollowerEngagement/);
  });

  it('the native copy the web split mirrors exists (followers / views split)', () => {
    const audience = NATIVE_I18N?.analytics?.creator?.audience;
    expect(audience?.followers).toBe('Followers');
    expect(audience?.viewsSplit).toBe('{{followers}} of {{total}} views');
  });
});

describe('the summary fetch carries the block through', () => {
  it('a served split reaches the caller untouched', async () => {
    const audience = {
      followerViews: 120,
      nonFollowerViews: 80,
      followerEngagement: 30,
      nonFollowerEngagement: 12,
      followerCount: 42,
    };
    transport.fetchJson.mockResolvedValueOnce({
      metricVersion: 'v2',
      timezone: 'UTC',
      generatedAt: '2026-12-18T00:00:00Z',
      watermark: '2026-12-18T00:00:00Z',
      completeness: 'complete',
      range: { start: '2026-11-19', endExclusive: '2026-12-19' },
      comparisonRange: { start: '2026-10-20', endExclusive: '2026-11-19' },
      summary: {},
      suppressedDimensions: [],
      audience,
    });
    const summary = await fetchAnalyticsSummary({ period: '30d' });
    expect(transport.fetchJson.mock.calls[0][0]).toBe('/creator/analytics/summary?period=30d');
    expect(summary.audience).toEqual(audience);
    expect(summary.suppressedDimensions).toEqual([]);
  });

  it('the suppressed case arrives as null audience + the audience entry — the callout inputs', async () => {
    transport.fetchJson.mockResolvedValueOnce({
      suppressedDimensions: [{ dimension: 'audience', reason: 'insufficient_data' }],
      audience: null,
    });
    const summary = await fetchAnalyticsSummary();
    expect(summary.audience).toBeNull();
    expect(summary.suppressedDimensions).toEqual([
      { dimension: 'audience', reason: 'insufficient_data' },
    ]);
  });
});