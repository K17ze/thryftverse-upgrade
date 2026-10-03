import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
mkdirSync('qa-shots/wave9', { recursive: true });

const seed = () => {
  try {
    const key = 'thryftverse.web.store';
    const s = JSON.parse(localStorage.getItem(key) || '{"version":0,"state":{}}');
    s.state = { ...(s.state ?? {}), hasSeenOnboarding: true };
    localStorage.setItem(key, JSON.stringify(s));
    const pk = 'thryftverse.web.settings-prefs';
    const ps = JSON.parse(localStorage.getItem(pk) || '{"version":0,"state":{}}');
    ps.state = { ...(ps.state ?? {}), ageConfirmedAt: new Date().toISOString() };
    localStorage.setItem(pk, JSON.stringify(ps));
  } catch {}
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
await ctx.addInitScript(seed);
const page = await ctx.newPage();
for (const [route, name] of [
  ['/item/l3', 'pdp-full'],
  ['/', 'home-full'],
  ['/explore', 'explore-full'],
]) {
  await page.goto(`http://localhost:3010${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2500);
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.screenshot({ path: `qa-shots/wave9/${name}-d.png`, fullPage: true });
  console.log('OK', name);
}
await browser.close();
