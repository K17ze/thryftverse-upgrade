// Why did axe 4.14 report a 96.5x20 target when the element measures 96x24?
// It is a measurement question, not a source question, so this prints both:
// the axe-reported size and the geometry axe measured with (client rect, its
// first client rect, and the quads from getClientRects). The 24px element that
// axe calls 20px tells us whether the gate is using a text-cluster rect, in
// which case padding on the container is not the fix.
//
//   npx next start -p 3017   (production build)
//   node scripts/_creator-target-geometry.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { launchBrowser, openSurface } from './_chrome.mjs';

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const browser = await launchBrowser();
const { page, context } = await openSurface(
  browser,
  { id: 'creator-1440', route: '/u/mariefullery', width: 1440, height: 900 },
  { theme: 'dark' },
);

await page.evaluate(axeSource);
const scan = await page.evaluate(async () => {
  const results = await window.axe.run(document, { runOnly: { type: 'rule', values: ['target-size'] } });
  const rules = results.violations.find((v) => v.id === 'target-size');
  const reported = (rules?.nodes ?? []).map((node) => ({
    target: node.target?.[0],
    summary: (node.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 220),
  }));

  const measured = Array.from(
    document.querySelectorAll('a[href$="/followers"], a[href$="/following"], button.pressable'),
  ).map((el) => {
    const rect = el.getBoundingClientRect();
    const quads = Array.from(el.getClientRects()).map(
      (r) => `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)}`,
    );
    return {
      tag: `${el.tagName.toLowerCase()} ${el.getAttribute('href') ?? ''}`.trim(),
      borderBox: `${Math.round(rect.width)}x${Math.round(rect.height)}@${Math.round(rect.left)},${Math.round(rect.top)}`,
      clientRects: quads,
      textHeight: (() => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const r = range.getBoundingClientRect();
        return `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)}`;
      })(),
    };
  });

  return { reported, measured };
});

console.log('── axe-reported target-size findings ──');
for (const item of scan.reported) {
  console.log('   %s\n      %s', item.target, item.summary);
}
console.log('\n── geometry in the page ──');
for (const item of scan.measured) {
  console.log('   %s', item.tag);
  console.log('      border-box %s', item.borderBox);
  console.log('      getClientRects: %s', item.clientRects.join(' | ') || '(none)');
  console.log('      text range rect: %s', item.textHeight);
}

await context.close();
await browser.close();
