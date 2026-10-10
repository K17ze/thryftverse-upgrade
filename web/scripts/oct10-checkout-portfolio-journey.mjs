import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:3014';
const api = 'http://127.0.0.1:3016';
const output = '../.flagship/oct10-next/browser'; mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true }); const results = [];
const user = { id: 'qa-buyer', username: 'portfolio_qa', displayName: 'Portfolio QA', role: 'user', createdAt: '2026-10-10T00:00:00Z' };
const holding = { assetId: 'owned-outside-page', title: 'Owned archival jacket', totalUnits: 5, unitPriceGbp: 22, costBasisGbp: 100, marketValueGbp: 110, unrealisedPnlGbp: 10, imageUrl: null, markBasis: 'last_trade' };
const order = { id: 'qa-order', listingId: 'qa-listing', buyerId: user.id, sellerId: 'qa-seller', status: 'created', totalGbp: 25.7, subtotalGbp: 20, listSubtotalGbp: 20, buyerProtectionFeeGbp: 1.7, postageFeeGbp: 4, addressId: 1, shippingCarrierId: 'royal', verificationRequested: false, paymentMethodId: null, createdAt: '2026-10-10T00:00:00Z' };

async function scenario(name, path, serve, verify, width = 1440) {
  if (process.env.QA_SCENARIO && !name.includes(process.env.QA_SCENARIO)) return;
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
  await context.addInitScript((id) => {
    localStorage.setItem('thryftverse.auth.session.v1', JSON.stringify({ accessToken: 'controlled-qa', refreshToken: 'controlled-qa', userId: id }));
    localStorage.setItem('thryftverse.web.account-identity', id);
    localStorage.setItem('thryftverse.web.store', JSON.stringify({ state: { hasSeenOnboarding: true }, version: 0 }));
    localStorage.setItem('thryftverse.web.settings-prefs', JSON.stringify({ state: { ageConfirmedAt: '2026-10-10T00:00:00Z', appearance: 'system' }, version: 0 }));
  }, user.id);
  const requests = []; const errors = [];
  await context.route(`${api}/api/v1/**`, async (route) => {
    const url = new URL(route.request().url()); const path = url.pathname.split('/api/v1')[1];
    requests.push({ path, method: route.request().method(), body: route.request().postDataJSON() });
    const headers = { 'Access-Control-Allow-Origin': base, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'authorization,content-type,x-request-id,idempotency-key', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const reply = (body, status = 200) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/users/me') return reply({ ok: true, user });
    if (await serve(path, reply, route)) return;
    if (path.includes('/stream')) return route.abort();
    return reply({ ok: true, items: [], orders: [], holdings: [], entries: [], categories: [], following: [], itemIds: [], searches: [], conversations: [], count: 0, unreadCount: 0, hasMore: false, nextOffset: null, nextCursor: null });
  });
  const page = await context.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(() => document.querySelector('main h1') || location.pathname === '/onboarding', { timeout: 60000 });
    if (new URL(page.url()).pathname === '/onboarding') {
      await page.getByRole('button', { name: /18 or older/ }).click();
      await page.waitForURL((url) => url.pathname !== '/onboarding');
      await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
    }
    await verify(page, requests);
    await page.waitForFunction(() => document.querySelectorAll('main .skeleton').length === 0, null, { timeout: 60000 });
    const audits = [];
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme);
      await page.evaluate(async () => { await new Promise(requestAnimationFrame); await Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().iterations)).map((a) => a.finished.catch(() => {}))); });
      await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
      const violations = await page.evaluate(async () => (await window.axe.run('main', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag22aa'] } })).violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => ({ html: n.html, reason: n.failureSummary })) })));
      assert.deepEqual(violations, [], `${name} ${theme} automated accessibility`);
      const geometry = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth, headingY: document.querySelector('main h1').getBoundingClientRect().y }));
      assert.ok(geometry.overflow <= 1, `${name} horizontal overflow`); audits.push({ theme, geometry, violations });
      await page.screenshot({ path: `${output}/${name.replaceAll(' ', '-')}-${width}-${theme}.png` });
    }
    assert.deepEqual(errors, []); results.push({ name, width, audits, requests }); console.log(`PASS ${name} ${width}`);
  } catch (error) {
    writeFileSync(`${output}/failure.json`, JSON.stringify({ name, error: String(error), url: page.url(), text: await page.locator('main').innerText().catch(() => ''), requests, errors }, null, 2));
    await page.screenshot({ path: `${output}/failure.png` });
    throw error;
  } finally { await context.close(); }
}

const portfolioServe = (payload, fail = false) => async (path, reply) => {
  if (path === '/co-own/portfolio') { await reply(payload, fail ? 503 : 200); return true; }
  return false;
};
try {
  let releasePortfolio; const portfolioHold = new Promise((resolve) => { releasePortfolio = resolve; });
  await scenario('portfolio loading preserves useful geometry', '/co-own/portfolio', async (path, reply) => {
    if (path === '/co-own/portfolio') { await portfolioHold; await reply({ ok: true, holdings: [holding], partial: false }); return true; } return false;
  }, async (page) => {
    await page.getByRole('status', { name: 'Loading positions', exact: true }).waitFor();
    assert.equal(await page.getByText('No positions yet', { exact: true }).count(), 0);
    await page.screenshot({ path: `${output}/portfolio-loading-before-resolution.png` });
    releasePortfolio(); await page.getByRole('link', { name: 'Open Owned archival jacket market' }).waitFor();
  });
  await scenario('owned holding outside catalogue', '/co-own/portfolio', portfolioServe({ ok: true, holdings: [holding], partial: false }), async (page) => {
    await page.getByRole('link', { name: 'Open Owned archival jacket market' }).waitFor();
    assert.match(await page.locator('main').innerText(), /£110\.00/); assert.equal(await page.getByText('No positions yet', { exact: true }).count(), 0);
    assert.equal(await page.getByRole('link', { name: 'Open Owned archival jacket market' }).getAttribute('href'), '/co-own/owned-outside-page');
  });
  await scenario('partial holdings are never empty', '/co-own/portfolio', portfolioServe({ ok: true, holdings: [], partial: true }), async (page) => {
    await page.getByText('Holdings are incomplete.', { exact: false }).waitFor();
    assert.equal(await page.getByText('No positions yet', { exact: true }).count(), 0);
    assert.equal(await page.locator('section[aria-label="Portfolio summary"] p.text-screen-title').innerText(), '—');
  });
  await scenario('missing valuations remain unknown', '/co-own/portfolio', portfolioServe({ ok: true, holdings: [{ ...holding, unitPriceGbp: null, marketValueGbp: null, unrealisedPnlGbp: null }], partial: false }), async (page) => {
    await page.getByRole('link', { name: 'Open Owned archival jacket market' }).waitFor();
    await page.getByText('Some holdings have no reported value.').waitFor();
    assert.equal(await page.getByText('£110.00', { exact: true }).count(), 0);
  }, 1024);
  let fail = true;
  await scenario('failed holdings retry recovers', '/co-own/portfolio', async (path, reply) => {
    if (path === '/co-own/portfolio') { await reply(fail ? { ok: false, error: 'Controlled read unavailable' } : { ok: true, holdings: [holding], partial: false }, fail ? 503 : 200); return true; } return false;
  }, async (page) => {
    await page.getByText('Couldn’t refresh your holdings.', { exact: false }).waitFor({ timeout: 60000 });
    assert.equal(await page.getByText('No positions yet', { exact: true }).count(), 0);
    fail = false; await page.getByRole('button', { name: 'Try again', exact: true }).first().click();
    await page.getByRole('link', { name: 'Open Owned archival jacket market' }).waitFor();
  });
  await scenario('genuine complete empty portfolio', '/co-own/portfolio', portfolioServe({ ok: true, holdings: [], partial: false }), async (page) => { await page.getByText('No positions yet', { exact: true }).waitFor(); });
  await scenario('offline portfolio retains acknowledged holdings', '/co-own/portfolio', portfolioServe({ ok: true, holdings: [holding], partial: false }), async (page) => {
    await page.getByRole('link', { name: 'Open Owned archival jacket market' }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('main .skeleton').length === 0);
    await page.context().setOffline(true);
    await page.getByText('You’re offline. These are the last loaded holdings.').waitFor();
    assert.match(await page.locator('main').innerText(), /£110\.00/);
  });

  let release; const delayed = new Promise((r) => { release = r; }); let address2Requested = false;
  const checkoutServe = async (path, reply, route) => {
    if (path === '/orders/qa-order') { await reply({ ok: true, order }); return true; }
    if (path === '/listings/qa-listing') { await reply({ ok: true, listing: { id: 'qa-listing', title: 'Linen shirt', sellerId: 'qa-seller', sellerUsername: 'linencloset', priceGbp: 20, category: 'Women', condition: 'Very good', status: 'active', shippingPayer: 'buyer', imageUrl: null } }); return true; }
    if (path === `/users/${user.id}/addresses`) { await reply({ ok: true, items: [1, 2].map((id) => ({ id, userId: user.id, name: id === 1 ? 'Home' : 'Studio', street: `${id} Test Street`, city: 'London', postcode: id === 1 ? 'SW1A 1AA' : 'E1 1AA', isDefault: id === 1 })) }); return true; }
    if (path.includes('/position')) { await reply({ ok: true, balances: { userIze: 1000, availableIze: 1000, reservedForOrders: 0 } }); return true; }
    if (path === '/shipping/quote') {
      const data = route.request().postDataJSON(); if (data.addressId === 2) { address2Requested = true; await delayed; }
      await reply({ ok: true, quotes: [{ quoteId: `quote-${data.addressId}`, carrierId: 'royal', label: 'Tracked', priceFromGbp: data.addressId === 2 ? 8 : 4, etaMinDays: 2, etaMaxDays: 3, tracking: true, live: true }] }); return true;
    }
    if (path === '/payments/intents') { await reply({ ok: false, code: 'CHECKOUT_TOTAL_CHANGED', error: 'The order total changed. Review the unpaid order before paying.' }, 409); return true; }
    return false;
  };
  await scenario('checkout address quotes fail closed', '/checkout?order=qa-order', checkoutServe, async (page, requests) => {
    const pay = page.getByRole('button', { name: /^Place order/, exact: false }).first(); await pay.waitFor(); await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some((b) => b.textContent.startsWith('Place order') && !b.disabled));
    await page.getByRole('button', { name: /Delivery address:.*edit/ }).click(); await page.getByRole('radio', { name: /Studio/ }).click();
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).filter((b) => b.textContent.startsWith('Place order')).every((b) => b.disabled));
    assert.ok(address2Requested); assert.equal(requests.filter((r) => r.path === '/payments/intents').length, 0);
    release(); await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some((b) => b.textContent.startsWith('Place order') && !b.disabled));
    assert.match(await page.locator('main').innerText(), /£29\.70/);
  });
  await scenario('checkout changed total review', '/checkout?order=qa-order', checkoutServe, async (page, requests) => {
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some((b) => b.textContent.startsWith('Place order') && !b.disabled));
    await page.getByRole('button', { name: /^Place order/ }).first().click();
    await page.getByRole('button', { name: 'Review unpaid orders' }).waitFor();
    assert.equal(requests.find((r) => r.path === '/payments/intents' && r.method === 'POST').body.expectedTotalGbp, 25.7);
    assert.equal(await page.getByText('Try again', { exact: true }).count(), 0);
    assert.ok(await page.getByRole('button', { name: /^Place order/ }).first().isDisabled());
  });
} finally { writeFileSync(`${output}/results.json`, JSON.stringify(results, null, 2)); await browser.close(); }
