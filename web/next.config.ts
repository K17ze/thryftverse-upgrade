import type { NextConfig } from 'next';
import {resolve} from 'node:path';
import { resolveDataMode } from './src/lib/dataMode';

// ── Environment boundary — fail the build on misconfiguration rather
// than ship a silently-degraded deployment.
//   • DATA_MODE must be exactly 'fixture' or 'live' — a typo would
//     quietly render fixture data on a "live" deploy.
//   • 'live' in production requires an explicit API base — without it
//     every request would fall through to localhost.
// Fixture mode remains a legitimate production choice (demo/showcase
// deploys) — it is an explicit value, not the absence of config.
const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
const dataMode = resolveDataMode(process.env.NEXT_PUBLIC_DATA_MODE, apiBase);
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
  outputFileTracingRoot: resolve(__dirname, '..'),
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
  async headers() {
    // ── Security headers (audit P1-1) ─────────────────────────────────
    // The app keeps its session in localStorage (documented accepted
    // risk), so these headers are the outer perimeter: they do not fix
    // token storage, but they close clickjacking, MIME-sniffing,
    // referrer leakage and the passive-content channels a stored-XSS
    // payload would need.
    //
    // CSP notes, verified against src/:
    //   • script-src 'unsafe-inline' is REQUIRED — the root layout ships
    //     a blocking theme script (app/layout.tsx) and the App Router
    //     streams self.__next_f RSC payloads as inline <script> tags,
    //     so hashes/nonces are not viable without a middleware nonce
    //     pipeline. 'unsafe-inline' is therefore unavoidable today; it
    //     still blocks externally-hosted script injection.
    //   • accounts.google.com + appleid.cdn-apple.com are the OAuth
    //     provider SDKs loaded by components/auth/oauthClients.ts.
    //     https://*.js.stripe.com is Stripe's documented subdomain script
    //     origin (Elements may start frames/scripts on sibling hosts).
    //   • style-src 'unsafe-inline' covers React style props and the
    //     <style> block in app/global-error.tsx.
    //   • img-src/media-src allow https: because media hosts are
    //     env-driven (NEXT_PUBLIC_MEDIA_HOSTNAMES) and fixture hosts
    //     vary by build — images/media are passive content and cannot
    //     execute script.
    //   • connect-src 'self' covers the /api/* rewrite, SSE and the
    //     sendBeacon vitals flush; https: keeps the env-configured API
    //     origin and the agents-studio provider-key probes
    //     (api.openai.com, api.anthropic.com,
    //     generativelanguage.googleapis.com, user-supplied custom
    //     endpoints) working without an unmaintainable allowlist.
    //     localhost http is dev-only reachability for the local API.
    //   • wss:/ws-loopback are REQUIRED for LiveKit: room.connect() opens
    //     a WebSocket to the backend-issued wsUrl (useLiveKitPlayback,
    //     useHostMediaPipeline — wss:// in production, ws:// loopback in
    //     dev). CSP3 scheme matching is asymmetric — an `https:` source
    //     does NOT match a `wss:`/`ws:` URL — so without these entries
    //     the browser blocks every live-shopping join and host broadcast.
    //   • frame-src allows ONLY the iframe hosts the app actually embeds:
    //     Stripe Elements (js.stripe.com + *.js.stripe.com sibling
    //     origins, hooks.stripe.com for redirect methods, m.stripe.network
    //     for Stripe.js's fraud iframe) and accounts.google.com for the
    //     Google One Tap prompt iframe (oauthClients.ts googleId.prompt).
    //     Apple sign-in uses a popup window, not an iframe, so it needs
    //     no entry. frame-ancestors 'none' still prevents anyone
    //     embedding this app. No other iframe exists in src/.
    //   • worker-src blob: covers Stripe.js's blob workers; connect-src
    //     and img-src https: already cover api.stripe.com / q.stripe.com.
    // Dev-only relaxation: Next.js's development server (fast refresh +
    // the React development build) evaluates strings at runtime; without
    // 'unsafe-eval' the browser blocks hydration and every page renders
    // as inert skeletons forever (verified headlessly 2026-12-21 — the
    // CSP pageerror left the home feed skeleton-only while the API served
    // data). Production keeps the strict policy below.
    const devScriptEval =
      process.env.NODE_ENV !== 'production' ? " 'unsafe-eval'" : "";
    const csp = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${devScriptEval} https://accounts.google.com https://appleid.cdn-apple.com https://js.stripe.com https://*.js.stripe.com`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob: https:",
      "connect-src 'self' https: wss: ws://localhost:* ws://127.0.0.1:* http://localhost:* http://127.0.0.1:*",
      "font-src 'self' data:",
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-src https://accounts.google.com https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://m.stripe.network",
      "frame-ancestors 'none'",
    ].join('; ');

    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          {
            key: 'Strict-Transport-Security',
            // Two-year max-age with subdomain coverage; preload
            // submission is a separate operational decision.
            value: 'max-age=63072000; includeSubDomains',
          },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Legacy fallback for browsers without CSP frame-ancestors.
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            // camera/microphone/geolocation stay self-allowed — the
            // create flow (CreateCameraSheet, useVoiceRecorder), the
            // live-host pipeline (useHostMediaPipeline) and location
            // features use them. payment stays self-allowed too: Stripe
            // PaymentElement (StripeCardSetupSheet) can surface express
            // checkout via the Payment Request API — denying it would
            // silently drop wallet/Link options on a money path.
            // Third-party frames are already impossible via
            // frame-src/frame-ancestors 'none', so (self) scopes nothing
            // further while keeping the powerful unused surfaces (USB,
            // serial, HID, MIDI, ad-topics) denied.
            value:
              'camera=(self), microphone=(self), geolocation=(self), ' +
              'payment=(self), usb=(), serial=(), bluetooth=(), hid=(), ' +
              'midi=(), interest-cohort=(), browsing-topics=()',
          },
        ],
      },
    ];
  },
  async redirects() {
    // Vocabulary move: syndicates → pools. The segment was renamed, so
    // legacy /co-own/syndicate URLs resolve permanently to /co-own/pools.
    //
    // Shop share links: mobile emits `https://thryftverse.com/@{username}`
    // as the canonical shop URL (frontend shareLinks.buildShopShareUrl) and
    // its deep-link layer rewrites the bare `/@user` path to the profile
    // resolver. Web serves profiles at /u/[username], so the same share
    // URLs resolve here — without this every shared shop link 404'd on the
    // not-found page. Bare segment only, matching the mobile rewrite
    // (`^@([^/]+)$` in frontend/src/navigation/linking.ts).
    return [
      { source: '/@:username', destination: '/u/:username', permanent: true },
      { source: '/co-own/syndicate', destination: '/co-own', permanent: true },
      { source: '/co-own/syndicate/:path*', destination: '/co-own', permanent: true },
      // Defensive plural variant — the backend/domain contract spells the
      // segment /co-own/syndicates/:id, so cover the plural legacy URL too.
      { source: '/co-own/syndicates', destination: '/co-own', permanent: true },
      { source: '/co-own/syndicates/:path*', destination: '/co-own', permanent: true },
    ];
  },
};

export default nextConfig;
