/**
 * Second-pass probe for the three gaps the generic harvester could not resolve:
 *   1. StockX product-card anatomy (card box, image box, caption lines, chip)
 *   2. Pinterest pin anatomy (is a feed pin captioned? masonry ratios, radius, overlay)
 *   3. Vinted catalog tile box model (how the gutter is actually implemented)
 *   node research/raw-2026-10/probe.mjs
 */
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..', '..', 'web');
const { chromium } = await import(url.pathToFileURL(path.join(WEB, 'node_modules', 'playwright', 'index.mjs')).href);

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

const jobs = [
  {
    name: 'stockx-cards',
    url: 'https://stockx.com/search?s=sneakers',
    vw: 1440,
    fn: () => {
      const cards = [];
      const seen = new Set();
      for (const a of document.querySelectorAll('a[href]')) {
        const r = a.getBoundingClientRect();
        if (r.width < 150 || r.width > 400 || r.height < 200 || r.height > 620) continue;
        if (!a.querySelector('img')) continue;
        const k = `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top + scrollY)}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const levels = [];
        const walk = (el, d) => {
          if (d > 7) return;
          const er = el.getBoundingClientRect();
          if (er.width <= 0 || er.height <= 0) return;
          const cs = getComputedStyle(el);
          const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.nodeValue.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ');
          levels.push({
            d,
            tag: el.tagName.toLowerCase(),
            cls: String(el.className || '').slice(0, 40),
            box: `${Math.round(er.width)}x${Math.round(er.height)}`,
            fs: cs.fontSize, lh: cs.lineHeight, fw: cs.fontWeight, ls: cs.letterSpacing,
            br: cs.borderTopLeftRadius, pad: cs.padding, mar: cs.margin, bg: cs.backgroundColor,
            gap: cs.gap, disp: cs.display, tt: cs.textTransform, clamp: cs.webkitLineClamp,
            own: own ? own.slice(0, 60) : null,
          });
          for (const c of el.children) walk(c, d + 1);
        };
        walk(a, 0);
        const im = a.querySelector('img');
        const ir = im.getBoundingClientRect();
        const ip = im.parentElement ? im.parentElement.getBoundingClientRect() : null;
        const ics = getComputedStyle(im);
        cards.push({
          cardBox: `${Math.round(r.width)}x${Math.round(r.height)}`,
          textLines: (a.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean),
          img: { rendered: `${Math.round(ir.width)}x${Math.round(ir.height)}`, ratio: +(ir.width / ir.height).toFixed(3), fit: ics.objectFit, natural: `${im.naturalWidth}x${im.naturalHeight}` },
          imgWrapper: ip ? { box: `${Math.round(ip.width)}x${Math.round(ip.height)}`, ratio: +(ip.width / ip.height).toFixed(3), bg: getComputedStyle(im.parentElement).backgroundColor, pad: getComputedStyle(im.parentElement).padding } : null,
          levels,
        });
        if (cards.length >= 2) break;
      }
      return cards;
    },
  },
  {
    name: 'pinterest-pins',
    url: 'https://www.pinterest.com/search/pins/?q=outfit%20ideas',
    vw: 1440,
    fn: () => {
      const pins = [];
      const seen = new Set();
      for (const el of document.querySelectorAll('div[data-test-id], div[role="listitem"], a[href*="/pin/"]')) {
        const r = el.getBoundingClientRect();
        if (r.width < 180 || r.width > 400 || r.height < 200) continue;
        const im = el.querySelector('img');
        if (!im) continue;
        const k = `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top + scrollY)}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const ir = im.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const inner = el.querySelector('div');
        const ics = inner ? getComputedStyle(inner) : null;
        pins.push({
          outer: `${Math.round(r.width)}x${Math.round(r.height)}`,
          outerRadius: cs.borderTopLeftRadius,
          outerBg: cs.backgroundColor,
          outerOverflow: cs.overflow,
          textLines: (el.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8),
          img: { rendered: `${Math.round(ir.width)}x${Math.round(ir.height)}`, ratio: +(ir.width / ir.height).toFixed(3), fit: getComputedStyle(im).objectFit, natural: `${im.naturalWidth}x${im.naturalHeight}`, natRatio: im.naturalHeight ? +(im.naturalWidth / im.naturalHeight).toFixed(3) : null, alt: (im.getAttribute('alt') || '').slice(0, 80) },
          innerRadius: ics ? ics.borderTopLeftRadius : null,
          innerOverflow: ics ? ics.overflow : null,
        });
        if (pins.length >= 6) break;
      }
      const titles = Array.from(document.querySelectorAll('[data-test-id="pinTitle"], [title]')).slice(0, 5).map((t) => (t.innerText || t.getAttribute('title') || '').replace(/\s+/g, ' ').slice(0, 80));
      return { pins, visibleTextSample: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, 600), titles };
    },
  },
  {
    name: 'vinted-tilebox',
    url: 'https://www.vinted.co.uk/catalog?search_text=jacket',
    vw: 1440,
    fn: () => {
      const out = [];
      const grid = document.querySelector('main [class*="grid"], main div[style], main > div > div');
      const cands = [];
      for (const el of document.querySelectorAll('main a[href*="/items/"], main div[data-testid*="product"], main div[class*="item"]')) {
        const r = el.getBoundingClientRect();
        if (r.width < 180 || r.width > 300 || r.height < 250) continue;
        cands.push(el);
        if (cands.length >= 4) break;
      }
      for (const el of cands) {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const im = el.querySelector('img');
        const ir = im ? im.getBoundingClientRect() : null;
        out.push({
          tag: el.tagName.toLowerCase(),
          cls: String(el.className || '').slice(0, 50),
          box: `${+r.width.toFixed(2)}x${+r.height.toFixed(2)}`,
          left: +r.left.toFixed(2),
          padding: cs.padding,
          margin: cs.margin,
          boxSizing: cs.boxSizing,
          border: cs.borderTopWidth + ' ' + cs.borderTopStyle,
          radius: cs.borderTopLeftRadius,
          bg: cs.backgroundColor,
          position: cs.position,
          display: cs.display,
          overflow: cs.overflow,
          flex: cs.flex,
          widthProp: cs.width,
          imgBox: ir ? `${+ir.width.toFixed(2)}x${+ir.height.toFixed(2)}` : null,
          imgRadius: im ? getComputedStyle(im).borderTopLeftRadius : null,
          imgFit: im ? getComputedStyle(im).objectFit : null,
        });
      }
      // find the wrapping row and its computed gap
      const first = cands[0];
      const parent = first ? first.parentElement : null;
      const pcs = parent ? getComputedStyle(parent) : null;
      const pr = parent ? parent.getBoundingClientRect() : null;
      return {
        tiles: out,
        row: parent ? { tag: parent.tagName.toLowerCase(), cls: String(parent.className || '').slice(0, 60), box: pr ? `${+pr.width.toFixed(2)}x${+pr.height.toFixed(2)}` : null, display: pcs.display, gap: pcs.gap, wrap: pcs.flexWrap, margin: pcs.margin, padding: pcs.padding, gridTemplateColumns: String(pcs.gridTemplateColumns).slice(0, 200) } : null,
      };
    },
  },
];

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'] });
const results = {};
for (const j of jobs) {
  const ctx = await browser.newContext({ viewport: { width: j.vw, height: 900 }, userAgent: UA, locale: 'en-GB', timezoneId: 'Europe/London' });
  const page = await ctx.newPage();
  try {
    const resp = await page.goto(j.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(4500);
    for (const sel of ['#onetrust-accept-btn-handler', 'button:has-text("Accept all")', 'button:has-text("Accept All")']) {
      try {
        const l = page.locator(sel).first();
        if (await l.isVisible({ timeout: 700 })) { await l.click({ timeout: 2500 }); await page.waitForTimeout(1500); break; }
      } catch (e) {}
    }
    await page.evaluate(async () => { for (let i = 0; i < 3; i++) { scrollTo(0, i * innerHeight * 0.9); await new Promise((r) => setTimeout(r, 250)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, 300)); });
    await page.waitForTimeout(1500);
    results[j.name] = { status: resp ? resp.status() : null, data: await page.evaluate(j.fn) };
    process.stderr.write(`${j.name} ok status=${results[j.name].status}\n`);
  } catch (e) {
    results[j.name] = { error: String(e).slice(0, 300) };
    process.stderr.write(`${j.name} FAILED ${e}\n`);
  }
  await ctx.close().catch(() => {});
}
await browser.close();
const fs = await import('node:fs');
fs.writeFileSync(path.join(HERE, 'probe-second-pass.json'), JSON.stringify(results, null, 1));
console.log(JSON.stringify(results, null, 1).slice(0, 14000));
