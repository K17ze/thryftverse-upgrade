// a11y-gate.mjs — WCAG 2.2 AA scanner over the same surfaces the visual gate measures.
//
//   node scripts/a11y-gate.mjs                     # all surfaces
//   node scripts/a11y-gate.mjs --surfaces=item-1440,browse-390
//   node scripts/a11y-gate.mjs --include-advisory  # also fail on best-practice findings
//
// Needs a running production server in fixture mode (see visual-capture.mjs).
//
// Policy — what blocks and what only reports:
//   BLOCKS   a WCAG 2.0/2.1/2.2 A or AA violation with impact critical or serious
//   REPORTS  everything else (best-practice rules, moderate/minor impacts)
// A gate that blocks on every advisory rule gets switched off within a week; a
// gate that blocks on nothing is decoration. This split is the one that survives
// contact with a real product: the blocking half is the law, the reporting half
// is the craft backlog.
//
// Exceptions live in scripts/a11y-allowlist.json and each one needs a reason.
// An unexplained suppression is how a known failure becomes permanent.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { BASE_URL, launchBrowser, openSurface } from './_chrome.mjs';
import { OPERABLE_RULES, probeOperable } from './_a11y-operable.mjs';
import { parseSurfaceArg } from './_visual-surfaces.mjs';

const require = createRequire(import.meta.url);

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const theme = flag('theme', 'dark');
const outDir = path.resolve(flag('out', '../research/audit-views/a11y'));
const allowlistPath = path.resolve(flag('allowlist', 'scripts/a11y-allowlist.json'));
const INCLUDE_ADVISORY = argv.includes('--include-advisory');

const BLOCKING_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const BLOCKING_IMPACTS = new Set(['critical', 'serious']);
const AXE_RUN_ONLY = INCLUDE_ADVISORY
  ? { type: 'tag', values: [...BLOCKING_TAGS, 'best-practice'] }
  : { type: 'tag', values: BLOCKING_TAGS };

const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const axeVersion = require('axe-core/package.json').version;

const allowlist = existsSync(allowlistPath) ? JSON.parse(readFileSync(allowlistPath, 'utf8')) : [];
const isAllowed = (route, ruleId) =>
  allowlist.some((entry) => entry.rule === ruleId && (entry.route === '*' || entry.route === route));

let surfaces;
try {
  surfaces = parseSurfaceArg(flag('surfaces', ''));
} catch (error) {
  console.error(String(error?.message ?? error));
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });
const browser = await launchBrowser();
const results = [];

console.log(`axe-core ${axeVersion} · tags ${AXE_RUN_ONLY.values.join(', ')} · theme ${theme}`);

for (const surface of surfaces) {
  const record = { id: surface.id, route: surface.route, viewport: `${surface.width}x${surface.height}@1x`, theme };
  let handle = null;
  try {
    handle = await openSurface(browser, surface, { theme });
    const status = handle.response?.status() ?? 'NAV-FAIL';
    if (status !== 200) {
      record.verdict = 'SKIP';
      record.note = `http ${status}`;
      results.push(record);
      console.log(`SKIP  ${surface.id.padEnd(16)} http ${status}`);
      continue;
    }
    await handle.page.evaluate(axeSource);
    const scan = await handle.page.evaluate(
      async (runOnly) => window.axe.run(document, { runOnly }),
      AXE_RUN_ONLY,
    );

    const blocking = [];
    const advisory = [];
    const suppressed = [];
    for (const violation of scan.violations) {
      const entry = {
        rule: violation.id,
        impact: violation.impact ?? 'unknown',
        help: violation.help,
        nodes: violation.nodes.length,
        targets: violation.nodes.slice(0, 4).map((node) => node.target?.[0] ?? ''),
        // The first node's own markup, not just a selector: a selector like
        // ".gap-5" cannot be fixed without knowing which element it is.
        // Truncated on purpose — the report is read by a human, not diffed.
        sample: (violation.nodes[0]?.html ?? '').slice(0, 280),
        fix: (violation.nodes[0]?.failureSummary ?? '').slice(0, 200),
      };
      const hard = BLOCKING_IMPACTS.has(entry.impact) && violation.tags.some((tag) => BLOCKING_TAGS.includes(tag));
      if (isAllowed(surface.route, violation.id)) {
        suppressed.push(entry);
      } else if (hard) {
        blocking.push(entry);
      } else {
        advisory.push(entry);
      }
    }

    // Geometry criteria axe does not measure: pointer target size and focus
    // appearance. Same blocking policy as the WCAG findings above.
    const operable = await probeOperable(handle.page);
    for (const sample of operable.targetSamples) {
      if (isAllowed(surface.route, 'target-size-minimum')) continue;
      blocking.push({ rule: 'target-size-minimum', impact: 'serious', help: OPERABLE_RULES.targetSize, nodes: 1, targets: [sample.selector] });
    }
    if (operable.targetBlocked > operable.targetSamples.length) {
      for (const sample of blocking.filter((b) => b.rule === 'target-size-minimum').slice(0, 1)) {
        sample.nodes = operable.targetBlocked;
        break;
      }
    }
    for (const sample of operable.focusSamples) {
      if (isAllowed(surface.route, 'focus-appearance')) continue;
      blocking.push({ rule: 'focus-appearance', impact: 'serious', help: OPERABLE_RULES.focusAppearance, nodes: 1, targets: [sample.selector] });
    }
    if (operable.focusUnstyledCount > operable.focusSamples.length) {
      for (const sample of blocking.filter((b) => b.rule === 'focus-appearance').slice(0, 1)) {
        sample.nodes = operable.focusUnstyledCount;
        break;
      }
    }

    record.verdict = blocking.length ? 'FAIL' : 'PASS';
    record.blocking = blocking;
    record.advisory = advisory;
    record.suppressed = suppressed;
    record.operable = {
      counted: operable.counted,
      targetBlocked: operable.targetBlocked,
      targetExempt: operable.targetExempt,
      focusChecked: operable.focusChecked,
      focusUnchecked: operable.focusUnchecked,
      focusUnstyledCount: operable.focusUnstyledCount,
    };
    record.incomplete = scan.incomplete?.length ?? 0;
    results.push(record);

    const marks = [];
    if (blocking.length) marks.push(`${blocking.length} blocking`);
    if (advisory.length) marks.push(`${advisory.length} advisory`);
    if (suppressed.length) marks.push(`${suppressed.length} allowlisted`);
    console.log(`${record.verdict.padEnd(5)}  ${surface.id.padEnd(16)} ${marks.join(' · ')}`);
    for (const violation of blocking.slice(0, 6)) {
      console.log(`      [${violation.impact}] ${violation.rule}: ${violation.help.slice(0, 72)} (${violation.nodes} nodes)`);
      if (violation.targets[0]) console.log(`        ${violation.targets[0]}`);
    }
  } catch (error) {
    record.verdict = 'ERROR';
    record.note = String(error?.message ?? error).slice(0, 200);
    results.push(record);
    console.log(`ERROR ${surface.id.padEnd(16)} ${record.note}`);
  } finally {
    await handle?.context?.close().catch(() => {});
  }
}
await browser.close();

const failing = results.filter((r) => r.verdict === 'FAIL');
const blockingTotal = failing.reduce((sum, r) => sum + r.blocking.length, 0);
const advisoryTotal = results.reduce((sum, r) => sum + (r.advisory?.length ?? 0), 0);

const report = {
  generatedAt: new Date().toISOString(),
  base: BASE_URL,
  axeCore: axeVersion,
  runOnly: AXE_RUN_ONLY.values,
  blockingImpacts: [...BLOCKING_IMPACTS],
  policy: 'blocking = WCAG 2.0/2.1/2.2 A or AA at critical or serious impact; everything else is reported',
  allowlistFile: existsSync(allowlistPath) ? 'web/scripts/a11y-allowlist.json' : null,
  summary: {
    surfaces: results.length,
    pass: results.filter((r) => r.verdict === 'PASS').length,
    fail: failing.length,
    skip: results.filter((r) => r.verdict === 'SKIP').length,
    error: results.filter((r) => r.verdict === 'ERROR').length,
    blockingViolations: blockingTotal,
    advisoryViolations: advisoryTotal,
  },
  results,
};
writeFileSync(path.join(outDir, 'a11y-report.json'), `${JSON.stringify(report, null, 2)}\n`);

console.log(
  `\n${results.filter((r) => r.verdict === 'PASS').length}/${results.length} surfaces clean · ${blockingTotal} blocking violations · ${advisoryTotal} advisory`,
);
console.log(`report: ${path.relative(process.cwd(), path.join(outDir, 'a11y-report.json'))}`);
process.exit(blockingTotal > 0 || results.some((r) => r.verdict === 'ERROR') ? 1 : 0);
