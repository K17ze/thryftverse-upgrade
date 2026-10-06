// _a11y-scroll-evidence.mjs — prints the exact DOM axe flagged under
// scrollable-region-focusable in the last a11y gate report, so the fix is
// based on what the rule actually caught rather than on a guess about which
// rails are keyboard-trapped.
//
// Run:   node scripts/_a11y-scroll-evidence.mjs [path/to/a11y-report.json]
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const reportPath = resolve(
  process.argv[2] ?? '../research/audit-views/a11y/home-1440/a11y-report.json',
);
const report = JSON.parse(readFileSync(reportPath, 'utf8'));

const rule = process.env.RULE ?? 'scrollable-region-focusable';
let shown = 0;
for (const surface of report.results ?? []) {
  for (const violation of surface.violations ?? []) {
    if (violation.id !== rule) continue;
    for (const node of violation.nodes ?? []) {
      shown += 1;
      console.log(`\n--- ${surface.id}  ${violation.id} [${violation.impact}]`);
      console.log(`selector: ${node.target?.join(' ')}`);
      console.log(`snippet : ${(node.html ?? '').slice(0, 400)}`);
      console.log(`reason  : ${node.message ?? ''}`);
      for (const c of node.any ?? []) console.log(`  any: ${c.message ?? ''}`);
    }
  }
}
console.log(`\n${rule} nodes in ${reportPath}: ${shown}`);
