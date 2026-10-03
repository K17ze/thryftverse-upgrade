import { chromium } from 'playwright';
import { readFileSync } from 'fs';
const axeSrc = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const BASE = 'http://localhost:3211';
const routes = ['/', '/explore', '/co-own', '/co-own/portfolio', '/search', '/inbox', '/wallet', '/sell', '/item/l1', '/categories', '/auctions', '/offers', '/bag', '/saved', '/collections', '/orders', '/galleria', '/live', '/seller-hub', '/settings'];
const browser = await chromium.launch();
const page = await browser.newPage();
let totalViolations = 0;
for (const r of routes) {
  try {
    const resp = await page.goto(BASE + r, { waitUntil: 'networkidle', timeout: 30000 });
    if (!resp || resp.status() !== 200) { console.log(`SKIP ${r} http=${resp?.status()}`); continue; }
    await page.evaluate(axeSrc);
    const results = await page.evaluate(async () => {
      return await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'best-practice'] },
      });
    });
    const v = results.violations.filter(x => x.impact === 'critical' || x.impact === 'serious');
    totalViolations += v.length;
    if (v.length === 0) { console.log(`PASS ${r}`); continue; }
    console.log(`FAIL ${r} — ${v.length} serious+ violations:`);
    for (const viol of v.slice(0, 6)) {
      console.log(`   [${viol.impact}] ${viol.id}: ${viol.help.slice(0, 70)} (${viol.nodes.length} nodes)`);
      const t = viol.nodes[0]?.target?.[0]; if (t) console.log(`      e.g. ${t}`);
    }
  } catch (e) { console.log(`ERR  ${r} ${e.message.slice(0, 70)}`); }
}
console.log(`\nTOTAL serious+: ${totalViolations}`);
await browser.close();
process.exit(totalViolations ? 1 : 0);
