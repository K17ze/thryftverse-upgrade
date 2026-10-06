// _a11y-grammar-probe.mjs — which ARIA grammar axe-core 4.14 actually
// accepts for a "loading" region and a keyboard-scrollable strip. Decides the
// house LoadingRegion primitive: the gate reported aria-prohibited-attr on a
// div that already carried role="status" + aria-busy + aria-label
// (ui/Skeleton.tsx:59-64), so "role=status legitimises an aria-label" has to
// be measured, not assumed.
//
// Run:   node scripts/_a11y-grammar-probe.mjs
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const AXE = fileURLToPath(new URL('../node_modules/axe-core/axe.min.js', import.meta.url));

const CANDIDATES = [
  {
    id: 'bare-div-aria-label',
    html: '<div aria-busy aria-label="Loading questions"><i></i><i></i></div>',
  },
  {
    id: 'status-aria-label',
    html: '<div role="status" aria-busy aria-label="Loading questions"><i></i></div>',
  },
  {
    id: 'status-sr-only-text',
    html: '<div role="status" aria-busy><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Loading questions</span><i aria-hidden="true"></i></div>',
  },
  {
    id: 'region-aria-label',
    html: '<div role="region" aria-busy aria-label="Loading questions"><i></i></div>',
  },
  {
    id: 'group-aria-label',
    html: '<div role="group" aria-busy aria-label="Loading questions"><i></i></div>',
  },
  {
    id: 'scroll-list-tabindex',
    html: '<section><h3>Similar sold items</h3><div class="strip" role="list" tabindex="0" style="width:120px;height:60px;overflow-x:auto"><div role="listitem" style="width:400px">sold thing 1</div></div></section>',
  },
  {
    id: 'scroll-list-no-tabindex',
    html: '<section><h3>Similar sold items</h3><div class="strip" role="list" style="width:120px;height:60px;overflow-x:auto"><div role="listitem" style="width:400px">sold thing 1</div></div></section>',
  },
  // Which elements may carry an accessible name at all — the tag list for the
  // anti-pattern detector has to match what axe actually reports, not a guess.
  { id: 'section-aria-label', html: '<section aria-label="Your collections"><a href="#x">open</a></section>' },
  { id: 'p-aria-label', html: '<p aria-label="Order total">£42.10</p>' },
  { id: 'span-aria-label', html: '<span aria-label="Saved">Saved</span>' },
  { id: 'ul-aria-label', html: '<ul aria-label="Notifications"><li>one</li></ul>' },
  { id: 'li-aria-label', html: '<ul><li aria-label="Row one">one</li></ul>' },
  { id: 'article-aria-label', html: '<article aria-label="Guide"><a href="#x">read</a></article>' },
  { id: 'figure-aria-label', html: '<figure aria-label="Outfit"><img alt="" src="data:," /></figure>' },
  { id: 'div-aria-busy-only', html: '<div aria-busy><p>loading</p></div>' },
  { id: 'div-aria-label-only', html: '<div aria-label="Loading items"><p>shimmer</p></div>' },
  { id: 'div-aria-busy-label-aria-hidden-child', html: '<div aria-busy aria-label="Loading profile"><div aria-hidden="true">shimmer</div></div>' },
  { id: 'span-aria-busy-aria-label', html: '<span aria-busy aria-label="Loading">…</span>' },
  { id: 'div-label-role-generic', html: '<div role="generic" aria-label="Loading">x</div>' },
  { id: 'div-label-with-focusable-child', html: '<div aria-label="Loading items"><a href="#x">open</a></div>' },
  { id: 'status-sr-only-no-busy', html: '<div role="status"><span class="sr-only">Loading items</span></div>' },
  // Isolating the actual trigger of aria-prohibited-attr: the attribute
  // combination, or the empty subtree?
  { id: 'iso-1-busy-label-visible-text', html: '<div aria-busy aria-label="Loading items"><p>visible text</p></div>' },
  { id: 'iso-2-label-empty-children', html: '<div aria-label="Loading items"><i></i><i></i></div>' },
  { id: 'iso-3-busy-label-text-node', html: '<div aria-busy aria-label="Loading items">loading…</div>' },
  { id: 'iso-4-busy-label-empty-div', html: '<div aria-busy aria-label="Loading items"></div>' },
  { id: 'iso-5-label-only-empty-div', html: '<div aria-label="Loading items"></div>' },

  /* --- keyboard-scrollable region grammar (decides 42 `overflow-x-auto` sites) ---
     Question: does axe require `tabindex="0"` on every scrollable container, or
     only on containers whose own content is not keyboard-reachable? If a focused
     child auto-scrolls into view, adding a container tab stop would add keyboard
     noise without adding capability. */
  { id: 'scroll-child-focusable-link', html: '<div class="s" style="width:120px;height:60px;overflow-x:auto"><a href="#x" style="display:inline-block;width:400px">sold thing 1</a></div>' },
  { id: 'scroll-child-focusable-button', html: '<div class="s" style="width:120px;height:60px;overflow-x:auto"><button type="button" style="width:400px">Vintage denim</button></div>' },
  { id: 'scroll-child-not-focusable', html: '<div class="s" style="width:120px;height:60px;overflow-x:auto"><span style="display:inline-block;width:400px">sold thing 1</span></div>' },
  { id: 'scroll-role-list-focusable-child', html: '<div class="s" role="list" style="width:120px;height:60px;overflow-x-auto"><div role="listitem" style="width:400px"><a href="#x">sold thing 1</a></div></div>' },
  { id: 'scroll-no-overflow', html: '<div class="s" style="width:300px;height:60px;overflow-x:auto"><span style="display:inline-block;width:100px">fits</span></div>' },
  { id: 'scroll-img-strip', html: '<div class="s" style="width:120px;height:60px;overflow-x:auto"><img alt="look 1" src="data:," style="width:400px;height:40px" /></div>' },
  { id: 'scroll-table-wrap', html: '<div class="s" style="width:120px;height:80px;overflow-x:auto"><table><caption>Prices</caption><thead><tr><th>Week</th><th>Sold</th><th>Median</th></tr></thead><tbody><tr><td>2026-W39</td><td>14</td><td>£62</td></tr></tbody></table></div>' },
  { id: 'scroll-table-wrap-tabindex', html: '<div class="s" tabindex="0" style="width:120px;height:80px;overflow-x:auto"><table><caption>Prices</caption><thead><tr><th>Week</th><th>Sold</th></tr></thead><tbody><tr><td>2026-W39</td><td>14</td></tr></tbody></table></div>' },
  { id: 'scroll-overflow-y-text', html: '<div class="s" style="width:200px;height:40px;overflow-y:auto"><p style="height:400px">long note text</p></div>' },
];

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<html><body><div id="host"></div></body></html>');
await page.addScriptTag({ path: AXE });

const rows = [];
for (const c of CANDIDATES) {
  const out = await page.evaluate(async (html) => {
    document.getElementById('host').innerHTML = html;
    const res = await window.axe.run(document.getElementById('host'), {
      runOnly: { type: 'rule', values: ['aria-prohibited-attr', 'aria-required-attr', 'scrollable-region-focusable', 'aria-allowed-attr'] },
    });
    return res.violations.map((v) => ({ rule: v.id, impact: v.impact, msg: v.nodes[0]?.message ?? '' }));
  }, c.html);
  rows.push({ id: c.id, findings: out });
}
await browser.close();

for (const r of rows) {
  console.log(`${r.findings.length ? 'FAIL' : 'pass'}  ${r.id}`);
  for (const f of r.findings) console.log(`        ${f.rule} [${f.impact}] ${f.msg}`);
}
