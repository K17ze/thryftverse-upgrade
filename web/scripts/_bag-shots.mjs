import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
mkdirSync('qa-shots/wave9', { recursive: true });

const seed = () => {
  try {
    const key = 'thryftverse.web.store';
    const raw = localStorage.getItem(key);
    const s = raw ? JSON.parse(raw) : { version: 0, state: {} };
    s.state = {
      ...(s.state ?? {}),
      hasSeenOnboarding: true,
      bag: [
        { listingId: 'l1', addedAt: new Date().toISOString() },
        { listingId: 'l3', addedAt: new Date().toISOString() },
      ],
    };
    localStorage.setItem(key, JSON.stringify(s));
    const pk = 'thryftverse.web.settings-prefs';
    const pr = localStorage.getItem(pk);
    const ps = pr ? JSON.parse(pr) : { version: 0, state: {} };
    ps.state = { ...(ps.state ?? {}), ageConfirmedAt: new Date().toISOString() };
    localStorage.setItem(pk, JSON.stringify(ps));
  } catch {}
};

const browser = await chromium.launch();
for (const [vp, tag] of [
  [{ width: 1440, height: 1400 }, 'd'],
  [{ width: 390, height: 844 }, 'm'],
]) {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: 'dark' });
  await ctx.addInitScript(seed);
  const page = await ctx.newPage();
  for (const [route, name] of [
    ['/bag', 'bag-full'],
    ['/checkout', 'checkout-full'],
  ]) {
    await page.goto(`http://localhost:3010${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2500);
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.screenshot({ path: `qa-shots/wave9/${name}-${tag}.png`, fullPage: tag === 'd' });
    console.log('OK', `${name}-${tag}`);
  }
  await ctx.close();
}
await browser.close();
