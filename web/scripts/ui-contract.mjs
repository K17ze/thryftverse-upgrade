// ui-contract.mjs — DOM contract for the commerce UI upgrade spec
// (docs/superpowers/specs/2026-10-02-web-commerce-ui-upgrade-design.md).
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:3011';
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
const results = [];
const record = (name, ok, detail = '') => results.push({ name, ok, detail });

const seed = () => {
  try {
    const key = 'thryftverse.web.store';
    const s = JSON.parse(localStorage.getItem(key) || '{"version":0,"state":{}}');
    s.state = { ...(s.state ?? {}), hasSeenOnboarding: true };
    localStorage.setItem(key, JSON.stringify(s));
    const pk = 'thryftverse.web.settings-prefs';
    const ps = JSON.parse(localStorage.getItem(pk) || '{"version":0,"state":{}}');
    ps.state = { ...(ps.state ?? {}), ageConfirmedAt: new Date().toISOString() };
    localStorage.setItem(pk, JSON.stringify(ps));
    localStorage.setItem('thryftverse:coown-hub-tour', '1');
  } catch {}
};

const browser = await chromium.launch();
async function open(path, w, h) {
  const mobile = w < 600;
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    colorScheme: 'dark',
    hasTouch: mobile,
    isMobile: mobile,
  });
  await ctx.addInitScript(seed);
  const page = await ctx.newPage();
  await page.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);
  return { ctx, page };
}
const want = (name) => !ONLY || ONLY.has(name);

// Effective opacity of an element (product of ancestor opacities).
const effectiveOpacity = (el) => {
  let o = 1;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    o *= Number.parseFloat(getComputedStyle(n).opacity || '1');
  }
  return o;
};

// ── Browse 1440 ──
{
  const { ctx, page } = await open('/browse', 1440, 900);
  if (want('tile-no-percent-badge')) {
    const n = await page.$$eval('article', (arts) =>
      arts.filter((a) =>
        [...a.querySelectorAll('span')].some((s) => /^-\d+%$/.test(s.textContent.trim())),
      ).length,
    );
    record('tile-no-percent-badge', n === 0, `${n} tiles carry a -NN% badge`);
  }
  if (want('grid-uniform-3x4')) {
    const ratios = await page.$$eval('article', (arts) =>
      arts.slice(0, 10).map((a) => {
        const m = a.firstElementChild.getBoundingClientRect();
        return +(m.width / m.height).toFixed(3);
      }),
    );
    const ok = ratios.length >= 6 && ratios.every((r) => Math.abs(r - 0.75) <= 0.02);
    record('grid-uniform-3x4', ok, JSON.stringify(ratios));
  }
  if (want('tile-heart-visible-desktop')) {
    // Vinted reveal grammar — the heart is hover/focus-revealed on
    // unsaved tiles, always visible on wishlisted ones. The contract:
    // hovering a tile must reveal its heart.
    const heart = page.locator(
      'article button[aria-label="Add to wishlist"], article button[aria-label="Remove from wishlist"]',
    ).first();
    await page.locator('article').first().hover();
    await page.waitForTimeout(350);
    const op = await heart.evaluate(effectiveOpacity).catch(() => 0);
    record('tile-heart-visible-desktop', op > 0.9, `opacity ${op} after hover`);
  }
  if (want('tile-no-seller-row')) {
    const n = await page.$$eval('article a[href^="/u/"]', (els) => els.length);
    record('tile-no-seller-row', n === 0, `${n} seller links inside tiles`);
  }
  if (want('rail-no-refine-heading')) {
    const n = await page.getByRole('heading', { name: 'Refine', exact: true }).count();
    record('rail-no-refine-heading', n === 0, `${n} "Refine" headings`);
  }
  if (want('header-search-placeholder')) {
    const ph = await page.locator('form[role="search"] input').first().getAttribute('placeholder');
    record('header-search-placeholder', ph === 'Search items, brands, members', `placeholder=${ph}`);
  }
  if (want('header-no-create-desktop')) {
    const n = await page.$$eval('header button[aria-label]', (els) =>
      els.filter((b) => /create/i.test(b.getAttribute('aria-label')) && getComputedStyle(b).display !== 'none').length,
    );
    record('header-no-create-desktop', n === 0, `${n} visible create buttons`);
  }
  await ctx.close();
}

// ── Browse 390 (touch) ──
if (want('tile-heart-visible-mobile')) {
  const { ctx, page } = await open('/browse', 390, 844);
  const op = await page
    .locator('article button[aria-label="Add to wishlist"], article button[aria-label="Remove from wishlist"]')
    .first()
    .evaluate(effectiveOpacity)
    .catch(() => 0);
  record('tile-heart-visible-mobile', op > 0.9, `opacity ${op}`);
  await ctx.close();
}

// ── Home 1440: rails start at the gutter, no fade mask ──
if (want('rail-first-card-at-gutter')) {
  const { ctx, page } = await open('/', 1440, 900);
  const rails = await page.$$eval('[role="list"]', (lists) =>
    lists
      .filter((l) => getComputedStyle(l).overflowX === 'auto' && l.scrollWidth > l.clientWidth)
      .map((l) => {
        const first = l.firstElementChild?.getBoundingClientRect();
        return {
          label: l.getAttribute('aria-label'),
          scrollLeft: l.scrollLeft,
          firstLeft: first ? Math.round(first.left - l.getBoundingClientRect().left) : -1,
          mask: getComputedStyle(l).maskImage || getComputedStyle(l).webkitMaskImage || 'none',
        };
      }),
  );
  // Edge fades are legitimate affordances (Pinterest/eBay grammar): at
  // scrollLeft 0 the LEFT edge must stay fully opaque — a right-edge
  // fade is the honest "content continues" signal. A mask whose first
  // stop is transparent at position 0 hides content before the start =
  // dishonest clipping and fails.
  const leftEdgeOpaque = (mask) =>
    !mask || mask === 'none' || /^linear-gradient\(to right, rgba?\(0, 0, 0(?:, 1)?\) 0px/.test(mask);
  const bad = rails.filter(
    (r) => r.scrollLeft !== 0 || r.firstLeft < 15 || !leftEdgeOpaque(r.mask),
  );
  record('rail-first-card-at-gutter', rails.length > 0 && bad.length === 0, JSON.stringify(bad.length ? bad : rails.length));
  await ctx.close();
}

// ── PDP: discount as text, no filled -NN% chip ──
if (want('pdp-discount-text')) {
  const { ctx, page } = await open('/item/l3', 1440, 900);
  const chip = await page.getByText(/^-\d+%$/).count();
  const text = await page.getByText(/^\d+% off$/).count();
  record('pdp-discount-text', chip === 0 && text >= 1, `chip=${chip} text=${text}`);
  await ctx.close();
}

// ── Search heading: “query” (N results) ──
if (want('search-heading')) {
  const { ctx, page } = await open('/search?q=jacket', 1440, 900);
  const h = (await page.locator('h1').first().textContent())?.replace(/\s+/g, ' ').trim() ?? '';
  record('search-heading', /“jacket”/.test(h) && /\(\d+ results?\)/.test(h), `h1=${h}`);
  await ctx.close();
}

// ── Profile closet: no −NN% badge; discount = struck was-price ──
if (want('closet-discount-grammar')) {
  const { ctx, page } = await open('/u/mariefullery', 1440, 900);
  const badges = await page.$$eval('main a', (links) =>
    links.filter((a) =>
      [...a.querySelectorAll('span')].some((s) => /^[−-]\d+%$/.test(s.textContent.trim())),
    ).length,
  );
  const struck = await page.$$eval('main s', (els) => els.length);
  record('closet-discount-grammar', badges === 0 && struck >= 1, `badges=${badges} struck=${struck}`);
  await ctx.close();
}

// ── Rail arrows: touch devices render none ──
if (want('rail-arrows-touch-hidden')) {
  const { ctx, page } = await open('/', 390, 844);
  const n = await page.$$eval('[role="list"]', (lists) =>
    lists.reduce(
      (acc, l) =>
        acc +
        [...l.parentElement.querySelectorAll('button[aria-label*="Scroll"]')].filter((b) => {
          // Effective visibility: the touch hide lives on the arrow's
          // wrapper (`[hover:none]:hidden`) — display is not inherited, so
          // the leaf's own display can't see it. Walk the ancestor chain.
          for (let el = b; el && el !== document.body; el = el.parentElement) {
            if (getComputedStyle(el).display === 'none') return false;
          }
          return true;
        }).length,
      0,
    ),
  );
  record('rail-arrows-touch-hidden', n === 0, `${n} rail arrows visible on touch`);
  await ctx.close();
}

// ── Grid surfaces: no −NN% media badges anywhere (browse, saved, search) ──
if (want('no-percent-badge-anywhere')) {
  for (const route of ['/browse', '/saved', '/search?q=jacket']) {
    const { ctx, page } = await open(route, 1440, 900);
    const n = await page.$$eval('article span, a span', (els) =>
      els.filter((s) => /^[−-]\d+%$/.test(s.textContent.trim())).length,
    );
    record(`no-percent-badge-anywhere ${route}`, n === 0, `${n} badges`);
    await ctx.close();
  }
}

// ── Auctions 1440: hub tiles keep the authored grammar ──
{
  const { ctx, page } = await open('/auctions', 1440, 900);
  if (want('auction-tile-stretched-link')) {
    // Every tile navigates via a stretched link carrying the full
    // "title, price, status" aria-label grammar — a bare image link or
    // a missing status phrase is a regression.
    const bad = await page.$$eval('article', (arts) =>
      arts.filter((a) => {
        const link = [...a.querySelectorAll('a[href^="/auctions/"]')].find((l) =>
          l.getAttribute('aria-label'),
        );
        if (!link) return true;
        const label = link.getAttribute('aria-label');
        return !/£/.test(label) || !/ends in|starts|sold|ended|cancelled|reserve|payment/i.test(label);
      }).length,
    );
    record('auction-tile-stretched-link', bad === 0, `${bad} tiles missing the label grammar`);
  }
  if (want('auction-tile-no-seller-row')) {
    // Seller identity lives on the detail surface — a /u/ link inside a
    // tile is the marketplace-row grammar the card explicitly avoids.
    const n = await page.$$eval('article a[href^="/u/"]', (els) => els.length);
    record('auction-tile-no-seller-row', n === 0, `${n} seller links inside tiles`);
  }
  if (want('auction-live-status')) {
    // The board's first-viewport grammar: live lots carry a countdown
    // status line. An empty match means the status line regressed to a
    // static badge or vanished.
    const n = await page.$$eval('article p', (els) =>
      els.filter((p) => /Ends in|Starts in|Starts\s+[A-Z][a-z]{2}\s/.test(p.textContent)).length,
    );
    record('auction-live-status', n >= 1, `${n} live countdown status lines`);
  }
  await ctx.close();
}

// ── Explore 1440: themes rail keeps authored tiles ──
if (want('explore-themes-tiles')) {
  // Desktop: the two-pane layout carries themes as ExploreRail rows.
  const { ctx, page } = await open('/explore', 1440, 900);
  const railRows = await page
    .locator('nav[aria-label="Explore themes"] ul li a')
    .all();
  let bad = 0;
  for (const t of railRows) {
    const href = await t.getAttribute('href');
    const img = await t.locator('img').count();
    const label = (await t.getAttribute('aria-label')) ?? '';
    if (!/^\/(category|search)/.test(href ?? '') || img === 0 || !label.includes('explore the theme')) {
      bad += 1;
    }
  }
  record('explore-themes-tiles', railRows.length >= 4 && bad === 0, `desktop ${railRows.length} rows, bad=${bad}`);
  await ctx.close();

  // Mobile: the compact composition renders the same destinations as
  // text rows (differing-weight module rule — media tiles are the
  // desktop rail's job). Assert the destinations, not the visual weight.
  const m = await open('/explore', 390, 844);
  const tiles = await m.page
    .locator('ul[aria-label="Explore themes"] a')
    .all();
  let mBad = 0;
  for (const t of tiles) {
    const href = await t.getAttribute('href');
    const label = (await t.getAttribute('aria-label')) ?? '';
    if (!/^\/(category|search)/.test(href ?? '') || !label.includes('explore the theme')) {
      mBad += 1;
    }
  }
  record('explore-themes-tiles-mobile', tiles.length >= 4 && mBad === 0, `mobile ${tiles.length} destinations, bad=${mBad}`);
  await m.ctx.close();
}

// ── Settings: System / Light / Dark ──
if (want('settings-theme-three-way')) {
  const { ctx, page } = await open('/settings', 1440, 900);
  const names = ['System', 'Light', 'Dark'];
  const counts = await Promise.all(
    names.map((n) => page.getByRole('button', { name: n, exact: true }).count()),
  );
  record('settings-theme-three-way', counts.every((c) => c >= 1), JSON.stringify(counts));
  await ctx.close();
}

await browser.close();
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} ${r.detail}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} contract checks pass`);
process.exit(failed ? 1 : 0);
