/**
 * Render JS-heavy public docs pages in Chromium and dump their visible text to
 * research/raw-2026-10/docs/*.txt so they can be grepped without blowing up context.
 *   node research/raw-2026-10/fetch-docs.mjs [--only=substr]
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'docs');
fs.mkdirSync(OUT, { recursive: true });
const WEB = path.resolve(HERE, '..', '..', 'web');
const { chromium } = await import(url.pathToFileURL(path.join(WEB, 'node_modules', 'playwright', 'index.mjs')).href);

const TARGETS = [
  ['ebay-evo-page-grid', 'https://opensource.ebay.com/evo-web/guides/page-grid'],
  ['ebay-evo-animation', 'https://opensource.ebay.com/evo-web/guides/animation'],
  ['ebay-evo-theming', 'https://opensource.ebay.com/evo-web/guides/theming'],
  ['ebay-evo-css-tokens', 'https://opensource.ebay.com/evo-web/components/tokens/css'],
  ['ebay-evo-accessibility', 'https://opensource.ebay.com/evo-web/accessibility'],
  ['ebay-evo-skeleton', 'https://opensource.ebay.com/evo-web/guides/skeleton'],
  ['gestalt-overview', 'https://gestalt.pinterest.systems/foundations/overview'],
  ['gestalt-text', 'https://gestalt.pinterest.systems/web/text'],
  ['gestalt-new-home', 'https://gestalt.pinterest.systems/'],
  ['pinterest-accessibility', 'https://policy.pinterest.com/en/accessibility'],
  ['ebayinc-accessibility', 'https://www.ebayinc.com/accessibility/'],
  ['ebay-accessibility', 'https://www.ebay.com/accessibility'],
  ['almanac-css-2024', 'https://almanac.httparchive.org/en/2024/css'],
  ['almanac-css-2025', 'https://almanac.httparchive.org/en/2025/css'],
  ['almanac-pageweight-2024', 'https://almanac.httparchive.org/en/2024/page-weight'],
  ['almanac-a11y-2024', 'https://almanac.httparchive.org/en/2024/accessibility'],
];

const only = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1];

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const report = [];

for (const [name, target] of TARGETS) {
  if (only && !name.includes(only)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, userAgent: UA });
  const page = await ctx.newPage();
  const rec = { name, url: target };
  try {
    const resp = await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 45000 });
    rec.status = resp ? resp.status() : null;
    await page.waitForTimeout(3000);
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(1200);
    rec.finalUrl = page.url();
    rec.title = await page.title();
    const txt = await page.evaluate(() => (document.body.innerText || '').replace(/\n{3,}/g, '\n\n'));
    rec.textLen = txt.length;
    fs.writeFileSync(path.join(OUT, `${name}.txt`), `URL: ${target}\nFINAL: ${rec.finalUrl}\nTITLE: ${rec.title}\nSTATUS: ${rec.status}\n\n${txt}`);
  } catch (e) {
    rec.error = String(e).slice(0, 300);
  }
  await ctx.close().catch(() => {});
  report.push(rec);
  process.stderr.write(`${name} status=${rec.status ?? '-'} len=${rec.textLen ?? '-'} ${rec.finalUrl || rec.error || ''}\n`);
}
fs.writeFileSync(path.join(OUT, '_index.json'), JSON.stringify(report, null, 1));
await browser.close();
process.stdout.write(JSON.stringify(report, null, 1));
