import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const base = process.env.BASE_URL ?? 'http://localhost:3012';
await mkdir('qa-shots/oct5-desktop', { recursive: true });
const browser = await chromium.launch();
try {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion });
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const rail = page.getByRole('group', { name: /^Ways into the catalogue,/ });
    const list = rail.getByRole('list');
    const forward = rail.getByRole('button', { name: 'Scroll Ways into the catalogue forward' });
    const back = rail.getByRole('button', { name: 'Scroll Ways into the catalogue back' });
    await forward.waitFor();
    await rail.hover();
    assert.equal(await back.isDisabled(), true);
    assert.equal(await back.evaluate((el) => getComputedStyle(el).opacity), '0.4');
    await forward.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction((id) => {
      const el = document.getElementById(id);
      return el.scrollLeft + el.clientWidth >= el.scrollWidth - 8;
    }, await list.getAttribute('id'));
    await rail.locator('button[aria-label$=" forward"]:disabled').waitFor();
    assert.equal(await forward.isDisabled(), true);
    assert.equal(await back.isEnabled(), true);
    await back.focus();
    await page.keyboard.press('Space');
    await page.waitForFunction((id) => document.getElementById(id).scrollLeft < 8, await list.getAttribute('id'));
    await rail.locator('button[aria-label$=" back"]:disabled').waitFor();
    console.log(`PASS rail keyboard paging and boundary states: ${reducedMotion}`);
    await page.goto(`${base}/explore`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const fitted = page.getByRole('group', { name: 'Looks and moodboards, 3 items', exact: true });
    await fitted.hover();
    assert.equal(await fitted.getByRole('button', { name: /^Scroll / }).count(), 0);
    await fitted.screenshot({ path: `qa-shots/oct5-desktop/rail-after-${reducedMotion}.png` });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    const stories = page.getByRole('group', { name: 'Poster stories, 6 items', exact: true });
    await stories.hover();
    // Simulate a card expanding after media/content resolves, without
    // resizing the viewport: the shared rail must remeasure its content.
    const card = stories.getByRole('list').locator(':scope > *').first();
    await card.evaluate((el) => { el.style.minWidth = '1800px'; });
    await stories.getByRole('button', { name: 'Scroll Poster stories forward' }).waitFor();
    await card.evaluate((el) => { el.style.removeProperty('min-width'); });
    await stories.getByRole('button', { name: /^Scroll / }).first().waitFor({ state: 'detached' });
    console.log(`PASS fitted shelf has no arrows; content resize updates overflow: ${reducedMotion}`);
    await page.close();
  }
} finally {
  await browser.close();
}
