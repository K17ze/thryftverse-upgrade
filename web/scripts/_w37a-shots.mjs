// Track 37-A captures — /browse + /explore at 1440 and 390, plus a
// hover-state shot to evidence the multi-photo pager + magnifier.
// Output: research/audit-views/wave37-live/post-a-*.png
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = 'http://localhost:3021';
const OUT = '../research/audit-views/wave37-live';
mkdirSync(OUT, { recursive: true });

const seed = () => {
  try {
    const key = 'thryftverse.web.store';
    const raw = localStorage.getItem(key);
    const s = raw ? JSON.parse(raw) : { version: 0, state: {} };
    s.state = { ...(s.state ?? {}), hasSeenOnboarding: true };
    localStorage.setItem(key, JSON.stringify(s));
    const pk = 'thryftverse.web.settings-prefs';
    const pr = localStorage.getItem(pk);
    const ps = pr ? JSON.parse(pr) : { version: 0, state: {} };
    ps.state = { ...(ps.state ?? {}), ageConfirmedAt: new Date().toISOString() };
    localStorage.setItem(pk, JSON.stringify(ps));
    localStorage.setItem('thryftverse:coown-hub-tour', '1');
  } catch {}
};

const browser = await chromium.launch();

async function settle(page) {
  await page.waitForTimeout(2200);
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
}

async function shoot(routes, vp, tag) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, colorScheme: 'dark' });
  await ctx.addInitScript(seed);
  const page = await ctx.newPage();
  for (const [route, name] of routes) {
    try {
      await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await settle(page);
      await page.screenshot({ path: `${OUT}/post-a-${name}-${tag}.png`, fullPage: false });
      // Hover the first multi-image tile's <article> (the carousel root
      // is pointer-events-none by design — hover the tile surface).
      const tile = page
        .locator('article:has([aria-roledescription="carousel"])')
        .first();
      if (await tile.count()) {
        await tile.hover();
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${OUT}/post-a-${name}-pagerhover-${tag}.png`, fullPage: false });
        // Advance one frame via the next chevron for a paged state.
        const next = tile.locator('button[aria-label="Next photo"]');
        if ((await next.count()) && (await next.isVisible())) {
          await next.click();
          await page.waitForTimeout(600);
          await page.screenshot({ path: `${OUT}/post-a-${name}-pager2-${tag}.png`, fullPage: false });
        }
      }
      await page.evaluate(() => window.scrollTo(0, 1200)).catch(() => {});
      await page.waitForTimeout(1400);
      await page.screenshot({ path: `${OUT}/post-a-${name}-${tag}-fold2.png`, fullPage: false });
      console.log(`OK ${name} ${tag}`);
    } catch (e) {
      console.log(`FAIL ${name} ${tag}: ${e.message}`);
    }
  }
  await ctx.close();
}

await shoot(
  [['/browse', 'browse'], ['/explore', 'explore']],
  { width: 1440, height: 900 },
  '1440',
);
await shoot(
  [['/browse', 'browse'], ['/explore', 'explore']],
  { width: 390, height: 844 },
  '390',
);
await browser.close();
console.log('DONE');
