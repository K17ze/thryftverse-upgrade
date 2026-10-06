// Why does axe 4.14 call the followers/following links "partially obscured"?
// axe reports the *unobscured* area of a target, so a 24px-tall link can still
// fail when something paints over part of it. This prints the measured box and
// the elements sitting on top of it, point by point, so the fix targets the
// overlay instead of guessing at padding.
//
//   npx next start -p 3017   (production build)
//   node scripts/_creator-target-probe.mjs
import { launchBrowser, openSurface } from './_chrome.mjs';

const ROUTE = '/u/mariefullery';
const SELECTORS = ['a[href$="/followers"]', 'a[href$="/following"]'];

const browser = await launchBrowser();
const { page, context } = await openSurface(
  browser,
  { id: 'creator-1440', route: ROUTE, width: 1440, height: 900 },
  { theme: 'dark' },
);

const report = await page.evaluate((selectors) => {
  const out = [];
  for (const selector of selectors) {
    const el = document.querySelector(selector);
    if (!el) {
      out.push({ selector, note: 'not found' });
      continue;
    }
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const samples = [];
    const xs = [box.left + 2, box.left + box.width / 2, box.right - 2];
    const ys = [box.top + 1, box.top + box.height / 2, box.bottom - 1];
    for (const y of ys) {
      for (const x of xs) {
        const top = document.elementsFromPoint(x, y)[0];
        if (top && top !== el) {
          samples.push({
            point: `${Math.round(x)},${Math.round(y)}`,
            over: `${top.tagName.toLowerCase()}.${String(top.className ?? '').slice(0, 90)}`,
          });
        }
      }
    }
    out.push({
      selector,
      rect: `${Math.round(box.width)}x${Math.round(box.height)} at ${Math.round(box.left)},${Math.round(box.top)}`,
      minHeight: style.minHeight,
      height: style.height,
      lineHeight: style.lineHeight,
      fontSize: style.fontSize,
      rootFontSize: getComputedStyle(document.documentElement).fontSize,
      obscuredAt: samples,
    });
  }
  return out;
}, SELECTORS);

for (const entry of report) {
  console.log('=== %s', entry.selector);
  if (entry.note) {
    console.log('   ', entry.note);
    continue;
  }
  console.log(
    '    box %s · min-height %s · height %s · line-height %s · font %s · root %s',
    entry.rect,
    entry.minHeight,
    entry.height,
    entry.lineHeight,
    entry.fontSize,
    entry.rootFontSize,
  );
  if (!entry.obscuredAt.length) {
    console.log('    no element above it at any sampled point');
  } else {
    for (const s of entry.obscuredAt) console.log('    covered at %s by %s', s.point, s.over);
  }
}

await context.close();
await browser.close();
