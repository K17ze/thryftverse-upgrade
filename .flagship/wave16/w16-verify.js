// Wave-16 functional QA — verifies each agent's deliverable on the prod build (:3010).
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
  // Seed the persisted gates: hasSeenOnboarding (thryftverse.web.store) +
  // ageConfirmedAt (thryftverse.web.settings-prefs) — zustand persist v0 shape.
  await ctx.addInitScript(() => {
    localStorage.setItem('thryftverse.web.store', JSON.stringify({ state: { hasSeenOnboarding: true }, version: 0 }));
    localStorage.setItem('thryftverse.web.settings-prefs', JSON.stringify({ state: { ageConfirmedAt: '2026-01-01T00:00:00.000Z' }, version: 0 }));
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => consoleErrs.push('PAGEERROR: ' + e.message.slice(0, 160)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/image|favicon|net::|_next\/image/i.test(m.text()))
      consoleErrs.push(m.text().slice(0, 160));
  });
  return { ctx, page };
}

(async () => {
  const browser = await chromium.launch();

  // ---- W16-C: condensed sticky profile header + closet filters ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/u/ellawears', { waitUntil: 'networkidle' });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.55));
    await page.waitForTimeout(700);
    const followBtn = await page.getByRole('button', { name: /follow/i }).count();
    report('C: public profile renders + Follow present', followBtn > 0, `follow=${followBtn}`);
    const filterCtl = await page.locator('button:has-text("Filter"), button:has-text("Filters"), input[placeholder*="earch"], [aria-label*="ilter"]').count();
    report('C: closet filter controls present', filterCtl > 0, `count=${filterCtl}`);
    await ctx.close();
  }

  // ---- W16-C: bundle builder filters ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/u/mariefullery/bundle', { waitUntil: 'networkidle' });
    const filterCtl = await page.locator('button:has-text("Filter"), [aria-label*="ilter"], input[placeholder*="earch"]').count();
    const tray = await page.locator('text=/bundle|Bundle/').count();
    report('C: bundle builder renders + filters', filterCtl > 0 && tray > 0, `filters=${filterCtl} bundleText=${tray}`);
    await ctx.close();
  }

  // ---- W16-A: PDP signal row under CTAs ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/item/l1', { waitUntil: 'networkidle' });
    const signalText = await page.locator('text=/[Ff]ree delivery|returns|Buyer Protection|protected/i').count();
    const buyBtn = await page.getByRole('button', { name: /buy|add to bag|place bid|offer/i }).count();
    report('A: PDP conversational signals + CTA', signalText > 0 && buyBtn > 0, `signals=${signalText} cta=${buyBtn}`);
    await ctx.close();
  }

  // ---- W16-B: checkout review grammar ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/checkout', { waitUntil: 'networkidle' });
    const review = await page.locator('text=/Review order/i').count();
    const placeOrder = await page.locator('text=/Place order/i').count();
    const editBtns = await page.getByRole('button', { name: /edit/i }).count();
    report('B: checkout review-order grammar + inline edits', review > 0 && placeOrder > 0 && editBtns > 0, `review=${review} placeOrder=${placeOrder} edits=${editBtns}`);
    await ctx.close();
  }

  // ---- W16-E: co-own order book midpoint ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/co-own/co1', { waitUntil: 'networkidle' });
    const mid = await page.locator('text=/Mid |midpoint|Spread/i').count();
    const bookRow = await page.locator('button:has-text("£")').count();
    report('E: co-own asset renders + book/midpoint', mid > 0 || bookRow > 0, `mid=${mid} bookRows=${bookRow}`);
    await ctx.close();
  }

  // ---- W16-D: auction close-policy meta ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/auctions/a1', { waitUntil: 'networkidle' });
    const policy = await page.locator('text=/extend the close|[Ee]nds exactly|extension/i').count();
    const bidBtn = await page.getByRole('button', { name: /bid|Buy now/i }).count();
    report('D: auction close-policy line + bid CTA', policy > 0 && bidBtn > 0, `policy=${policy} bid=${bidBtn}`);
    await ctx.close();
  }

  // ---- W16-G: search + save + filtered-empty ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/search?q=coat', { waitUntil: 'networkidle' });
    const saveSearch = await page.locator('text=/Save search|Saved/i').count();
    const tiles = await page.locator('article').count();
    report('G: search results + save path', tiles > 0 && saveSearch > 0, `articles=${tiles} save=${saveSearch}`);
    await page.goto(BASE + '/search?q=zzzzqqqqnoresults', { waitUntil: 'networkidle' });
    const empty = await page.locator('text=/no results|No items|nothing|clear/i').count();
    const h1count = await page.locator('h1').count();
    report('G: filtered-empty distinct + single h1', empty > 0 && h1count === 1, `empty=${empty} h1=${h1count}`);
    await ctx.close();
  }

  // ---- W16-H: sell guidance ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/sell', { waitUntil: 'networkidle' });
    const photoHint = await page.locator('text=/first photo is your cover|Add up to|photos or a video/i').count();
    report('H: sell flow photo guidance', photoHint > 0, `hints=${photoHint} url=${page.url()}`);
    await ctx.close();
  }

  // ---- W16-F: inbox tabs + URL sync ----
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(BASE + '/inbox', { waitUntil: 'networkidle' });
    // Unread lives behind the "Show inbox filters" funnel affordance.
    const funnel = page.getByRole('button', { name: /inbox filters/i }).first();
    if (await funnel.count()) {
      await funnel.click();
      await page.waitForTimeout(400);
    }
    const unreadTab = page.locator('button:has-text("Unread"), [role="tab"]:has-text("Unread")').first();
    const hasTab = await unreadTab.count();
    if (hasTab > 0) {
      await unreadTab.click().catch(() => {});
      await page.waitForTimeout(600);
      report('F: inbox Unread tab + ?tab= sync', /tab=unread/.test(page.url()), `url=${page.url()}`);
    } else {
      report('F: inbox Unread tab + ?tab= sync', false, 'no Unread tab');
    }
    await ctx.close();
  }

  console.log('\n=== console/page errors ===');
  const uniq = [...new Set(consoleErrs)];
  uniq.slice(0, 15).forEach((e) => console.log(' -', e));
  if (!uniq.length) console.log(' (none)');
  const fails = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - fails}/${results.length} checks passed`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
