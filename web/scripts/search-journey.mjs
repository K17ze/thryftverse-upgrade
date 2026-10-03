// Search URL ownership and keyboard regression checks against a running app.
// Uses the configured data mode; it does not replace endpoint responses.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://localhost:3011';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.setDefaultNavigationTimeout(60_000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));

async function expectValue(locator, expected) {
  await locator.waitFor({ state: 'visible' });
  await page.waitForFunction(
    (value) => document.querySelector('header input[type="search"]')?.value === value,
    expected,
  );
  assert.equal(await locator.inputValue(), expected);
}

try {
  await page.goto(`${base}/search?q=denim`, { waitUntil: 'domcontentloaded' });
  const field = page.locator('header input[type="search"]');
  await expectValue(field, 'denim');
  console.log('PASS direct search URL populates desktop field');

  await field.fill('jacket');
  await page.locator('header button[aria-label="Search"]').click();
  await page.waitForURL('**/search?q=jacket');
  await expectValue(field, 'jacket');
  await page.goBack();
  await page.waitForURL('**/search?q=denim');
  await expectValue(field, 'denim');
  await page.goForward();
  await page.waitForURL('**/search?q=jacket');
  await expectValue(field, 'jacket');
  console.log('PASS edited search and back/forward keep URL and field aligned');

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileField = page.locator('main input[type="search"]').first();
  await mobileField.fill('den');
  await mobileField.press('ArrowDown');
  await mobileField.press('Enter');
  await page.waitForURL('**/search?q=den');
  assert.equal(await mobileField.inputValue(), 'den');
  assert.deepEqual(errors, []);
  console.log('PASS mobile keyboard submission; no uncaught page errors');
} finally {
  await browser.close();
}
