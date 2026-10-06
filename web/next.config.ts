import type { NextConfig } from 'next';

// ── Environment boundary — fail the build on misconfiguration rather
// than ship a silently-degraded deployment.
//   • DATA_MODE must be exactly 'fixture' or 'live' — a typo would
//     quietly render fixture data on a "live" deploy.
//   • 'live' in production requires an explicit API base — without it
//     every request would fall through to localhost.
// Fixture mode remains a legitimate production choice (demo/showcase
// deploys) — it is an explicit value, not the absence of config.
const dataMode = process.env.NEXT_PUBLIC_DATA_MODE ?? 'fixture';
if (dataMode !== 'fixture' && dataMode !== 'live') {
  throw new Error(
    `NEXT_PUBLIC_DATA_MODE must be "fixture" or "live" — got "${dataMode}".`,
  );
}
const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
if (
  process.env.NODE_ENV === 'production' &&
  dataMode === 'live' &&
  !apiBase
) {
  throw new Error(
    'NEXT_PUBLIC_DATA_MODE=live requires NEXT_PUBLIC_API_BASE_URL. ' +
      'Refusing to build a production bundle that cannot reach an API.',
  );
}

// Fixture media hosts (Unsplash/pravatar/picsum) plus loopback — only
// reachable when fixture data can actually render: fixture mode at any
// tier, or any non-production build (live dev against a local API still
// serves media from localhost). A live production bundle cannot load
// placeholder imagery, so a fixture leak fails loud instead of shipping.
const fixtureImageHosts: NonNullable<
  NextConfig['images']
>['remotePatterns'] = [
  { protocol: 'https', hostname: 'images.unsplash.com' },
  { protocol: 'https', hostname: '**.unsplash.com' },
  { protocol: 'https', hostname: 'i.pravatar.cc' },
  { protocol: 'https', hostname: 'picsum.photos' },
  { protocol: 'http', hostname: 'localhost' },
  { protocol: 'http', hostname: '127.0.0.1' },
];

// Deployed-media hosts for live builds: comma-separated hostnames (or
// full origins — scheme is stripped since remotePatterns takes protocol
// and hostname separately). Covers MinIO/S3-compatible stores and any
// CDN alias the backend hands out in media URLs.
const mediaHosts: NonNullable<
  NextConfig['images']
>['remotePatterns'] = (
  process.env.NEXT_PUBLIC_MEDIA_HOSTNAMES ??
  process.env.NEXT_PUBLIC_MEDIA_HOSTNAME ??
  ''
)
  .split(',')
  .map((h) => h.trim())
  .filter(Boolean)
  .map((h) => {
    try {
      const u = new URL(h.includes('://') ? h : `https://${h}`);
      return {
        protocol: u.protocol.replace(':', '') as 'https' | 'http',
        hostname: u.hostname,
        ...(u.port ? { port: u.port } : {}),
      };
    } catch {
      return null;
    }
  })
  .filter((h): h is NonNullable<typeof h> => h !== null);

// A live production build with no media allowlist passes the build and
// then 400s every remote image at runtime — warn loudly at config eval
// (a hard throw would break deploys that serve media from the API origin).
if (
  process.env.NODE_ENV === 'production' &&
  dataMode === 'live' &&
  mediaHosts.length === 0
) {
  console.warn(
    '[next.config] NEXT_PUBLIC_DATA_MODE=live with no NEXT_PUBLIC_MEDIA_HOSTNAMES — ' +
      'only **.minio.dev is allowlisted; remote images will 400 if media is served elsewhere.',
  );
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Verification builds can be redirected away from the dev server's
  // live .next directory: BUILD_DIST_DIR=.next-verify next build.
  ...(process.env.BUILD_DIST_DIR ? { distDir: process.env.BUILD_DIST_DIR } : {}),
  outputFileTracingRoot: __dirname,
  images: {
    qualities: [75, 80, 90],
    // Prefer avif where the client accepts it (Next negotiates on the
    // Accept header, first-listed wins) — materially smaller LCP assets
    // than the webp/jpeg fallbacks. Canvas/decode paths read original
    // URLs, never the optimizer, so nothing downstream assumes a format.
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      // Canonical media storage (MinIO/S3-compatible) — the built-in
      // default; deployed hosts come from NEXT_PUBLIC_MEDIA_HOSTNAMES.
      { protocol: 'https', hostname: '**.minio.dev' },
      ...mediaHosts,
      ...(dataMode === 'fixture' || process.env.NODE_ENV !== 'production'
        ? fixtureImageHosts
        : []),
    ],
  },
  async rewrites() {
    // Only proxy when the API base is explicitly configured — an unset
    // variable must not silently route /api/* to localhost.
    if (!apiBase) return [];
    return [
      { source: '/api/:path*', destination: `${apiBase.replace(/\/$/, '')}/:path*` },
    ];
  },
  async redirects() {
    // Vocabulary move: syndicates → pools. The segment was renamed, so
    // legacy /co-own/syndicate URLs resolve permanently to /co-own/pools.
    return [
      { source: '/co-own/syndicate', destination: '/co-own/pools', permanent: true },
      { source: '/co-own/syndicate/:path*', destination: '/co-own/pools/:path*', permanent: true },
      // Defensive plural variant — the backend/domain contract spells the
      // segment /co-own/syndicates/:id, so cover the plural legacy URL too.
      { source: '/co-own/syndicates', destination: '/co-own/pools', permanent: true },
      { source: '/co-own/syndicates/:path*', destination: '/co-own/pools/:path*', permanent: true },
    ];
  },
};

export default nextConfig;
