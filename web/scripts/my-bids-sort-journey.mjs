import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${process.env.BASE_URL ?? 'http://localhost:3012'}/auctions/my-bids`, {
    waitUntil: 'domcontentloaded', timeout: 60000,
  });
  const later = 'Yves Saint Laurent Wool Sweater';
  const sooner = "Vintage Levi's 501 Jeans";
  const panel = page.getByRole('tabpanel');
  await panel.getByText(sooner, { exact: true }).waitFor();
  const order = async () => {
    const text = await panel.innerText();
    return text.indexOf(later) < text.indexOf(sooner);
  };
  assert.equal(await order(), true, 'Default order prioritizes the outbid row');
  const sort = page.getByRole('button', { name: 'Ending soonest', exact: true });
  await sort.click();
  await page.locator('button[aria-pressed="true"]').filter({ hasText: 'Ending soonest' }).waitFor();
  assert.equal(await order(), false, 'Selected deadline sort must cross status groups');
  await sort.click();
  await page.locator('button[aria-pressed="false"]').filter({ hasText: 'Ending soonest' }).waitFor();
  assert.equal(await order(), true, 'Turning off deadline sort restores outbid priority');
  console.log('PASS My bids: priority order → global deadline order → priority order');
} finally {
  await browser.close();
}
