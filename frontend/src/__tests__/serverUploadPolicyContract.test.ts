/**
 * serverUploadPolicyContract.test.ts
 *
 * The client asks `GET /uploads/policy?scope=listing` and parses whatever answers.
 * Until this round there was no such route, so the only spec the app could ever
 * report was the one pinned in its own bundle - and nothing in either codebase
 * would have noticed if the two drifted apart.
 *
 * This test reads the server's own sources - its policy module, its route
 * registration, its auth boundary and its configuration - and holds what they
 * say against the client's real parser. Every number below is taken from the
 * server side; nothing here is a restatement of the client's expectations, and
 * if the server's configuration changes this test follows it rather than
 * complaining about a snapshot.
 *
 * It is a source-reading test on purpose: `backend/api` and `frontend` are
 * separate module graphs with separate TypeScript configurations, and a
 * cross-import here would test the build system rather than the contract.
 *
 * What must stay true:
 *   - the endpoint the client asks for is a route the server registers;
 *   - it is reachable without a token, because a policy is configuration and a
 *     signed-out seller is exactly who needs it before a listing exists;
 *   - every field the parser reads is a field the server emits;
 *   - the formats the server would advertise are the formats its upload
 *     allowlist accepts, image and video only;
 *   - the server's caps pass through the client's parsing rules unchanged, and
 *     a raised cap reaches the picker instead of being silently ignored;
 *   - the numbers the server states today match what the app has been
 *     enforcing, so shipping the route moves authority, not permissions.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  LISTING_MEDIA_SPEC_FALLBACK,
  acceptedListingMimeTypes,
  parseListingMediaSpec,
} from '../services/listingMediaSpec';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..', '..');

const read = (...segments: string[]) => readFileSync(resolve(repoRoot, ...segments), 'utf8');

const serverPolicySource = read('backend', 'api', 'src', 'lib', 'media', 'uploadPolicy.ts');
const serverRouteSource = read('backend', 'api', 'src', 'routes', 'uploads.ts');
const serverIndexSource = read('backend', 'api', 'src', 'index.ts');
const serverConfigSource = read('backend', 'api', 'src', 'config.ts');

/**
 * A numeric literal the server wrote down, with the arithmetic it wrote with it
 * (`20 * 1024 * 1024`), so this compares magnitudes and not text. If the server
 * stops stating a value literally, this test fails loudly instead of inferring.
 */
function numberAfter(source: string, key: string, label: string): number {
  const match = new RegExp(`${key}:\\s*(\\d+)((?:\\s*\\*\\s*\\d+)*)`).exec(source);
  if (!match) throw new Error(`the server no longer states a literal ${key} (${label})`);
  return multiply(match[1], match[2]);
}

function multiply(head: string, tail: string): number {
  let value = Number(head);
  for (const factor of (tail ?? '').matchAll(/\*\s*(\d+)/g)) value *= Number(factor[1]);
  return value;
}

/**
 * `config.ts` states its transport limits as `asIntegerInRange(NAME, env, DEFAULT, min, max)`.
 * The default is what a deployment without the variable runs on, which is what
 * the app would be told - so that is the number this test follows.
 */
function configDefault(name: string): number {
  const pattern = new RegExp(
    `${name}:\\s*asIntegerInRange\\(\\s*'[A-Z_0-9]+'\\s*,\\s*process\\.env\\.[A-Z_0-9]+\\s*,\\s*(\\d+)((?:\\s*\\*\\s*\\d+)*)`,
  );
  const match = pattern.exec(serverConfigSource);
  if (!match) throw new Error(`config.ts no longer states a default ${name}`);
  return multiply(match[1], match[2]);
}

/**
 * The upload allowlist the server ships with, filtered the way the policy
 * module filters it. Read out of the default branch of `s3AllowedContentTypes`,
 * so an operator changing `S3_ALLOWED_CONTENT_TYPES` changes the policy this
 * test expects rather than breaking it.
 */
function serverListingFormats() {
  const start = serverConfigSource.indexOf('s3AllowedContentTypes:');
  if (start < 0) throw new Error('config.ts no longer states s3AllowedContentTypes');
  const block = serverConfigSource.slice(start, serverConfigSource.indexOf('s3MaxImageUploadBytes', start));
  const mimeTypes = [...block.matchAll(/'([a-z0-9.+-]+\/[a-z0-9.+-]+)'/g)]
    .map((match) => match[1])
    .filter((mimeType) => mimeType.startsWith('image/') || mimeType.startsWith('video/'));
  return mimeTypes.map((mimeType) => ({
    mimeType,
    kind: mimeType.startsWith('video/') ? 'video' : 'image',
  }));
}

function serverStatedPolicy() {
  return {
    scope: 'listing' as const,
    formats: serverListingFormats(),
    maxCount: numberAfter(serverPolicySource, 'maxCount', 'item count'),
    recommendedPhotoCount: numberAfter(
      serverPolicySource,
      'recommendedPhotoCount',
      'recommended photo count',
    ),
    maxImageSizeBytes: configDefault('s3MaxImageUploadBytes'),
    maxVideoSizeBytes: configDefault('s3MaxVideoUploadBytes'),
    maxVideoDurationMs: numberAfter(serverPolicySource, 'maxVideoDurationMs', 'clip length'),
    minImageWidth: numberAfter(serverPolicySource, 'minImageWidth', 'minimum width'),
    minImageHeight: numberAfter(serverPolicySource, 'minImageHeight', 'minimum height'),
    coachingMinImageShortSide: numberAfter(
      serverPolicySource,
      'coachingMinImageShortSide',
      'photo-quality coaching floor',
    ),
  };
}

describe('the endpoint the sell flow asks for exists on the server', () => {
  it('registers GET /uploads/policy', () => {
    expect(serverRouteSource).toContain("app.get('/uploads/policy'");
    expect(serverRouteSource).toContain('listingMediaPolicy(');
  });

  it('is declared public, so a signed-out seller is not sent back to a bundled guess', () => {
    expect(serverIndexSource).toContain("'GET /uploads/policy'");
  });

  it('states a scope instead of guessing at one', () => {
    expect(serverPolicySource).toContain("LISTING_UPLOAD_SCOPES = ['listing']");
    expect(serverPolicySource).toMatch(/return null/);
  });
});

describe('the server emits the contract the client parser reads', () => {
  const keys = [
    'formats',
    'maxCount',
    'recommendedPhotoCount',
    'maxImageSizeBytes',
    'maxVideoSizeBytes',
    'maxVideoDurationMs',
    'minImageWidth',
    'minImageHeight',
    'coachingMinImageShortSide',
  ];

  it.each(keys)('emits %s', (key) => {
    expect(serverPolicySource).toContain(`${key}:`);
  });

  it('describes formats as objects carrying mimeType and kind', () => {
    expect(serverPolicySource).toContain('mimeType,');
    expect(serverPolicySource).toContain("kind: mimeType.startsWith('video/') ? 'video' : 'image'");
  });

  it('derives formats and byte caps from the upload policy instead of restating them', () => {
    expect(serverPolicySource).toContain('config.s3AllowedContentTypes');
    expect(serverPolicySource).toContain('maxUploadBytesForContentType');
    expect(serverPolicySource).not.toMatch(/maxImageSizeBytes:\s*\d/);
    expect(serverPolicySource).not.toMatch(/maxVideoSizeBytes:\s*\d/);
  });

  it('offers only media kinds the upload allowlist accepts, never voice or PDF uploads', () => {
    const formats = serverListingFormats();
    expect(formats.length).toBeGreaterThan(0);
    for (const format of formats) {
      expect(format.kind).toBe(format.mimeType.startsWith('video/') ? 'video' : 'image');
      expect(serverConfigSource).toContain(`'${format.mimeType}'`);
    }
    // Voice messages and evidence PDFs are accepted uploads elsewhere in this
    // API; a listing picker offered them would take files the listing contract
    // then refuses.
    expect(formats.some((format) => format.mimeType.startsWith('audio/'))).toBe(false);
    expect(formats.some((format) => format.mimeType.startsWith('application/'))).toBe(false);
  });
});

describe('a server-stated spec reaches the picker through the real parser', () => {
  it('parses as a server spec, with every cap intact', () => {
    const stated = serverStatedPolicy();
    const spec = parseListingMediaSpec({ policy: stated });
    expect(spec).not.toBeNull();
    expect(spec!.source).toBe('server');
    expect(spec!.maxCount).toBe(stated.maxCount);
    expect(spec!.recommendedPhotoCount).toBe(stated.recommendedPhotoCount);
    expect(spec!.maxImageSizeBytes).toBe(stated.maxImageSizeBytes);
    expect(spec!.maxVideoSizeBytes).toBe(stated.maxVideoSizeBytes);
    expect(spec!.maxVideoDurationMs).toBe(stated.maxVideoDurationMs);
    expect(spec!.minImageWidth).toBe(stated.minImageWidth);
    expect(spec!.minImageHeight).toBe(stated.minImageHeight);
    expect(spec!.coachingMinImageShortSide).toBe(stated.coachingMinImageShortSide);
    expect(spec!.formats.map((format) => format.mimeType).sort())
      .toEqual(stated.formats.map((format) => format.mimeType).sort());
  });

  it('follows a raised limit instead of holding onto the one in the bundle', () => {
    const stated = serverStatedPolicy();
    const raised = { ...stated, maxImageSizeBytes: stated.maxImageSizeBytes * 2, maxCount: 40 };
    const spec = parseListingMediaSpec({ policy: raised });
    expect(spec?.maxImageSizeBytes).toBe(raised.maxImageSizeBytes);
    expect(spec?.maxCount).toBe(40);

    // A count the listing manifest cannot persist is clamped, not obeyed -
    // the attachment-order contract accepts at most 40 media ids.
    expect(parseListingMediaSpec({ policy: { ...stated, maxCount: 400 } })?.maxCount).toBe(40);

    // And the accepted set the picker would offer really changes with it.
    const accepted = acceptedListingMimeTypes(parseListingMediaSpec({ policy: raised })!);
    expect(accepted.has('image/jpeg')).toBe(true);
    expect(accepted.has('audio/m4a')).toBe(false);
  });

  it('would notice a format the server stopped accepting', () => {
    const stated = serverStatedPolicy();
    const withoutHeic = { ...stated, formats: stated.formats.filter((f) => f.mimeType !== 'image/heic') };
    const spec = parseListingMediaSpec({ policy: withoutHeic });
    expect(spec).not.toBeNull();
    expect(acceptedListingMimeTypes(spec!).has('image/heic')).toBe(false);
  });
});

describe('shipping the route moves authority, not permissions', () => {
  it('states the caps the app has already been enforcing', () => {
    const stated = serverStatedPolicy();
    expect(stated.maxCount).toBe(LISTING_MEDIA_SPEC_FALLBACK.maxCount);
    expect(stated.recommendedPhotoCount).toBe(LISTING_MEDIA_SPEC_FALLBACK.recommendedPhotoCount);
    expect(stated.maxImageSizeBytes).toBe(LISTING_MEDIA_SPEC_FALLBACK.maxImageSizeBytes);
    expect(stated.maxVideoSizeBytes).toBe(LISTING_MEDIA_SPEC_FALLBACK.maxVideoSizeBytes);
    expect(stated.maxVideoDurationMs).toBe(LISTING_MEDIA_SPEC_FALLBACK.maxVideoDurationMs);
    expect(stated.minImageWidth).toBe(LISTING_MEDIA_SPEC_FALLBACK.minImageWidth);
    expect(stated.minImageHeight).toBe(LISTING_MEDIA_SPEC_FALLBACK.minImageHeight);
    expect(stated.coachingMinImageShortSide).toBe(LISTING_MEDIA_SPEC_FALLBACK.coachingMinImageShortSide);
    // The coaching floor is advisory copy about a photo's real dimensions, and
    // only meaningful above the floor that makes a photo inadmissible at all —
    // a threshold at or below minImageWidth would coach about photos the
    // picker already refuses.
    expect(stated.coachingMinImageShortSide).toBeGreaterThan(stated.minImageWidth);
    expect(stated.coachingMinImageShortSide).toBeGreaterThan(stated.minImageHeight);
    // The recommendation coaches toward a count the same policy allows —
    // never at or past the cap it states.
    expect(stated.recommendedPhotoCount).toBeGreaterThan(0);
    expect(stated.recommendedPhotoCount).toBeLessThan(stated.maxCount);
  });

  it('clamps a stated recommendation that reaches past the stated maximum', () => {
    const stated = serverStatedPolicy();
    const spec = parseListingMediaSpec({ policy: { ...stated, recommendedPhotoCount: stated.maxCount + 5 } });
    expect(spec?.recommendedPhotoCount).toBe(stated.maxCount);
    // An absent recommendation degrades to the pinned one, never to zero or
    // a fabricated number.
    const withoutRecommendation = parseListingMediaSpec({
      policy: { ...stated, recommendedPhotoCount: undefined },
    });
    expect(withoutRecommendation?.recommendedPhotoCount).toBe(LISTING_MEDIA_SPEC_FALLBACK.recommendedPhotoCount);
  });

  it('offers the same media formats the fallback offers, so no picker gains or loses a kind', () => {
    expect(serverListingFormats().map((f) => f.mimeType).sort())
      .toEqual(LISTING_MEDIA_SPEC_FALLBACK.formats.map((f) => f.mimeType).sort());
  });
});
