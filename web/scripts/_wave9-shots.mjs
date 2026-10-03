import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = 'http://localhost:3010';
const OUT = 'qa-shots/wave9';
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

const DESKTOP = [
  ['/checkout', 'checkout'],
  ['/bag', 'bag'],
  ['/orders/ord-1050', 'order-detail'],
  ['/orders/ord-1050/receipt', 'order-receipt'],
  ['/inbox/c1', 'inbox-thread'],
  ['/item/l19', 'pdp-sold'],
  ['/auth/login', 'auth-login'],
  ['/auth/signup', 'auth-signup'],
  ['/help', 'help'],
  ['/support', 'support'],
  ['/buyer-protection', 'buyer-protection'],
  ['/about', 'about'],
  ['/categories', 'categories'],
  ['/collection/col-tailoring', 'collection'],
  ['/moodboards', 'moodboards'],
  ['/outfits', 'outfits'],
  ['/search/visual', 'search-visual'],
  ['/search/chat', 'search-chat'],
  ['/seller-hub/analytics', 'sh-analytics'],
  ['/seller-hub/listings', 'sh-listings'],
  ['/seller-hub/fulfilment', 'sh-fulfilment'],
  ['/seller-hub/earnings', 'sh-earnings'],
  ['/nonexistent-xyz', 'not-found'],
];

const MOBILE = [
  ['/checkout', 'checkout'],
  ['/inbox/c1', 'inbox-thread'],
  ['/item/l19', 'pdp-sold'],
  ['/orders/ord-1050', 'order-detail'],
  ['/auth/login', 'auth-login'],
  ['/help', 'help'],
];

const browser = await chromium.launch();

async function shoot(routes, vp, tag) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, colorScheme: 'dark' });
  await ctx.addInitScript(seed);
  const page = await ctx.newPage();
  for (const [route, name] of routes) {
    try {
      await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2200);
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      await page.screenshot({ path: `${OUT}/${name}-${tag}.png` });
      console.log('OK', `${name}-${tag}`);
    } catch (e) {
      console.log('FAIL', `${name}-${tag}`, String(e).slice(0, 120));
    }
  }
  await ctx.close();
}

await shoot(DESKTOP, { width: 1440, height: 900 }, 'd');
await shoot(MOBILE, { width: 390, height: 844 }, 'm');
await browser.close();
console.log('DONE');
