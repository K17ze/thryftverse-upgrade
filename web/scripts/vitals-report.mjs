#!/usr/bin/env node
// vitals-report.mjs — the field half of web performance reporting (W29-C).
//
//   VITALS_API_BASE_URL=http://localhost:4000 \
//   VITALS_ADMIN_TOKEN=local-security-admin-token \
//     node scripts/vitals-report.mjs
//   npm run vitals:report -- --window=24h
//
// Reads GET /admin/metrics/vitals?window=24h|7d|28d — the admin-gated read
// path over the analytics_events rows src/lib/vitals.ts beacons — and
// prints, per surface+platform, p50/p75/p95 for lcp/inp/cls/fcp/ttfb with
// sample counts. p75 for lcp/inp/cls is annotated against that surface's
// field target in perf-budgets.json (the same taxonomy the beacon and the
// static bundle gate share).
//
// Documented path for humans, not a gate: it always exits 0 when the API
// answers, because field percentiles drift with real traffic and should
// inform, not block. Exit 2 means missing env, an unreachable API, or an
// auth failure — fix the configuration, not the numbers.
//
// Env:
//   VITALS_API_BASE_URL   API origin; falls back to NEXT_PUBLIC_API_BASE_URL
//   VITALS_ADMIN_TOKEN    x-security-admin-token value; falls back to
//                         API_SECURITY_ADMIN_TOKEN

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const argv = process.argv.slice(2);
const flag = (name) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
};

const WINDOW = flag('window') ?? '7d';
if (!['24h', '7d', '28d'].includes(WINDOW)) {
  console.error(`invalid --window=${WINDOW} — expected 24h | 7d | 28d`);
  process.exit(2);
}

const baseUrl = (
  process.env.VITALS_API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? ''
).trim().replace(/\/$/, '');
const token = (
  process.env.VITALS_ADMIN_TOKEN ?? process.env.API_SECURITY_ADMIN_TOKEN ?? ''
).trim();

if (!baseUrl) {
  console.error(
    'VITALS_API_BASE_URL (or NEXT_PUBLIC_API_BASE_URL) is not set — nowhere truthful to query.',
  );
  process.exit(2);
}
if (!token) {
  console.error(
    'VITALS_ADMIN_TOKEN (or API_SECURITY_ADMIN_TOKEN) is not set — the endpoint is admin-gated.',
  );
  process.exit(2);
}

// Field targets from perf-budgets.json — lcpMs/inpMs/cls per surface, same
// file the static gate reads. Absent file → report still prints, unannotated.
const budgetsPath = path.join(webRoot, 'perf-budgets.json');
const budgets = existsSync(budgetsPath)
  ? JSON.parse(readFileSync(budgetsPath, 'utf8'))
  : {};
const targetFor = (surface, metric) => {
  const entry = budgets.surfaces?.[surface] ?? budgets.defaults ?? {};
  if (metric === 'lcp') return entry.lcpMs;
  if (metric === 'inp') return entry.inpMs;
  if (metric === 'cls') return entry.cls;
  return undefined;
};

const url = `${baseUrl}/admin/metrics/vitals?window=${WINDOW}`;
let report;
try {
  const res = await fetch(url, {
    headers: {
      'x-security-admin-token': token,
      accept: 'application/json',
    },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    console.error(
      `GET ${url} → ${res.status}: ${body?.error ?? res.statusText}`,
    );
    process.exit(2);
  }
  report = body;
} catch (error) {
  console.error(`GET ${url} failed: ${error?.message ?? error}`);
  process.exit(2);
}

const items = report?.items ?? [];
console.log(
  `field vitals — window=${report.window ?? WINDOW} — ${items.length} surface/platform group(s) — ${baseUrl}`,
);

if (items.length === 0) {
  console.log(
    '  no vitals rows in window — nothing beaconed yet, or the analytics_events sink is empty.',
  );
  process.exit(0);
}

const fmt = (metric, value) =>
  metric === 'cls' ? Number(value).toFixed(3) : `${Number(value).toFixed(0)}ms`;
const fmtTarget = (metric, target) =>
  target === undefined ? '—' : fmt(metric, target);

for (const item of items) {
  console.log(`\n${item.surface} / ${item.platform} — ${item.samples} beacon(s)`);
  console.log(
    `  ${'metric'.padEnd(7)} ${'n'.padStart(5)} ${'p50'.padStart(8)} ${'p75'.padStart(8)} ${'p95'.padStart(8)} ${'target'.padStart(8)}  vs p75`,
  );
  for (const metric of report.metrics ?? Object.keys(item.metrics)) {
    const summary = item.metrics?.[metric];
    if (!summary) continue; // unobserved metric — never fabricate a row.
    const target = targetFor(item.surface, metric);
    const verdict =
      target === undefined ? '—' : summary.p75 <= target ? 'ok' : 'over';
    console.log(
      `  ${metric.padEnd(7)} ${String(summary.samples).padStart(5)} ` +
        `${fmt(metric, summary.p50).padStart(8)} ${fmt(metric, summary.p75).padStart(8)} ` +
        `${fmt(metric, summary.p95).padStart(8)} ${fmtTarget(metric, target).padStart(8)}  ${verdict}`,
    );
  }
}
process.exit(0);
