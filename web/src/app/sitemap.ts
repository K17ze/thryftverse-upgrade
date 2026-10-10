import type { MetadataRoute } from 'next';
import { siteOrigin } from '@/lib/seo/siteOrigin';

/**
 * Public static routes only. Entity URLs (listings, profiles, auctions,
 * collections) are dynamic and, in live mode, unknowable at build time —
 * an honest sitemap omits them rather than guessing.
 */
const STATIC_ROUTES = [
  '/',
  '/explore',
  '/browse',
  '/categories',
  '/auctions',
  '/collections',
  '/galleria',
  '/live',
  '/co-own',
  '/co-own/pools',
  '/sell',
  '/about',
  '/help',
  '/buyer-protection',
  '/sustainability',
  '/accessibility',
  '/privacy',
  '/terms',
];

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  return STATIC_ROUTES.map((path) => ({
    url: `${origin}${path}`,
    lastModified: new Date(),
    changeFrequency: path === '/' ? 'daily' : 'weekly',
  }));
}
