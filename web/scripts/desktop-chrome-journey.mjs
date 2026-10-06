import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://localhost:3012';
const output = 'qa-shots/oct5-desktop';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
try {
  for (const theme of ['light', 'dark']) {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion });
      await page.goto(`${base}/browse`, { waitUntil: 'domcontentloaded' });
      const compact = page.locator('button[aria-label="Switch to compact view"]');
      await compact.waitFor();
      await page.locator('main article').first().waitFor();
      // A real state transition confirms hydration before testing scroll handlers.
      await compact.click();
      const standard = page.locator('button[aria-label="Switch to standard view"]');
      await standard.waitFor();
      await page.evaluate((value) => document.documentElement.dataset.theme = value, theme);
      await standard.focus();
      await page.mouse.wheel(0, 700);
      await page.waitForFunction(() => scrollY >= 600);
      // Allow the configured hide transition to finish if a regression occurs.
      await page.waitForTimeout(400);
      assert.equal(await standard.evaluate((el) => document.activeElement === el), true);
      assert.equal(await standard.evaluate((el) => getComputedStyle(el).visibility), 'visible');
      await page.screenshot({ path: `${output}/focused-toolbar-${theme}-${reducedMotion}.png` });
      await page.locator('main').focus();
      await page.waitForFunction(() => {
        const el = document.querySelector('button[aria-label="Switch to standard view"]');
        return el && getComputedStyle(el).visibility === 'hidden';
      });
      await page.mouse.wheel(0, -150);
      await standard.waitFor({ state: 'visible' });
      console.log(`PASS toolbar: ${theme}, ${reducedMotion}; focus retained, blur retreats, scroll-up reveals`);
      await page.close();
    }
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}/browse?department=unknown-department&min=20&sort=price-asc`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Department not found', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Save this search' }).count(), 0);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Skip to main content');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content');
  await page.screenshot({ path: `${output}/unknown-department.png` });
  await page.getByRole('button', { name: 'All departments', exact: true }).click();
  await page.waitForURL(`${base}/browse?min=20&sort=price-asc`);
  await page.locator('main article').first().waitFor();
  console.log('PASS skip link and invalid-department recovery; price/sort preserved');
  await page.close();
} finally {
  await browser.close();
}
