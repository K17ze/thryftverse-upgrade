import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

// Requires the isolated real registrar + seeded embedded PostgreSQL at3016.
// Only ancillary unrelated APIs are intercepted. Search rows, facets and
// histograms read real SQL; explicit failure/delay scenarios are controlled.
const base = 'http://127.0.0.1:3014';
const api = 'http://127.0.0.1:3016';
const output = '../.flagship/oct11-catalogue';
mkdirSync(output, { recursive: true });
const browser = await chromium.launch();
const results = [];
async function run(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', colorScheme: 'light' });
  await context.addInitScript(() => {
    localStorage.setItem('thryftverse.web.store', JSON.stringify({ state: { hasSeenOnboarding: true }, version: 0 }));
    localStorage.setItem('thryftverse.web.settings-prefs', JSON.stringify({ state: { ageConfirmedAt: '2026-10-11T00:00:00Z', appearance: 'system' }, version: 0 }));
  });
  let failFacets = false;
  let holdFacets = false;
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const requests = [];
  await context.route(`${api}/api/v1/**`, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice('/api/v1'.length);
    const headers = { 'Access-Control-Allow-Origin': base, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'authorization,content-type,x-request-id,idempotency-key', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (['/search/listings', '/search/facets', '/search/price-histogram'].includes(path)) {
      requests.push({ path, search: url.search });
      if (path === '/search/facets' && failFacets) return route.fulfill({ status: 503, headers, contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'CONTROLLED_READ_FAILURE' }) });
      if (path === '/search/facets' && holdFacets) await held;
      return route.continue();
    }
    let body = { ok: true, items: [], entries: [], conversations: [], categories: [], count: 0, unreadCount: 0, total: 0 };
    if (path === '/users/me') body = { ok: true, user: null };
    if (path === '/taxonomy/category-directory') body = { ok: true, categories: [{ id: 'women', slug: 'women', name: 'Womenswear', children: [] }] };
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(`${base}/search?q=coat`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('heading', { level: 1 }).getByText('(36 results)', { exact: true }).waitFor({ timeout: 60000 });
    const sheet = width < 1024;
    if (sheet) await page.getByRole('button', { name: 'Filters', exact: true }).click();
    const scope = sheet ? page.getByRole('dialog', { name: 'Filters' }) : page.getByRole('complementary', { name: 'Refinements' });
    const nike = sheet ? scope.getByRole('button', { name: /^Nike \(31\)$/ }) : scope.getByRole('checkbox', { name: /^Nike 31$/ });
    const adidas = sheet ? scope.getByRole('button', { name: /^Adidas \(1\)$/ }) : scope.getByRole('checkbox', { name: /^Adidas 1$/ });
    await nike.waitFor();
    await page.screenshot({ path: `${output}/unfiltered-${width}.png` });
    await nike.click();
    await page.getByRole('heading', { level: 1 }).getByText('(31 results)', { exact: true }).waitFor();
    await adidas.waitFor();
    assert.equal(await nike.getAttribute(sheet ? 'aria-pressed' : 'aria-checked'), 'true');
    await page.screenshot({ path: `${output}/selected-catalogue-${width}.png` });
    if (sheet) { await scope.getByRole('button', { name: /See 31 results/ }).click(); }
    const facetRequests = () => requests.filter((request) => request.path === '/search/facets').length;
    const beforePage = facetRequests();
    await page.getByRole('link', { name: 'Page 2', exact: true }).click();
    await page.waitForURL((url) => url.searchParams.get('page') === '2');
    await page.getByRole('heading', { level: 1 }).getByText('(31 results)', { exact: true }).waitFor();
    assert.equal(facetRequests(), beforePage, 'page changes reuse the independent facet query');
    await page.getByRole('button', { name: /Best match/ }).click();
    await page.getByRole('option', { name: 'Price: Low to High', exact: true }).click();
    await page.waitForURL((url) => url.searchParams.get('sort') === 'price-asc');
    await page.getByRole('heading', { level: 1 }).getByText('(31 results)', { exact: true }).waitFor();
    assert.equal(facetRequests(), beforePage, 'sort changes reuse the same facet query');
    if (sheet) await page.getByRole('button', { name: /Filters/ }).click();
    await adidas.waitFor();
    const audits = [];
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForFunction((theme) => document.documentElement.dataset.theme === theme, theme);
      await page.evaluate(async () => { await new Promise(requestAnimationFrame); await Promise.all(document.getAnimations().filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().iterations)).map((animation) => animation.finished.catch(() => {}))); });
      await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
      const violations = await page.evaluate(async () => (await window.axe.run(document.querySelector('[role="dialog"]') ?? document.querySelector('main'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag22aa'] } })).violations.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => node.html) })));
      assert.deepEqual(violations, []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      await page.screenshot({ path: `${output}/catalogue-${width}-${theme}.png` });
      audits.push({ theme, violations });
    }
    if (width === 1440) {
      holdFacets = true;
      await adidas.click();
      await scope.getByText('Updating brand and size options…', { exact: true }).waitFor();
      await scope.getByRole('checkbox', { name: /^Nike Count unavailable$/ }).locator('[aria-label="Count unavailable"]').waitFor();
      release(); holdFacets = false;
      await scope.getByText('Other counts use loaded results.', { exact: false }).waitFor();
      await page.getByRole('heading', { level: 1 }).getByText('(32 results)', { exact: true }).waitFor();
      failFacets = true;
      await scope.getByRole('checkbox', { name: /^nike 1$/ }).click();
      await scope.getByRole('button', { name: 'Retry options', exact: true }).waitFor({ timeout: 90000 });
      assert.match(await page.getByRole('heading', { level: 1 }).innerText(), /33 results/);
      assert.equal(await scope.getByRole('checkbox', { name: /^Nike Count unavailable$/ }).getAttribute('aria-checked'), 'true');
      await page.screenshot({ path: `${output}/facet-error-grid-retained-${width}.png` });
      failFacets = false;
      await scope.getByRole('button', { name: 'Retry options', exact: true }).click();
      await nike.waitFor();
      assert.equal(await nike.getAttribute('aria-checked'), 'true');
      await page.getByRole('list', { name: 'Active filters' }).getByRole('listitem').filter({ hasText: /^Nike\s*— brand filter$/ }).getByRole('button', { name: 'Remove', exact: true }).click();
      await page.waitForURL((url) => url.searchParams.get('brand') === 'Adidas,nike');
      await page.getByRole('heading', { level: 1 }).getByText('(2 results)', { exact: true }).waitFor();
      assert.equal(await scope.getByRole('checkbox', { name: /^nike 1$/ }).getAttribute('aria-checked'), 'true');
      await nike.click();
      await page.getByRole('heading', { level: 1 }).getByText('(33 results)', { exact: true }).waitFor();
      await context.setOffline(true);
      await scope.getByRole('checkbox', { name: /^S 32$/ }).click();
      await scope.getByText('You’re offline. Options update when you reconnect.', { exact: true }).waitFor();
      assert.equal(await scope.getByRole('checkbox', { name: /^S Count unavailable$/ }).getAttribute('aria-checked'), 'true');
      await page.screenshot({ path: `${output}/offline-selected-${width}.png` });
      await context.setOffline(false);
      await page.getByRole('heading', { level: 1 }).getByText('(32 results)', { exact: true }).waitFor();
      await nike.waitFor();
      assert.equal(await scope.getByRole('checkbox', { name: /^S 32$/ }).getAttribute('aria-checked'), 'true');
    }
    assert.deepEqual(errors, []);
    results.push({ width, audits, requests, realSeededHandler: true, otherBrandRetained: true, pageAndSortReuse: true, delayedAndFailedFacetReadVerified: width === 1440, offlineReconnectVerified: width === 1440 });
    console.log(`PASS seeded catalogue browser ${width}`);
  } catch (error) {
    writeFileSync(`${output}/failure.json`, JSON.stringify({ width, error: String(error), url: page.url(), text: await page.locator('body').innerText(), requests, errors }, null, 2));
    await page.screenshot({ path: `${output}/failure.png` });
    throw error;
  } finally { release(); await context.close(); }
}
try { for (const width of [1024, 1440, 1920, 900]) await run(width); }
finally { writeFileSync(`${output}/browser-results.json`, JSON.stringify(results, null, 2)); await browser.close(); }
