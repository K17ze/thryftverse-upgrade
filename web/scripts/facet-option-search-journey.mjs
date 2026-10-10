import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:3014';
const api = 'http://127.0.0.1:3016';
const output = '../.flagship/oct10-facets'; mkdirSync(output, { recursive: true });
const brands = ['A.P.C.', 'Acne Studios', 'Arket', 'COS', 'Comme des Garçons', 'GANNI', 'Isabel Marant', 'Margaret Howell', 'Ralph Lauren', 'Toteme'];
const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'UK 8', 'UK 10', 'UK 12', 'UK 14'];
const rows = brands.map((brand, index) => ({ id: `facet-${index}`, title: `${brand} linen shirt`, brand, size: sizes[index], priceGbp: 30 + index, category: 'Women', condition: 'Very good', sellerId: 'facet-seller', sellerUsername: 'linencloset', status: 'active', imageUrl: null }));
const browser = await chromium.launch(); const results = [];
async function run(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    localStorage.setItem('thryftverse.web.store', JSON.stringify({ state: { hasSeenOnboarding: true }, version: 0 }));
    localStorage.setItem('thryftverse.web.settings-prefs', JSON.stringify({ state: { ageConfirmedAt: '2026-10-10T00:00:00Z', appearance: 'system' }, version: 0 }));
  });
  const requests = []; const errors = [];
  let holdFiltered = false;
  let failCatalogue = false;
  let releaseFiltered;
  const filteredHold = new Promise((resolve) => { releaseFiltered = resolve; });
  await context.route(`${api}/api/v1/**`, async (route) => {
    const url = new URL(route.request().url()); const path = url.pathname.split('/api/v1')[1];
    if (route.request().method() !== 'OPTIONS') requests.push(url.pathname + url.search);
    const headers = { 'Access-Control-Allow-Origin': base, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'authorization,content-type,x-request-id,idempotency-key', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    let body = { ok: true, items: [], categories: [], entries: [], conversations: [], count: 0, unreadCount: 0, total: 0, nextCursor: null };
    if (path === '/search/facets') {
      const chosenBrands = url.searchParams.get('brands')?.split(',').map(decodeURIComponent) ?? [];
      const chosenSizes = url.searchParams.get('sizes')?.split(',').map(decodeURIComponent) ?? [];
      const options = (dimension, selected, otherDimension, otherSelected) => [...new Set(rows.filter((row) => !otherSelected.length || otherSelected.includes(row[otherDimension])).map((row) => row[dimension]))].map((value) => ({ value, label: value, count: rows.filter((row) => row[dimension] === value && (!otherSelected.length || otherSelected.includes(row[otherDimension]))).length }));
      body = { ok: true, scope: 'filtered_catalogue', countMeaning: 'all_other_supported_filters', groups: {
        brands: { options: options('brand', chosenBrands, 'size', chosenSizes), matchLeg: 'primary', truncated: false },
        sizes: { options: options('size', chosenSizes, 'brand', chosenBrands), matchLeg: 'primary', truncated: false },
      } };
    }
    if (path === '/users/me') body = { ok: true, user: null };
    if (path === '/search/listings' || path === '/listings') {
      if (failCatalogue && url.searchParams.get('limit') === '24') return route.fulfill({ status: 503, headers, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Controlled search read failure' }) });
      const selectedBrands = url.searchParams.get('brands')?.split(',').map((value) => decodeURIComponent(value).toLowerCase()) ?? [];
      const selectedSizes = url.searchParams.get('sizes')?.split(',').map((value) => decodeURIComponent(value).toLowerCase()) ?? [];
      const filtered = rows.filter((row) => (!selectedBrands.length || selectedBrands.includes(row.brand.toLowerCase())) && (!selectedSizes.length || selectedSizes.includes(row.size.toLowerCase())));
      if (selectedBrands.length && holdFiltered) await filteredHold;
      body = { ok: true, items: filtered, total: filtered.length, nextCursor: null };
    }
    if (path === '/search/price-histogram') body = { ok: true, buckets: [], total: rows.length, minGbp: 30, maxGbp: 39 };
    await route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  const page = await context.newPage(); page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(`${base}/search?q=linen`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(() => document.querySelector('main h1') || location.pathname === '/onboarding');
    if (new URL(page.url()).pathname === '/onboarding') {
      await page.getByRole('button', { name: /18 or older/ }).click(); await page.waitForURL((url) => url.pathname !== '/onboarding');
      await page.goto(`${base}/search?q=linen`, { waitUntil: 'domcontentloaded' });
    }
    const sheet = width < 1024;
    await page.getByText('A.P.C. linen shirt', { exact: true }).first().waitFor();
    if (sheet) { await page.getByRole('button', { name: 'Filters', exact: true }).click(); }
    const scope = sheet ? page.getByRole('dialog', { name: 'Filters' }) : page.getByRole('complementary', { name: 'Refinements' });
    const input = scope.getByRole('searchbox', { name: 'Search brand options' }); await input.waitFor();
    if (sheet) {
      assert.match(await scope.getByRole('button', { name: /^S \(1\)$/ }).innerText(), /S/);
      assert.match(await scope.getByRole('button', { name: /^L \(1\)$/ }).innerText(), /L/);
    } else {
      assert.equal(await scope.getByRole('checkbox', { name: /^S 1$/ }).count(), 1);
      assert.equal(await scope.getByRole('checkbox', { name: /^L 1$/ }).count(), 1);
    }
    const catalogueRequests = () => requests.filter((path) => path.includes('/search/listings') && new URL(path, api).searchParams.get('limit') === '24').length;
    const initialUrl = page.url(); const initialRequests = catalogueRequests();
    await input.fill('   garcons   ');
    if (!sheet) {
      const focusGeometry = await input.evaluate((element) => {
        let scroller = element.parentElement;
        while (scroller && getComputedStyle(scroller).overflowY !== 'auto') scroller = scroller.parentElement;
        const style = getComputedStyle(element);
        return { inputLeft: element.getBoundingClientRect().left, scrollerLeft: scroller?.getBoundingClientRect().left, outlineExtent: parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset) };
      });
      assert.ok(focusGeometry.scrollerLeft != null && focusGeometry.inputLeft - focusGeometry.outlineExtent >= focusGeometry.scrollerLeft, 'scrolling rail reserves the full keyboard-focus outline');
    }
    const option = sheet ? scope.getByRole('button', { name: /Comme des Garçons/ }) : scope.getByRole('checkbox', { name: /Comme des Garçons/ });
    await option.waitFor(); assert.equal(page.url(), initialUrl);
    assert.equal(catalogueRequests(), initialRequests, 'local option search sends no catalogue request');
    await page.screenshot({ path: `${output}/accent-match-${width}.png` });
    holdFiltered = true;
    await option.click(); await page.waitForURL((url) => url.searchParams.get('brand') || url.searchParams.get('brands'));
    await page.getByRole('heading', { level: 1 }).getByText('Updating…', { exact: true }).waitFor();
    assert.doesNotMatch(await page.getByRole('heading', { level: 1 }).innerText(), /10 results/);
    await scope.locator('[aria-label="Count unavailable"]').first().waitFor();
    assert.ok((await scope.locator('[aria-label="Count unavailable"]').count()) > 0, 'pending facet counts stay unknown while selection remains usable');
    if (sheet) assert.equal(await scope.getByRole('button', { name: 'Show results', exact: true }).count(), 1);
    releaseFiltered(); holdFiltered = false;
    await page.getByRole('heading', { level: 1 }).getByText('(1 result)', { exact: true }).waitFor();
    const selectedUrl = page.url();
    await input.fill('nothingmatches'); await scope.getByText('No matching brands · 1 selected', { exact: true }).waitFor();
    assert.equal(page.url(), selectedUrl, 'hiding a selected option preserves the canonical filter');
    assert.equal(sheet ? await scope.getByRole('button', { name: /Comme des Garçons/ }).count() : await scope.getByRole('checkbox', { name: /Comme des Garçons/ }).count(), 0);
    await page.screenshot({ path: `${output}/no-match-selected-${width}.png` });
    await scope.getByRole('button', { name: 'Clear brand search' }).click();
    assert.equal(await input.inputValue(), ''); assert.equal(await input.evaluate((element) => element === document.activeElement), true);
    await option.waitFor(); assert.equal(await option.getAttribute(sheet ? 'aria-pressed' : 'aria-checked'), 'true');
    await input.fill('Linen'); await input.press('Escape'); assert.equal(await input.inputValue(), '');
    if (sheet) assert.equal(await scope.count(), 1, 'first Escape clears local search instead of dismissing filters');
    assert.equal(page.url(), selectedUrl);
    await option.click(); await page.waitForURL((url) => !url.searchParams.get('brand') && !url.searchParams.get('brands'));
    await scope.getByRole('searchbox', { name: 'Search size options' }).waitFor();
    await page.goBack(); await page.waitForURL((url) => !!url.searchParams.get('brand'));
    await option.waitFor(); assert.equal(await option.getAttribute(sheet ? 'aria-pressed' : 'aria-checked'), 'true');
    await page.goForward(); await page.waitForURL((url) => !url.searchParams.get('brand'));
    await scope.getByRole('searchbox', { name: 'Search size options' }).waitFor();
    await input.fill('  ralph   lauren '); await scope.getByText('1 matching brand', { exact: true }).waitFor();
    await scope.getByRole('button', { name: 'Clear brand search' }).click();
    const sizeSearch = scope.getByRole('searchbox', { name: 'Search size options' }); await sizeSearch.fill('UK 14');
    await scope.getByText('1 matching size', { exact: true }).waitFor();
    await scope.getByRole('button', { name: 'Clear size search' }).click();
    if (sheet) {
      await input.focus(); await input.press('Escape'); await scope.waitFor({ state: 'hidden' });
      assert.equal(await page.getByRole('button', { name: 'Filters', exact: true }).evaluate((button) => button === document.activeElement), true, 'sheet dismissal restores its trigger focus');
      await page.getByRole('button', { name: 'Filters', exact: true }).click();
      assert.equal(await scope.getByRole('searchbox', { name: 'Search brand options' }).inputValue(), '');
    }
    const audits = [];
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme }); await page.waitForFunction((theme) => document.documentElement.dataset.theme === theme, theme);
      await page.evaluate(async () => { await new Promise(requestAnimationFrame); await Promise.all(document.getAnimations().filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().iterations)).map((animation) => animation.finished.catch(() => {}))); });
      await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
      const violations = await page.evaluate(async () => (await window.axe.run(document.querySelector('[role="dialog"]') ?? document.querySelector('main'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag22aa'] } })).violations.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => ({ html: node.html, reason: node.failureSummary })) })));
      assert.deepEqual(violations, [], `${width} ${theme} automated accessibility`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.equal(overflow, 0);
      await page.screenshot({ path: `${output}/facets-${width}-${theme}.png` }); audits.push({ theme, violations, overflow });
    }
    if (width === 1024) {
      failCatalogue = true;
      await scope.getByRole('checkbox', { name: /^A\.P\.C\. 1$/ }).click();
      const retry = page.getByRole('button', { name: 'Try again', exact: true });
      await retry.waitFor({ timeout: 90000 });
      const selected = scope.getByRole('checkbox', { name: /A\.P\.C\./ });
      assert.equal(await selected.getAttribute('aria-checked'), 'true');
      assert.equal(await selected.locator('[aria-label="Count unavailable"]').count(), 0, 'independent successful facet read remains known when listing retrieval fails');
      assert.doesNotMatch(await page.getByRole('heading', { level: 1 }).innerText(), /\d+ results|Updating/);
      await page.screenshot({ path: `${output}/failed-read-selected-${width}.png` });
      failCatalogue = false;
      await retry.click();
      await page.getByRole('heading', { level: 1 }).getByText('(1 result)', { exact: true }).waitFor();
      assert.equal(await selected.getAttribute('aria-checked'), 'true');
    }
    assert.deepEqual(errors, []); results.push({ width, audits, requests, localSearchPreservedUrl: true, clearRetainedFocus: true, hiddenSelectionRecovered: true, failureRetryVerified: width === 1024 }); console.log(`PASS facet option search ${width}`);
  } catch (error) {
    writeFileSync(`${output}/failure.json`, JSON.stringify({ width, error: String(error), url: page.url(), text: await page.locator('main').innerText().catch(() => ''), requests, errors }, null, 2));
    await page.screenshot({ path: `${output}/failure.png` }); throw error;
  } finally { releaseFiltered(); await context.close(); }
}
try { for (const width of process.env.QA_WIDTH ? [Number(process.env.QA_WIDTH)] : [1024, 1440, 1920, 900]) await run(width); }
finally { writeFileSync(`${output}/browser-results.json`, JSON.stringify(results, null, 2)); await browser.close(); }
