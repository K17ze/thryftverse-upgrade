/**
 * siteOrigin.ts — the one place the public origin is read.
 *
 * Both consumers (the sitemap and the structured-data nodes) must agree,
 * because a crawler checks a `@id`/`url` against the canonical host it
 * fetched the page from: a self-reference on the wrong host is a claim the
 * crawler can disprove, and a sitemap that names a different host than the
 * markup is the same defect wearing a different hat.
 *
 * `NEXT_PUBLIC_SITE_URL` is the deployment's declared origin (see
 * DEPLOYMENT.md / DEPLOYMENT-EU.md); the fallback is the production host,
 * so an unset environment still produces absolute, well-formed URLs.
 */

export const DEFAULT_SITE_ORIGIN = 'https://www.thryftverse.com';

/** Origin without a trailing slash — every consumer concatenates a path. */
export function siteOrigin(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? DEFAULT_SITE_ORIGIN).replace(
    /\/+$/,
    '',
  );
}

/** Absolute URL for a site path. A root-relative path is the only shape
 *  accepted, which keeps a relative media URI from being silently treated
 *  as a site route. */
export function absoluteSitePath(path: string): string {
  return `${siteOrigin()}${path.startsWith('/') ? path : `/${path}`}`;
}
