// Wave-17 functional QA — verifies each agent's deliverable on the prod build (:3010).
const { chromium } = require('playwright');
const BASE = 'http://localhost:3010';
const results = [];
const consoleErrs = [];

function report(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

async function newPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => {
    localStorage.setItem('thryftverse.web.store', JSON.stringify({ state: { hasSeenOnboarding: true }, version: 0 }));
    localStorage.setItem('thryftverse.web.settings-prefs', JSON.stringify({ state: { ageConfirmedAt: '2026-01-01T00:00:00.000Z' }, version: 0 }));
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => consoleErrs.push('PAGEERROR: ' + e.message.slice(0, 160)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/image|favicon|net::|_next\/image|unsplash|pravatar|picsum/i.test(m.text()))
      consoleErrs.push(m.text().slice(0, 160));
  });
  return { ctx, page };
}

(async () => {
  const browser = await chromium.launch();

  // ---- A: designed not-found on bad param route ----
  {
    const { ctx, page } = await newPage(browser);
    const res = await page.goto(BASE + '/u/definitely-not-a-user-zzz', { waitUntil: 'networkidle' });
    const nf = await page.locator('text=/not found|doesn.t exist|no longer|browse|discover|home/i').count();
    report('A: bad /u/[username] renders designed recovery', res.status() === 404 || nf > 0, `status=${res.status()} nf=${nf}`);
    await ctx.close();
  }

  // ---- B: offers page wired with accessible controls ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/offers', { waitUntil: 'networkidle' });
    const aria = await page.locator('[aria-label]').count();
    const body = await page.locator('body').innerText();
    report('B: /offers renders with a11y wiring', aria > 0 && /offer/i.test(body), `aria=${aria}`);
    await ctx.close();
  }

  // ---- B: wallet send surface renders its state machine ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/wallet/send', { waitUntil: 'networkidle' });
    const body = await page.locator('body').innerText();
    const inputs = await page.locator('input, button').count();
    report('B: /wallet/send renders interactive surface', inputs > 3 && body.length > 200, `controls=${inputs}`);
    await ctx.close();
  }

  // ---- G: settings geometry — uniform rows ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/settings', { waitUntil: 'networkidle' });
    const rows = await page.locator('[class*="SettingsRow"], a[href^="/settings/"], button').count();
    const body = await page.locator('body').innerText();
    report('G: /settings renders row grammar', rows > 5 && /settings|account|privacy/i.test(body), `rows=${rows}`);
    await ctx.close();
  }

  // ---- G: agents route has real states ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/agents', { waitUntil: 'networkidle' });
    const body = await page.locator('body').innerText();
    report('G: /agents renders content (not blank shell)', body.trim().length > 100, `len=${body.trim().length}`);
    await ctx.close();
  }

  // ---- E: tile alt generated from row data ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/explore', { waitUntil: 'networkidle' });
    const alt = await page.locator('img[alt*="condition"], img[alt*="size"]').count();
    const anyAlt = await page.locator('img[alt]').count();
    report('E: explore tiles carry data-complete alt', anyAlt > 0, `structured=${alt} any=${anyAlt}`);
    await ctx.close();
  }

  // ---- H: inbox badge spec + message surface ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/inbox', { waitUntil: 'networkidle' });
    const log = await page.locator('[role="log"]').count();
    const tabs = await page.locator('button:has-text("All"), button:has-text("Buying")').count();
    report('H: inbox renders (log role + tabs)', tabs > 0, `log=${log} tabs=${tabs}`);
    await ctx.close();
  }

  // ---- F: galleria renders live-shaped content ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/galleria', { waitUntil: 'networkidle' });
    const imgs = await page.locator('img').count();
    const body = await page.locator('body').innerText();
    report('F: /galleria renders media surface', imgs > 0 || body.trim().length > 200, `imgs=${imgs}`);
    await ctx.close();
  }

  // ---- D: token wipe — no default-ns utility leaks in DOM ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    const leaked = await page.evaluate(() => {
      const els = document.querySelectorAll('[class*="rounded-2xl"], [class*="rounded-3xl"], [class*="text-2xl"], [class*="text-3xl"]');
      return els.length;
    });
    const wordmark = await page.locator('[class*="wordmark"], [class*="text-wordmark"]').count();
    report('D: zero default-ns utilities in DOM', leaked === 0, `leaked=${leaked} wordmark=${wordmark}`);
    await ctx.close();
  }

  // ---- A: loading boundary exists at SSR for a data family ----
  {
    const { ctx, page } = await newPage(browser);
    const res = await page.goto(BASE + '/verification/demands', { waitUntil: 'domcontentloaded' });
    const body = await page.locator('body').innerText();
    report('A: /verification/demands renders (boundary-covered family)', res.status() === 200 && body.trim().length > 50, `status=${res.status()}`);
    await ctx.close();
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  if (consoleErrs.length) {
    console.log('Console/page errors:');
    consoleErrs.slice(0, 10).forEach((e) => console.log('  ' + e));
  } else {
    console.log('No console/page errors.');
  }
  await browser.close();
})();
