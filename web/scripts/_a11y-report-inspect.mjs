// _a11y-report-inspect.mjs — read the a11y gate report into a fix list.
//
// The gate writes machine-readable JSON (research/audit-views/a11y/a11y-report.json);
// this prints what a human or an agent has to change, per surface: rule,
// impact, node count, the selector axe matched, and — when the run captured
// them — the DOM sample and axe's own failureSummary.
//
// Run:   node scripts/_a11y-report-inspect.mjs [--all]   (--all includes non-blocking)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const argI = process.argv.indexOf('--report');
const FILE =
  (argI >= 0 ? process.argv[argI + 1] : null) ||
  join(WEB, '..', 'research', 'audit-views', 'a11y', 'a11y-report.json');
const showAll = process.argv.includes('--all');

const report = JSON.parse(readFileSync(FILE, 'utf8'));
console.log(`report ${FILE}`);
console.log(`generated ${report.generatedAt} · axe-core ${report.axeCore} · base ${report.base}`);
console.log(`summary ${JSON.stringify(report.summary)}\n`);

let surfaces = 0;
for (const s of report.results ?? []) {
  const blocking = s.blocking ?? [];
  const rows = showAll ? [...blocking, ...(s.advisory ?? [])] : blocking;
  if (!rows.length) continue;
  surfaces += 1;
  console.log(`── ${s.id}  ${s.route}  verdict=${s.verdict}  incomplete=${s.incomplete ?? 0}`);
  for (const v of rows) {
    console.log(`   ${blocking.includes(v) ? 'BLOCKING' : 'advisory'} ${v.rule} [${v.impact}] nodes=${v.nodes}`);
    console.log(`      ${v.help}`);
    for (const t of v.targets ?? []) console.log(`      target ${t}`);
    if (v.sample) console.log(`      dom    ${v.sample}`);
    if (v.fix) console.log(`      fix    ${v.fix}`);
  }
  console.log('');
}
if (!surfaces) console.log('no blocking violations in this report');
