// Wave-38 live-mode route smoke — visits routes on a DATA_MODE=live dev
// server against the real backend (:4000), records HTTP status, console
// errors, page errors, failed API calls, and takes a screenshot per route.
// Runs two passes: guest and authenticated (seeded user marie@seed.test).
//
// Usage: BASE_URL=http://localhost:3024 API_BASE=http://localhost:4000 \
//        SHOT_DIR=../research/audit-views/wave38-live node scripts/live-smoke.mjs
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const BASE = process.env.BASE_URL ?? 'http://localhost:3024';
const API = process.env.API_BASE ?? 'http://localhost:4000';
const SHOT_DIR = resolve(
  new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
  process.env.SHOT_DIR ?? '../../research/audit-views/wave38-live',
);
mkdirSync(SHOT_DIR, { recursive: true });

// Seeded ids discovered against the live API (see report for provenance).
const ITEM = 'seed_l15';            // Chanel Classic Flap — seller seed_u2
const USER = 'mariefullery';        // seed_u1
const AUCTION = 'a_1786501015189_7203'; // settled auction on seed_l4
const MOODBOARD = 'e9998f8c-f616-4247-9f2b-16b19af5b59c'; // marie's (private)
const REPLAY = 'sess_doesnotexist'; // no seeded live sessions — 404-path probe

const ROUTES = [
  '/', '/browse', '/explore', '/search?q=vintage',
  `/item/${ITEM}`, '/auctions', `/auctions/${AUCTION}`,
  '/live', `/live/${REPLAY}/replay`,
  '/pulse', '/bag', '/saved', '/wallet', '/inbox',
  '/seller-hub', `/u/${USER}`, `/moodboard/${MOODBOARD}`,
  '/notifications', '/orders', '/sell', '/settings',
];

// ── login: seeded user → session payload for localStorage injection ──
async function login() {
  const res = await fetch(`${API}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'marie@seed.test', password: 'seed12345' }),
  });
  const body = await res.json();
  if (!body.ok) throw new Error(`login failed: ${JSON.stringify(body)}`);
  return {
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
    accessTokenExpiresInSeconds: body.accessTokenExpiresInSeconds,
    refreshTokenExpiresAt: body.refreshTokenExpiresAt,
    userId: body.user.id,
  };
}

const session = await login().catch((e) => {
  console.log(`LOGIN-FAIL ${e.message}`);
  return null;
});
console.log(`session: ${session ? `acquired (userId=${session.userId})` : 'NONE — guest pass only'}`);

const browser = await chromium.launch();

async function runPass(label, authed) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(([sess]) => {
    try {
      // Same onboarding/age gates the fixture smoke bypasses.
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
      if (sess) {
        localStorage.setItem('thryftverse.auth.session.v1', JSON.stringify(sess));
      }
    } catch {}
  }, [authed ? session : null]);

  const page = await ctx.newPage();
  const out = [];
  for (const route of ROUTES) {
    const errors = [];
    const apiFails = [];
    const onConsole = (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 200));
    };
    const onPageErr = (e) => errors.push(`PAGEERR ${String(e).slice(0, 200)}`);
    const onResp = (r) => {
      const u = r.url();
      if (u.startsWith(API) && r.status() >= 400) {
        apiFails.push(`${r.status()} ${u.replace(API, '')}`.slice(0, 180));
      }
    };
    page.on('console', onConsole);
    page.on('pageerror', onPageErr);
    page.on('response', onResp);
    const t0 = Date.now();
    const res = await page
      .goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
      .catch((e) => (errors.push(`NAV ${String(e).slice(0, 120)}`), null));
    await page.waitForTimeout(2500);
    const ms = Date.now() - t0;
    const status = res ? res.status() : 'NAV-FAIL';
    // Honesty probe — first ~160 chars of visible body text.
    let snippet = '';
    try {
      snippet = (await page.locator('body').innerText({ timeout: 3000 }))
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 160);
    } catch {}
    const safe = route.replace(/[/?=&]/g, '_') || 'root';
    const shot = `${label}${safe}.png`;
    await page.screenshot({ path: `${SHOT_DIR}/${shot}` }).catch(() => {});
    out.push({
      route, status, ms, shot,
      snippet,
      consoleErrors: errors.slice(0, 6),
      apiFailures: [...new Set(apiFails)].slice(0, 8),
    });
    page.off('console', onConsole);
    page.off('pageerror', onPageErr);
    page.off('response', onResp);
  }
  await ctx.close();
  return out;
}

const guest = await runPass('guest-', false);
const authed = session ? await runPass('authed-', true) : [];

const report = { base: BASE, api: API, at: new Date().toISOString(), guest, authed };
writeFileSync(`${SHOT_DIR}/results.json`, JSON.stringify(report, null, 2));

const fmt = (rows) =>
  rows
    .map((r) => {
      const flag = r.status === 200 ? 'OK ' : 'BAD';
      const e = r.consoleErrors.length ? ` cerr=${r.consoleErrors.length}` : '';
      const a = r.apiFailures.length ? ` apifail=${r.apiFailures.length}` : '';
      return `${flag} ${String(r.status).padEnd(7)} ${String(r.ms).padStart(6)}ms ${r.route}${e}${a}`;
    })
    .join('\n');

console.log('\n── GUEST ──\n' + fmt(guest));
if (authed.length) console.log('\n── AUTHED ──\n' + fmt(authed));
console.log('\n── detail ──');
for (const r of [...guest.map((x) => ({ ...x, pass: 'guest' })), ...authed.map((x) => ({ ...x, pass: 'authed' }))]) {
  if (!r.consoleErrors.length && !r.apiFailures.length) continue;
  console.log(`\n[${r.pass}] ${r.route}`);
  r.consoleErrors.forEach((e) => console.log(`   cerr: ${e}`));
  r.apiFailures.forEach((e) => console.log(`   api:  ${e}`));
}
await browser.close();
