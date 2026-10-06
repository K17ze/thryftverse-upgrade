// a11y-triage.mjs — automated AT triage: boot the app in fixture mode, walk the
// surfaces a manual assistive-technology pass would start from, run axe-core on
// each, and write a triaged report grouped by severity → rule → route.
//
//   npm run a11y:triage                 # boot + scan + write .flagship/a11y-triage/
//   node scripts/a11y-triage.mjs --theme=dark          # one theme only
//   node scripts/a11y-triage.mjs --routes=home,bag     # subset
//   node scripts/a11y-triage.mjs --rebuild             # force `next build` first
//   node scripts/a11y-triage.mjs --gate                # exit 1 on critical/serious
//   BASE_URL=http://localhost:3017 node scripts/a11y-triage.mjs   # use a server
//                                                        you already booted
//
// Determinism: fixture data is the default build mode (NEXT_PUBLIC_DATA_MODE
// unset → 'fixture' — see next.config.ts), the browser context is the pinned
// one every gate shares (_chrome.mjs: frozen clock, seeded session, reduced
// motion), and no network beyond the local server is touched. axe runs the
// full WCAG 2.x A/AA + best-practice tag set — triage widens the lens, it does
// not weaken it. The companion gate (a11y-gate.mjs) owns the blocking policy;
// this harness owns enumeration. `--gate` is provided so the same run can be
// used as a manual release gate without a second pass.
//
// CI: the web-a11y-triage job in .github/workflows/ci-gates.yml runs this
// harness on every build — production build + `next start`, exactly like the
// web-accessibility job — and uploads .flagship/a11y-triage/ as an artifact.
// It is wired without --gate and without continue-on-error: exit 0 means the
// scan ran (findings are advisory), exit 2 means the measurement broke and
// the job goes red. The blocking policy stays with a11y-gate.mjs; the manual
// release-gate form remains:
//   cd web && npm run a11y:triage -- --gate
// (auto-builds when .next is absent; pass --rebuild after changing src/).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const NEXT_BIN = path.join(WEB, 'node_modules', 'next', 'dist', 'bin', 'next');
const BUILD_ID = path.join(WEB, '.next', 'BUILD_ID');

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const themeArg = flag('theme', 'both');
const GATE = argv.includes('--gate');
const REBUILD = argv.includes('--rebuild');
const PORT = Number(flag('port', '3219'));
const outDir = path.resolve(flag('out', path.join(WEB, '..', '.flagship', 'a11y-triage')));

// The surfaces a manual AT pass opens first: the buy path end-to-end plus the
// three heaviest composite surfaces. Dynamic routes use fixture IDs, same as
// route-smoke.mjs. One desktop viewport — geometry criteria are owned by
// _a11y-operable.mjs inside a11y-gate.mjs, this harness enumerates axe rules.
const ROUTES = [
  { id: 'home', route: '/', why: 'chrome + rails + feed composition' },
  { id: 'search', route: '/search?q=denim', why: 'results grid, facets, combobox' },
  { id: 'pdp', route: '/item/l1', why: 'buy box, gallery, seller signals' },
  { id: 'bag', route: '/bag', why: 'line items, quantity controls, totals' },
  { id: 'checkout', route: '/checkout', why: 'enclosed form flow, address + pay' },
  { id: 'sell', route: '/sell', why: 'listing composer: labels, hints, errors' },
  { id: 'seller-hub', route: '/seller-hub', why: 'data tables, dashboard chrome' },
  { id: 'auctions', route: '/auctions', why: 'live-state tiles, countdowns' },
  { id: 'visual-search', route: '/search/visual', why: 'upload/crop flow, camera affordances' },
];

const themes =
  themeArg === 'both' ? ['dark', 'light']
  : ['dark', 'light'].includes(themeArg) ? [themeArg]
  : null;
if (!themes) {
  console.error(`--theme must be dark, light or both (got "${themeArg}")`);
  process.exit(2);
}

const wanted = flag('routes', '');
let routes = ROUTES;
if (wanted) {
  const ids = wanted.split(',').map((v) => v.trim()).filter(Boolean);
  const unknown = ids.filter((id) => !ROUTES.some((r) => r.id === id));
  if (unknown.length) {
    console.error(`unknown route id(s): ${unknown.join(', ')} — known: ${ROUTES.map((r) => r.id).join(', ')}`);
    process.exit(2);
  }
  routes = ROUTES.filter((r) => ids.includes(r.id));
}

// axe is triaged on every tag it ships for WCAG + best practice. Nothing is
// filtered out of the report; blocking policy is a reporting concern, not a
// scan concern.
const RUN_ONLY = {
  type: 'tag',
  values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
};
const SEVERITIES = ['critical', 'serious', 'moderate', 'minor'];
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const axeVersion = require('axe-core/package.json').version;

// ── server lifecycle ────────────────────────────────────────────────────────
// External-server mode: BASE_URL set → trust it (matches every other gate's
// contract). Self-boot mode: production server only — a dev server injects an
// overlay and resolves fonts differently (_chrome.mjs), which would poison a
// report people act on.
let server = null;
let base = process.env.BASE_URL ?? null;

const waitReady = async (url, ms) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { method: 'HEAD' });
      if (res.status < 500) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
};

const runNext = (args) => {
  const child = spawn(process.execPath, [NEXT_BIN, ...args], {
    cwd: WEB,
    env: { ...process.env, NEXT_PUBLIC_DATA_MODE: process.env.NEXT_PUBLIC_DATA_MODE ?? 'fixture' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', (d) => process.stderr.write(d));
  return child;
};

if (base) {
  if (!(await waitReady(`${base}/`, 10_000))) {
    console.error(`BASE_URL=${base} did not answer — boot the fixture server first (npm run build && npx next start -p 3017).`);
    process.exit(2);
  }
  console.log(`using existing server ${base}`);
} else {
  base = `http://localhost:${PORT}`;
  if (!existsSync(BUILD_ID) || REBUILD) {
    console.log(existsSync(BUILD_ID) ? '--rebuild: production build…' : 'no .next build — production build first (one-time cost)…');
    const build = runNext(['build']);
    build.stdout.on('data', (d) => process.stdout.write(d));
    const code = await new Promise((r) => build.on('exit', r));
    if (code !== 0) {
      console.error(`next build exited ${code}`);
      process.exit(2);
    }
  }
  server = runNext(['start', '-p', String(PORT)]);
  server.on('exit', (code) => {
    if (code && code !== 0) console.error(`\n[next start exited ${code}]`);
  });
  process.on('exit', () => server?.kill());
  if (!(await waitReady(`${base}/`, 60_000))) {
    server.kill();
    console.error(`server did not come up on :${PORT} within 60s — is the port taken?`);
    process.exit(2);
  }
  console.log(`fixture server up on ${base}`);
}

// BASE_URL is read when _chrome.mjs evaluates — set it before the import.
process.env.BASE_URL = base;
const { launchBrowser, openSurface } = await import('./_chrome.mjs');
const { probeOperable, OPERABLE_RULES } = await import('./_a11y-operable.mjs');

// ── scan ────────────────────────────────────────────────────────────────────
mkdirSync(outDir, { recursive: true });
const browser = await launchBrowser();
const scans = [];

for (const theme of themes) {
  for (const spec of routes) {
    const surface = { id: `${spec.id}-${theme}`, route: spec.route, width: 1440, height: 900 };
    const record = { id: spec.id, route: spec.route, theme, why: spec.why };
    let handle = null;
    try {
      handle = await openSurface(browser, surface, { theme });
      const status = handle.response?.status() ?? 'NAV-FAIL';
      record.status = status;
      if (status !== 200) {
        record.verdict = 'SKIP';
        console.log(`SKIP  ${surface.id.padEnd(22)} http ${status}`);
        scans.push(record);
        continue;
      }
      await handle.page.evaluate(axeSource);
      const scan = await handle.page.evaluate(
        async (runOnly) => window.axe.run(document, { runOnly }),
        RUN_ONLY,
      );
      record.violations = scan.violations.map((v) => ({
        rule: v.id,
        impact: v.impact ?? 'unknown',
        help: v.help,
        helpUrl: v.helpUrl,
        nodes: v.nodes.length,
        targets: v.nodes.slice(0, 4).map((n) => n.target?.[0] ?? ''),
        sample: (v.nodes[0]?.html ?? '').slice(0, 280),
        fix: (v.nodes[0]?.failureSummary ?? '').slice(0, 240),
      }));
      record.incomplete = (scan.incomplete ?? []).map((v) => ({
        rule: v.id,
        impact: v.impact ?? 'unknown',
        help: v.help,
        nodes: v.nodes.length,
        targets: v.nodes.slice(0, 3).map((n) => n.target?.[0] ?? ''),
      }));
      record.consoleErrors = handle.errors.slice(0, 5);

      // Geometry criteria axe cannot see — same probe the blocking gate uses,
      // reported here as findings so the triage is complete in one artefact.
      const operable = await probeOperable(handle.page);
      record.operable = {
        counted: operable.counted,
        targetBlocked: operable.targetBlocked,
        targetExempt: operable.targetExempt,
        focusChecked: operable.focusChecked,
        focusUnstyledCount: operable.focusUnstyledCount,
      };
      for (const s of operable.targetSamples) {
        record.violations.push({
          rule: 'target-size-minimum', impact: 'serious',
          help: OPERABLE_RULES.targetSize, helpUrl: 'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum',
          nodes: 1, targets: [`${s.selector} (${s.size})`], sample: '', fix: '',
        });
      }
      if (operable.targetBlocked > operable.targetSamples.length) {
        const first = record.violations.find((v) => v.rule === 'target-size-minimum');
        if (first) first.nodes = operable.targetBlocked;
      }
      for (const s of operable.focusSamples) {
        record.violations.push({
          rule: 'focus-appearance', impact: 'serious',
          help: OPERABLE_RULES.focusAppearance, helpUrl: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance',
          nodes: 1, targets: [s.selector], sample: '', fix: '',
        });
      }
      if (operable.focusUnstyledCount > operable.focusSamples.length) {
        const first = record.violations.find((v) => v.rule === 'focus-appearance');
        if (first) first.nodes = operable.focusUnstyledCount;
      }

      const byImpact = Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
      for (const v of record.violations) byImpact[v.impact] = (byImpact[v.impact] ?? 0) + 1;
      record.byImpact = byImpact;
      record.verdict = (byImpact.critical + byImpact.serious) ? 'FAIL' : 'PASS';
      scans.push(record);

      const marks = SEVERITIES.filter((s) => byImpact[s]).map((s) => `${byImpact[s]} ${s}`);
      if (record.incomplete.length) marks.push(`${record.incomplete.length} needs-review`);
      console.log(`${record.verdict.padEnd(5)}  ${surface.id.padEnd(22)} ${marks.join(' · ') || 'clean'}`);
    } catch (error) {
      record.verdict = 'ERROR';
      record.note = String(error?.message ?? error).slice(0, 200);
      scans.push(record);
      console.log(`ERROR ${surface.id.padEnd(22)} ${record.note}`);
    } finally {
      await handle?.context?.close().catch(() => {});
    }
  }
}
await browser.close();
server?.kill();

// ── triage: group severity → rule → routes ──────────────────────────────────
const grouped = new Map(); // `${impact}|${rule}` → entry
for (const scan of scans) {
  for (const v of scan.violations ?? []) {
    const key = `${v.impact}|${v.rule}`;
    const entry = grouped.get(key) ?? {
      impact: v.impact, rule: v.rule, help: v.help, helpUrl: v.helpUrl,
      totalNodes: 0, routes: [],
    };
    entry.totalNodes += v.nodes;
    entry.routes.push({ id: `${scan.id} (${scan.theme})`, nodes: v.nodes, targets: v.targets, fix: v.fix || undefined });
    grouped.set(key, entry);
  }
}
const triage = [...grouped.values()].sort(
  (a, b) =>
    SEVERITIES.indexOf(a.impact) - SEVERITIES.indexOf(b.impact) ||
    b.totalNodes - a.totalNodes ||
    a.rule.localeCompare(b.rule),
);

const totals = Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
for (const t of triage) totals[t.impact] = (totals[t.impact] ?? 0) + 1;

const report = {
  generatedAt: new Date().toISOString(),
  base,
  axeCore: axeVersion,
  runOnly: RUN_ONLY.values,
  themes,
  viewport: '1440x900@1x',
  summary: {
    scans: scans.length,
    pass: scans.filter((s) => s.verdict === 'PASS').length,
    fail: scans.filter((s) => s.verdict === 'FAIL').length,
    skip: scans.filter((s) => s.verdict === 'SKIP').length,
    error: scans.filter((s) => s.verdict === 'ERROR').length,
    rulesBySeverity: totals,
    needsReview: scans.reduce((n, s) => n + (s.incomplete?.length ?? 0), 0),
  },
  triage,
  scans,
};

const md = [];
md.push('# A11y triage — axe-core + operable geometry over key routes');
md.push('');
md.push(`Generated: ${report.generatedAt} · axe-core ${axeVersion} · ${base} · themes ${themes.join('+')} · ${report.viewport}`);
md.push('');
md.push(`**${report.summary.pass}/${report.summary.scans} scans clean of critical/serious** — ` +
  `${totals.critical ?? 0} critical, ${totals.serious ?? 0} serious, ${totals.moderate ?? 0} moderate, ` +
  `${totals.minor ?? 0} minor rules hit · ${report.summary.needsReview} need manual review`);
md.push('');
md.push('| Scan | Route | Verdict | critical | serious | moderate | minor | review |');
md.push('|---|---|---|---|---|---|---|---|');
for (const s of scans) {
  const b = s.byImpact ?? {};
  md.push(`| ${s.id} ${s.theme} | \`${s.route}\` | ${s.verdict}${s.status && s.status !== 200 ? ` (http ${s.status})` : ''} | ${b.critical ?? '—'} | ${b.serious ?? '—'} | ${b.moderate ?? '—'} | ${b.minor ?? '—'} | ${s.incomplete?.length || '—'} |`);
}
md.push('');
let lastImpact = null;
for (const t of triage) {
  if (t.impact !== lastImpact) {
    lastImpact = t.impact;
    md.push(`## ${t.impact}`);
    md.push('');
  }
  md.push(`### \`${t.rule}\` — ${t.totalNodes} node(s)`);
  md.push('');
  md.push(`${t.help}${t.helpUrl ? ` · ${t.helpUrl}` : ''}`);
  md.push('');
  for (const r of t.routes) {
    md.push(`- **${r.id}** — ${r.nodes} node(s)${r.targets?.[0] ? ` · e.g. \`${r.targets[0]}\`` : ''}`);
    if (r.fix) md.push(`  - fix: ${r.fix.replace(/\n/g, ' ')}`);
  }
  md.push('');
}
const reviewRules = new Map();
for (const s of scans) {
  for (const inc of s.incomplete ?? []) {
    const e = reviewRules.get(inc.rule) ?? { ...inc, routes: [] };
    e.routes.push(`${s.id} (${s.theme})`);
    reviewRules.set(inc.rule, e);
  }
}
if (reviewRules.size) {
  md.push('## Needs manual review (axe incomplete — not confirmed violations)');
  md.push('');
  for (const [, e] of reviewRules) {
    md.push(`- \`${e.rule}\` — ${e.help} · ${e.routes.join(', ')}`);
  }
  md.push('');
}

writeFileSync(path.join(outDir, 'triage.json'), `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(path.join(outDir, 'summary.md'), `${md.join('\n')}\n`);

const hardHits = (totals.critical ?? 0) + (totals.serious ?? 0);
console.log(
  `\n${report.summary.pass}/${report.summary.scans} scans clean · critical ${totals.critical ?? 0} · serious ${totals.serious ?? 0} · ` +
    `moderate ${totals.moderate ?? 0} · minor ${totals.minor ?? 0} · needs-review ${report.summary.needsReview}`,
);
console.log(`report: ${path.relative(process.cwd(), path.join(outDir, 'summary.md'))}`);

const harnessFailed = scans.some((s) => s.verdict === 'ERROR') || scans.every((s) => s.verdict === 'SKIP');
if (harnessFailed) process.exit(2);
if (GATE && hardHits > 0) process.exit(1);
