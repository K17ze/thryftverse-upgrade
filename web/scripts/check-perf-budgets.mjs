#!/usr/bin/env node
// check-perf-budgets.mjs — the static half of the web performance gate.
//
//   npm run build && npm run perf:budget          # gate .next/
//   node scripts/check-perf-budgets.mjs --dist=.next-verify
//   BUILD_DIST_DIR=.next-verify npm run perf:budget
//   node scripts/check-perf-budgets.mjs --warn     # report, never fail
//   node scripts/check-perf-budgets.mjs --verbose  # every route, not just
//                                                  # the surface summary
//
// What is measured: per-route first-load JS — the on-disk bytes of every
// .js file a `/page` entrypoint lists in <dist>/app-build-manifest.json.
// That union is the framework runtime + shared chunks + the route's own
// chunks, i.e. the same set Next's own "First Load JS" column reports,
// except raw bytes rather than gzip. Raw bytes understate wire cost but
// move 1:1 with the code that causes them — which is what a drift gate
// needs. The beacon in src/lib/vitals.ts owns the field claim; this script
// owns the lab claim.
//
// Budgets live in perf-budgets.json at the web root: each route resolves to
// a product surface via segmentToSurface (first path segment), each surface
// carries a jsBytes budget, and any route over its surface's budget fails
// the gate. The same map tags vitals beacons, so a budget breach and its
// field impact share a name.
//
// Exit codes: 0 clean (or --warn), 1 budget breach, 2 missing inputs.

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const argv = process.argv.slice(2);
const flag = (name) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
};
const WARN_ONLY = argv.includes('--warn');
const VERBOSE = argv.includes('--verbose');
const distDir = path.resolve(
  webRoot,
  flag('dist') ?? process.env.BUILD_DIST_DIR ?? '.next',
);
const configPath = path.resolve(webRoot, flag('config') ?? 'perf-budgets.json');

if (!existsSync(configPath)) {
  console.error(`no budgets config at ${configPath}`);
  process.exit(2);
}
const config = JSON.parse(readFileSync(configPath, 'utf8'));

// Next 16 Turbopack builds no longer emit app-build-manifest.json — the
// same per-route first-load set is emitted as diagnostics/route-bundle-
// stats.json (firstLoadChunkPaths per route). Fall back to it when the
// classic manifest is absent; jsBytes semantics are identical (raw on-disk
// bytes of every JS chunk in the route's first-load set).
const manifestPath = path.join(distDir, 'app-build-manifest.json');
const statsPath = path.join(distDir, 'diagnostics', 'route-bundle-stats.json');
let manifest = null;
let routeStats = null;
let manifestLabel = manifestPath;
if (existsSync(manifestPath)) {
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
} else if (existsSync(statsPath)) {
  routeStats = JSON.parse(readFileSync(statsPath, 'utf8'));
  manifestLabel = statsPath;
} else {
  console.error(
    `no app build manifest at ${manifestPath}\n` +
      `and no route bundle stats at ${statsPath}\n` +
      'run `npm run build` first, or point at another build with --dist=<dir>.',
  );
  process.exit(2);
}

const SEGMENT_TO_SURFACE = config.segmentToSurface ?? {};
const DEFAULT_SURFACE = config.defaultSurface ?? 'other';
const surfaceForRoute = (route) => {
  const segment = route.split('/').filter(Boolean)[0] ?? '';
  return SEGMENT_TO_SURFACE[segment] ?? DEFAULT_SURFACE;
};
const budgetFor = (surface) =>
  config.surfaces?.[surface]?.jsBytes ?? config.defaults?.jsBytes;

// Pages only — /layout, /loading, /route and error entrypoints are either
// already folded into a page's first-load set or are not user-facing
// documents (sitemap.xml, robots.txt, manifest.webmanifest).
const missingFiles = new Set();
let rows;
if (routeStats) {
  // Turbopack stats already report the raw byte total per route
  // (firstLoadUncompressedJsBytes); statSync is only needed to flag
  // chunks missing from disk.
  rows = routeStats.map((r) => {
    for (const file of r.firstLoadChunkPaths ?? []) {
      const rel = file.split(/[\\/]/).slice(1).join('/');
      if (!existsSync(path.join(distDir, rel))) missingFiles.add(file);
    }
    const surface = surfaceForRoute(r.route);
    const jsBudget = budgetFor(surface);
    return {
      route: r.route,
      surface,
      jsBytes: r.firstLoadUncompressedJsBytes,
      jsBudget,
      over: r.firstLoadUncompressedJsBytes > jsBudget,
    };
  });
} else {
  const pageEntries = Object.entries(manifest.pages ?? {}).filter(([key]) =>
    key.endsWith('/page'),
  );
  if (pageEntries.length === 0) {
    console.error(
      `${manifestPath} lists no page entrypoints — is this a complete build?`,
    );
    process.exit(2);
  }
  rows = pageEntries.map(([key, files]) => {
    const route = key.replace(/\/page$/, '') || '/';
    let jsBytes = 0;
    for (const file of files) {
      if (!file.endsWith('.js')) continue;
      const abs = path.join(distDir, file);
      if (existsSync(abs)) {
        jsBytes += statSync(abs).size;
      } else {
        missingFiles.add(file);
      }
    }
    const surface = surfaceForRoute(route);
    const jsBudget = budgetFor(surface);
    return { route, surface, jsBytes, jsBudget, over: jsBytes > jsBudget };
  });
}
rows.sort((a, b) => b.jsBytes - a.jsBytes);

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
const violations = rows.filter((r) => r.over);

if (VERBOSE) {
  for (const r of rows) {
    const flag = r.over ? 'OVER ' : '     ';
    console.log(
      `  ${flag}${kb(r.jsBytes).padStart(10)} / ${kb(r.jsBudget).padStart(10)}  ${r.surface.padEnd(10)} ${r.route}`,
    );
  }
  console.log('');
}

// Per-surface summary: worst route in each group vs that group's budget.
const bySurface = new Map();
for (const r of rows) {
  const agg = bySurface.get(r.surface) ?? {
    routes: 0,
    worst: null,
    jsBudget: r.jsBudget,
  };
  agg.routes += 1;
  if (!agg.worst || r.jsBytes > agg.worst.jsBytes) agg.worst = r;
  bySurface.set(r.surface, agg);
}
const surfaces = [...bySurface.entries()].sort(
  (a, b) => b[1].worst.jsBytes - a[1].worst.jsBytes,
);
console.log(
  `perf budgets — ${rows.length} routes, ${surfaces.length} surfaces (${path.relative(webRoot, manifestLabel)})`,
);
for (const [surface, agg] of surfaces) {
  const status = agg.worst.over ? 'OVER' : 'ok';
  console.log(
    `  ${status.padEnd(5)} ${surface.padEnd(11)} ${String(agg.routes).padStart(3)} routes, worst ${kb(agg.worst.jsBytes).padStart(10)} / ${kb(agg.jsBudget).padStart(10)}  ${agg.worst.route}`,
  );
}
if (missingFiles.size > 0) {
  console.warn(
    `\nwarn: ${missingFiles.size} manifest files absent under ${path.relative(webRoot, distDir)}/ — manifest may not match the build output`,
  );
}
if (violations.length > 0) {
  console.log(`\n${violations.length} route(s) over budget:`);
  for (const r of violations) {
    console.log(
      `  ${r.route} (${r.surface}): ${kb(r.jsBytes)} > ${kb(r.jsBudget)}`,
    );
  }
}
process.exit(violations.length > 0 && !WARN_ONLY ? 1 : 0);
