/**
 * uploadPolicyContract.test.ts
 *
 * What this proves, and why it is worth a file:
 *
 * 1. `GET /uploads/policy?scope=listing` answers. It has not answered before,
 *    which is why the app has been reporting its media limits as
 *    `source: 'fallback'` - numbers pinned inside the installed build.
 * 2. The numbers the client is *told* are the numbers the server *enforces*.
 *    Both come from `maxUploadBytesForContentType`, but a shared function is
 *    still two call sites, and the failure mode of drift is a picker that
 *    accepts a file the presign then rejects. So every advertised format is
 *    put through the real `assertUploadPolicy` at its stated maximum and one
 *    byte past it.
 * 3. Listing media is image and video only. The upload allowlist genuinely
 *    contains audio and PDF types - voice messages and evidence documents are
 *    real upload kinds elsewhere in this API - and a listing picker offered
 *    them would accept files the listing contract rejects afterwards.
 * 4. A scope with no stated policy is refused rather than guessed at.
 */
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { config } from '../config.js';
import { assertUploadPolicy, maxUploadBytesForContentType } from '../lib/s3.js';
import {
  LISTING_PRODUCT_CAPS,
  LISTING_UPLOAD_SCOPES,
  listingMediaFormats,
  listingMediaPolicy,
} from '../lib/media/uploadPolicy.js';
import { registerUploadRoutes } from '../routes/uploads.js';

const IMAGE_CAP = config.s3MaxImageUploadBytes;
const VIDEO_CAP = config.s3MaxVideoUploadBytes;

function harness(): FastifyInstance {
  const app = Fastify();
  registerUploadRoutes({
    app,
    db: {
      query: () => {
        throw new Error('the upload policy endpoint must not read the database');
      },
    } as unknown as Pool,
    createApiError: (code, message) => Object.assign(new Error(message), { statusCode: 400, code }),
    resolveAuthenticatedUserId: () => 'user-1',
  });
  return app;
}

describe('listingMediaPolicy - derived from what the server already enforces', () => {
  it('states byte caps equal to the upload policy itself, not to a copy of them', () => {
    const policy = listingMediaPolicy('listing');
    expect(policy).not.toBeNull();
    expect(policy!.maxImageSizeBytes).toBe(IMAGE_CAP);
    expect(policy!.maxVideoSizeBytes).toBe(VIDEO_CAP);
    expect(policy!.maxImageSizeBytes).toBe(maxUploadBytesForContentType('image/png'));
    expect(policy!.maxVideoSizeBytes).toBe(maxUploadBytesForContentType('video/quicktime'));
  });

  it('lists the formats the upload allowlist actually accepts, as image or video', () => {
    const formats = listingMediaFormats();
    const allowed = config.s3AllowedContentTypes.filter(
      (mimeType) => mimeType.startsWith('image/') || mimeType.startsWith('video/'),
    );
    expect(formats.map((format) => format.mimeType).sort()).toEqual(allowed.slice().sort());
    for (const format of formats) {
      expect(format.kind).toBe(format.mimeType.startsWith('video/') ? 'video' : 'image');
    }
  });

  it('keeps voice and evidence upload kinds out of listing media', () => {
    const nonListing = config.s3AllowedContentTypes.filter(
      (mimeType) => !mimeType.startsWith('image/') && !mimeType.startsWith('video/'),
    );
    const advertised = listingMediaFormats().map((format) => format.mimeType);
    // Voice messages and PDFs are accepted uploads for other purposes; if this
    // environment does not list any, the assertion below is vacuous and the
    // filter above is what still guarantees the outcome.
    expect(nonListing.length).toBeGreaterThan(0);
    for (const mimeType of nonListing) {
      expect(advertised).not.toContain(mimeType);
    }
  });

  it('refuses to invent a policy for a scope nobody has stated one for', () => {
    for (const scope of ['avatar', 'covers', 'posters', 'looks', 'voice', '']) {
      expect(listingMediaPolicy(scope)).toBeNull();
    }
    expect(listingMediaPolicy('LISTING')).not.toBeNull();
  });

  it('holds the product caps the app has been enforcing client-side, unchanged', () => {
    const policy = listingMediaPolicy('listing')!;
    expect(policy.maxCount).toBe(LISTING_PRODUCT_CAPS.maxCount);
    expect(policy.recommendedPhotoCount).toBe(LISTING_PRODUCT_CAPS.recommendedPhotoCount);
    expect(policy.maxVideoDurationMs).toBe(LISTING_PRODUCT_CAPS.maxVideoDurationMs);
    expect(policy.minImageWidth).toBe(LISTING_PRODUCT_CAPS.minImageWidth);
    expect(policy.minImageHeight).toBe(LISTING_PRODUCT_CAPS.minImageHeight);
    expect(policy.coachingMinImageShortSide).toBe(LISTING_PRODUCT_CAPS.coachingMinImageShortSide);
    expect(LISTING_PRODUCT_CAPS.maxCount).toBeLessThanOrEqual(40);
  });

  it('states a recommended photo count inside the stated maximum', () => {
    // The recommendation coaches toward a count the policy itself allows;
    // a recommended count at or above maxCount would tell the seller to
    // fill the listing to its cap, and one at zero would recommend nothing.
    const policy = listingMediaPolicy('listing')!;
    expect(policy.recommendedPhotoCount).toBeGreaterThan(0);
    expect(policy.recommendedPhotoCount).toBeLessThan(policy.maxCount);
  });

  it('states the coaching floor above the hard usability floor', () => {
    // The coaching floor is advisory (a composer note, never a rejection) and
    // only meaningful above the floor that makes a photo inadmissible at all:
    // a coaching threshold at or below minImageWidth would coach about photos
    // the picker already refuses.
    const policy = listingMediaPolicy('listing')!;
    expect(policy.coachingMinImageShortSide).toBeGreaterThan(policy.minImageWidth);
    expect(policy.coachingMinImageShortSide).toBeGreaterThan(policy.minImageHeight);
  });
});

describe('GET /uploads/policy', () => {
  it('answers with the policy the client parser reads', async () => {
    const response = await harness().inject({
      method: 'GET',
      url: '/uploads/policy?scope=listing',
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.policy.scope).toBe('listing');
    expect(body.policy.formats.length).toBeGreaterThan(0);
    expect(body.policy.formats.map((format: { mimeType: string }) => format.mimeType))
      .toContain('image/jpeg');
    for (const key of ['maxCount', 'recommendedPhotoCount', 'maxImageSizeBytes', 'maxVideoSizeBytes',
      'maxVideoDurationMs', 'minImageWidth', 'minImageHeight', 'coachingMinImageShortSide']) {
      expect(body.policy[key]).toBeTypeOf('number');
      expect(body.policy[key]).toBeGreaterThan(0);
    }
    expect(response.headers['cache-control']).toContain('max-age=300');
  });

  it('defaults to the listing scope and normalises the one it is given', async () => {
    const app = harness();
    const bare = await app.inject({ method: 'GET', url: '/uploads/policy' });
    const upper = await app.inject({ method: 'GET', url: '/uploads/policy?scope=LISTING' });
    expect(bare.statusCode).toBe(200);
    expect(upper.statusCode).toBe(200);
    expect(upper.json().policy).toEqual(bare.json().policy);
    expect(bare.json().policy.scope).toBe('listing');
  });

  it('names the scopes it does state a policy for when it cannot answer', async () => {
    const response = await harness().inject({
      method: 'GET',
      url: '/uploads/policy?scope=avatar',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().message ?? response.body).toMatch(/No upload policy is stated/);
    expect(response.body).toContain(LISTING_UPLOAD_SCOPES.join(', '));
  });

  it('reads no database, so a cold sell screen cannot stall on a policy read', async () => {
    await expect(harness().inject({ method: 'GET', url: '/uploads/policy?scope=listing' }))
      .resolves.toMatchObject({ statusCode: 200 });
  });

  it.each([
    { kind: 'image' as const, capKey: 'maxImageSizeBytes' as const },
    { kind: 'video' as const, capKey: 'maxVideoSizeBytes' as const },
  ])('the stated $kind cap is the cap presign enforces', async ({ kind, capKey }) => {
    const response = await harness().inject({ method: 'GET', url: '/uploads/policy?scope=listing' });
    const policy = response.json().policy as { formats: { mimeType: string; kind: string }[] };
    const cap = (response.json().policy as Record<string, number>)[capKey];
    const formats = policy.formats.filter((format) => format.kind === kind);
    expect(formats.length).toBeGreaterThan(0);

    for (const format of formats) {
      const accepted = assertUploadPolicy(format.mimeType, cap);
      expect(accepted.maxSizeBytes).toBe(cap);
      expect(() => assertUploadPolicy(format.mimeType, cap + 1)).toThrow('UPLOAD_SIZE_NOT_ALLOWED');
    }

    // And the route agrees with the function it advertised.
    const mimeType = formats[0].mimeType;
    const rejected = await harness().inject({
      method: 'POST',
      url: '/uploads/presign',
      payload: { fileName: 'photo', contentType: mimeType, sizeBytes: cap + 1 },
    });
    expect(rejected.statusCode).toBe(400);
  });
});
