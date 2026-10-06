#!/usr/bin/env node
// vitals-gate.mjs — the field-performance gate (W30-B), sibling to
// vitals-report.mjs.
//
//   VITALS_API_BASE_URL=http://localhost:4000 \
//   VITALS_ADMIN_TOKEN=local-security-admin-token \
//     node scripts/vitals-gate.mjs
//   npm run vitals:gate -- --window=7d
//
// Reads GET /admin/metrics/vitals?window=24h|7d|28d — the admin-gated read
// path over the analytics_events rows src/lib/vitals.ts beacons — and
// compares each surface's p75 for lcp/inp/cls against that surface's field
// target in perf-budgets.json (the same taxonomy the beacon and the static
// bundle gate share). fcp/ttfb have no field budget and are reported
// informationally.
//
// FAIL-OPEN BY DESIGN: when the analytics sink returns no rows for the
// window the gate exits 0 with a clear "no field data" note — pre-traffic,
// an empty report is the honest state and must not block. The CI step is
// wired non-blocking (continue-on-error) for the same burn-in period;
// promote to blocking only once real traffic exists and the signal has
// stabilised.
//
// Exit codes:
//   0 — every observed surface within budget, OR no field data yet.
//   1 — one or more p75 breaches, listed on stderr.
//   2 — missing env, unreachable API, or auth failure — fix the
//       configuration, not the numbers.
//
// Env (identical to vitals-report.mjs):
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
// file the static gate and the report read. Absent file → exit 2: a gate
// with no budgets cannot judge anything.
const budgetsPath = path.join(webRoot, 'perf-budgets.json');
if (!existsSync(budgetsPath)) {
  console.error(`${budgetsPath} missing — the gate needs field targets to compare against.`);
  process.exit(2);
}
const budgets = JSON.parse(readFileSync(budgetsPath, 'utf8'));
const targetFor = (surface, metric) => {
  const entry = budgets.surfaces?.[surface] ?? budgets.defaults ?? {};
  if (metric === 'lcp') return entry.lcpMs;
  if (metric === 'inp') return entry.inpMs;
  if (metric === 'cls') return entry.cls;
  return undefined; // fcp/ttfb — no field budget exists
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
  `field vitals gate — window=${report?.window ?? WINDOW} — ${items.length} surface/platform group(s) — ${baseUrl}`,
);

if (items.length === 0) {
  console.log(
    '  no field data — nothing beaconed in the window (pre-traffic or an empty analytics sink).',
  );
  console.log(
    '  Failing open: an empty report is the honest state until real traffic exists. See script header.',
  );
  process.exit(0);
}

const fmt = (metric, value) =>
  metric === 'cls' ? Number(value).toFixed(3) : `${Number(value).toFixed(0)}ms`;

const breaches = [];
const audited = [];
for (const item of items) {
  for (const metric of ['lcp', 'inp', 'cls']) {
    const summary = item.metrics?.[metric];
    if (!summary) continue; // unobserved metric — never fabricate a breach.
    const target = targetFor(item.surface, metric);
    if (target === undefined) continue; // no budget for this surface — nothing to gate on.
    audited.push({ item, metric, summary, target });
    if (summary.p75 > target) breaches.push({ item, metric, summary, target });
  }
}

if (!audited.length) {
  console.log(
    '  field rows exist but none carry a budgeted metric (lcp/inp/cls) for a known surface — nothing to gate on.',
  );
  process.exit(0);
}

for (const { item, metric, summary, target } of audited) {
  const over = summary.p75 > target;
  console.log(
    `  ${over ? 'BREACH' : 'ok    '} ${item.surface}/${item.platform} ${metric} ` +
      `p75=${fmt(metric, summary.p75)} target=${fmt(metric, target)} (n=${summary.samples})`,
  );
}

if (breaches.length) {
  console.error(
    `\n${breaches.length} field-vitals breach(es) — p75 over the perf-budgets.json field target:`,
  );
  for (const { item, metric, summary, target } of breaches) {
    console.error(
      `  ${item.surface}/${item.platform} ${metric}: p75 ${fmt(metric, summary.p75)} > ${fmt(metric, target)} (n=${summary.samples})`,
    );
  }
  process.exit(1);
}

console.log(`\n${audited.length} surface/metric p75 check(s) within budget.`);
process.exit(0);
