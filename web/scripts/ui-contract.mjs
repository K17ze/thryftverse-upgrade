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
          // Effective visibility: Rail gates its edge chevrons with an
          // opacity-0 + pointer-events-none wrapper (revealed only on
          // hover-capable pointers or keyboard focus) — display is not
          // inherited, so the leaf's own style can't see it. Walk the
          // ancestor chain for display/visibility/opacity.
          for (let el = b; el && el !== document.body; el = el.parentElement) {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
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

const headerAudit = (page) =>
  page.evaluate(() => {
    const vw = window.innerWidth;
    const header = document.querySelector('header');
    if (!header) return { missing: 'header' };
    const vis = (el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (getComputedStyle(n).display === 'none') return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const logo = [...header.querySelectorAll('a')].find((a) => vis(a));
    const utility = [...header.querySelectorAll('button, a')].filter(
      (b) => vis(b) && /search items|notifications|bag/i.test(b.getAttribute('aria-label') ?? ''),
    );
    const sizes = utility.map((b) => {
      const r = b.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    });
    const over = [...header.querySelectorAll('*')].filter(
      (el) => vis(el) && el.getBoundingClientRect().right > vw + 1,
    ).length;
    const create = [...header.querySelectorAll('button, a')].filter(
      (b) => vis(b) && /create|sell/i.test(b.getAttribute('aria-label') ?? b.textContent),
    ).length;
    return {
      vw,
      scrollW: document.documentElement.scrollWidth,
      logo: !!logo,
      utility: utility.length,
      labels: utility.map((b) => b.getAttribute('aria-label')),
      sizes,
      over,
      create,
    };
  });
const headerOk = (m) =>
  !m.missing &&
  m.logo === true &&
  m.utility === 3 &&
  m.labels.some((l) => /^Search items/.test(l)) &&
  m.labels.some((l) => /^Notifications/.test(l)) &&
  m.labels.some((l) => /^Bag/.test(l)) &&
  m.sizes.every(([w, h]) => w >= 44 && h >= 44) &&
  m.over === 0 &&
  m.create === 0 &&
  m.scrollW <= m.vw;
if (want('header-mobile-320-authed')) {
  const { ctx, page } = await open('/', 320, 700);
  const m = await headerAudit(page);
  record('header-mobile-320-authed', headerOk(m), JSON.stringify(m));
  await ctx.close();
}
if (want('header-mobile-320-guest')) {
  const { ctx, page } = await open('/', 1440, 900);
  await page.locator('header button[aria-label*="account" i], header button[aria-label*="Account" i]').first().click();
  await page.waitForTimeout(400);
  await page.getByRole('menuitem', { name: /sign out/i }).click();
  await page.waitForTimeout(1500);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.waitForTimeout(600);
  const m = await headerAudit(page);
  const guest = await page.evaluate(() => ({
    bottomSignIn: !!document.querySelector('nav a[href="/auth"], nav a[href="/auth/signup"]'),
  }));
  const heart = page.locator('article button[aria-label="Add to wishlist"]').first();
  await heart.dispatchEvent('click').catch(() => {});
  await page.waitForTimeout(900);
  const wall = await page.evaluate(() => ({
    dialog: document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length,
    text: /create an account|sign up|join thryftverse/i.test(document.body.innerText),
  }));
  record(
    'header-mobile-320-guest',
    headerOk(m) && guest.bottomSignIn === true && (wall.dialog > 0 || wall.text),
    JSON.stringify({ ...m, ...guest, wall }),
  );
  await ctx.close();
}

if (want('header-focused-320')) {
  const { ctx, page } = await open('/look/look-1', 320, 700);
  const m = await headerAudit(page);
  const account = await page.evaluate(() => {
    const vis = (el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (getComputedStyle(n).display === 'none') return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const btn = [...document.querySelectorAll('header button')].find(
      (b) => vis(b) && /your account/i.test(b.getAttribute('aria-label') ?? ''),
    );
    return { avatar: !!btn };
  });
  let menu = null;
  if (account.avatar) {
    await page.locator('header button[aria-label*="account" i]').first().click();
    await page.waitForTimeout(400);
    menu = await page.evaluate(() => ({
      links: [...document.querySelectorAll('[role="menu"] a, [role="menuitem"]')]
        .map((a) => a.getAttribute('href'))
        .filter(Boolean),
    }));
    menu.ok = ['/profile', '/create', '/inbox'].every((h) => menu.links.includes(h));
  }
  record(
    'header-focused-320',
    headerOk(m) && account.avatar === true && menu?.ok === true,
    JSON.stringify({ ...m, ...account, menu }),
  );
  await ctx.close();
}
if (want('header-focused-320-guest')) {
  const { ctx, page } = await open('/', 1440, 900);
  await page.locator('header button[aria-label*="account" i]').first().click();
  await page.waitForTimeout(400);
  await page.getByRole('menuitem', { name: /sign out/i }).click();
  await page.waitForTimeout(1500);
  const lookLink = page.locator('a[href^="/look/"]').first();
  const lookCount = await lookLink.count();
  if (lookCount) {
    await lookLink.click();
    await page.waitForTimeout(2500);
  }
  const onLook = /\/look\//.test(page.url());
  await page.setViewportSize({ width: 320, height: 700 });
  await page.waitForTimeout(600);
  const m = await headerAudit(page);
  // The sign-in entry has one face per viewport chrome: the header keeps it
  // on routes without the mobile tab bar; routes WITH the tab bar move it
  // to the "Sign in" tab (chrome.tabs.signIn → /auth). Count whichever the
  // active chrome exposes — exactly one must exist.
  // Header utilities navigate, so they're links (IconButton href grammar),
  // not buttons.
  let signIn = page.locator('header [aria-label="Sign in"]');
  let n = await signIn.count();
  if (n === 0) {
    signIn = page.locator('nav[aria-label="Primary"] a[href="/auth"]');
    n = await signIn.count();
  }
  if (n > 0) {
    await signIn.first().click();
    await page.waitForTimeout(1200);
  }
  const atAuth = /\/auth/.test(page.url());
  record('header-focused-320-guest', lookCount > 0 && onLook && headerOk(m) && n === 1 && atAuth, JSON.stringify({ ...m, onLook, signInTargets: n, atAuth }));
  await ctx.close();
}
if (want('home-controls-meaningful-rail')) {
  const { ctx, page } = await open('/', 320, 700);
  const m = await page.evaluate(() => {
    const rail = document.querySelector('[role="group"][aria-label="Filter your feed"]');
    const tabs = document.querySelector('[role="tablist"][aria-label="Feed mode"]');
    if (!rail || !tabs) return { missing: !rail ? 'rail' : 'tabs' };
    const rr = rail.getBoundingClientRect();
    const tr = tabs.getBoundingClientRect();
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.left < window.innerWidth && r.right > 0;
    };
    const chips = [...rail.querySelectorAll('[aria-pressed]')].filter(visible);
    return {
      railTop: Math.round(rr.top),
      tabsBottom: Math.round(tr.bottom),
      railW: Math.round(rr.width),
      vw: window.innerWidth,
      chipsVisible: chips.length,
      scrollable: rail.scrollWidth > rail.clientWidth,
    };
  });
  const ok =
    m.railTop >= m.tabsBottom &&
    m.railW >= m.vw - 40 &&
    (m.scrollable || m.chipsVisible >= 2);
  record('home-controls-meaningful-rail', ok, JSON.stringify(m));
  await ctx.close();
}

if (want('control-bar-focus-order')) {
  for (const [name, w, h] of [['mobile', 320, 700], ['desktop', 1440, 900]]) {
    const { ctx, page } = await open('/', w, h);
    await page.locator('[role="tab"][aria-selected="true"]').focus();
    const seq = [];
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press('Tab');
      seq.push(await page.evaluate(() => {
        const el = document.activeElement;
        return el ? (el.getAttribute('aria-label') ?? el.textContent.trim().slice(0, 30)) : null;
      }));
    }
    const ok = name === 'mobile'
      ? /refresh feed/i.test(seq[0] ?? '') && !/refresh/i.test(seq[1] ?? '')
      : !/refresh/i.test(seq[0] ?? '') && /refresh feed/i.test(seq[1] ?? '');
    record(`control-bar-focus-order-${name}`, ok, JSON.stringify(seq));
    await ctx.close();
  }
}

if (want('home-products-before-lead')) {
  const { ctx, page } = await open('/', 390, 844);
  const m = await page.evaluate(() => {
    const tile = document.querySelector('article a[href^="/item/"]');
    // ModuleSection names its region via aria-labelledby (heading text),
    // not a redundant aria-label — find the band by its heading.
    const startHere = [...document.querySelectorAll('section')].find(
      (s) => s.querySelector('h2')?.textContent.trim() === 'Start here',
    );
    return {
      tile: !!tile,
      startHere: !!startHere,
      before: !!(tile && startHere && tile.compareDocumentPosition(startHere) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  });
  record('home-products-before-lead', m.tile && m.startHere && m.before, JSON.stringify(m));
  await ctx.close();
}

if (want('search-products-before-adjunct')) {
  const { ctx, page } = await open('/search?q=bag', 1440, 900);
  const m = await page.evaluate(() => {
    const tile = document.querySelector('article a[href^="/item/"]');
    const auctions = document.querySelector('section[aria-label="Auctions"]');
    const members = document.querySelector('section[aria-label="Members"]');
    return {
      tile: !!tile,
      auctions: !!auctions,
      auctionsAfter: !!(tile && auctions && tile.compareDocumentPosition(auctions) & Node.DOCUMENT_POSITION_FOLLOWING),
      members: members
        ? !!(tile && tile.compareDocumentPosition(members) & Node.DOCUMENT_POSITION_FOLLOWING)
        : 'absent',
    };
  });
  record(
    'search-products-before-adjunct',
    m.tile && m.auctions && m.auctionsAfter && (m.members === 'absent' || m.members === true),
    JSON.stringify(m),
  );
  await ctx.close();
}

if (want('tile-identity-price-order')) {
  const { ctx, page } = await open('/browse', 1440, 900);
  // TileMetadata grammar: identity on the `item-title` rung (16/600) →
  // price + struck original + demand on one baseline row → the facts leaf
  // carries size · condition · Free delivery · Offers welcome merged (one
  // line, ellipsis-budgeted) → auction market state → seller footer.
  // extra/freePost are therefore asserted INSIDE the facts leaf.
  const EXPECTED = [
    { id: 'l8', identity: 'Chanel Quilted Leather Shoulder Bag', price: '£2,450', facts: 'Very good', extra: 'Offers welcome', disclosure: 'Sponsored' },
    { id: 'l1', identity: 'Yves Saint Laurent Wool Sweater', price: '£200', was: '£350', facts: 'M · Very good', extra: 'Offers welcome' },
    { id: 'l3', identity: 'Polo Ralph Lauren Harrington Jacket', price: '£85', was: '£160', facts: 'L · Good' },
    { id: 'l5', identity: "Vintage Levi's 501 Jeans", price: '£38', facts: 'W32 L32 · Good', extra: 'Offers welcome', freePost: 'Free delivery' },
    { id: 'l4', identity: 'Nike Air Jordan 1 Retro High OG', price: '£145', facts: 'UK 9 · Very good', auction: '£132 · 14 bids' },
  ];
  const rows = await page.$$eval('article', (arts) =>
    arts.map((a) => {
      const href = a.querySelector('a[href^="/item/"]')?.getAttribute('href') ?? '';
      const leaves = [...a.querySelectorAll('*')]
        .filter((el) => el.children.length === 0 && el.textContent.trim())
        .map((el) => {
          const cs = getComputedStyle(el);
          return {
            t: el.textContent.trim(),
            fs: parseFloat(cs.fontSize),
            fw: cs.fontWeight,
            tag: el.tagName.toLowerCase(),
          };
        });
      const struck = [...a.querySelectorAll('s')].map((el) => ({
        t: el.textContent.trim(),
        fs: parseFloat(getComputedStyle(el).fontSize),
      }));
      return { href, leaves, struck };
    }),
  );
  const detail = {};
  let allOk = true;
  for (const exp of EXPECTED) {
    const row = rows.find((r) => r.href === `/item/${exp.id}`);
    if (!row) { detail[exp.id] = 'tile-absent'; allOk = false; continue; }
    const at = (pred) => row.leaves.findIndex(pred);
    const identIdx = at((l) => l.t === exp.identity);
    const priceIdx = at((l) => l.t === exp.price && l.fs === 16 && Number(l.fw) >= 700);
    const factsIdx = at((l) => l.t.includes(exp.facts));
    const factsLeaf = row.leaves[factsIdx]?.t ?? '';
    const auctionIdx = exp.auction
      ? at((l) => l.t.startsWith(exp.auction) && /Ends in/.test(l.t))
      : -2;
    const discIdx = exp.disclosure ? at((l) => l.t === exp.disclosure) : -2;
    const struck = exp.was ? row.struck.find((s) => s.t.includes(exp.was)) : null;
    const ok =
      identIdx >= 0 && row.leaves[identIdx]?.fs === 16 &&
      priceIdx > identIdx &&
      factsIdx > priceIdx && row.leaves[factsIdx]?.fs >= 13 &&
      (!exp.was || (struck != null && struck.fs >= 13)) &&
      (!exp.extra || factsLeaf.includes(exp.extra)) &&
      (!exp.freePost || factsLeaf.includes(exp.freePost)) &&
      (!exp.auction || (auctionIdx > factsIdx && row.leaves[auctionIdx]?.fs >= 13)) &&
      (!exp.disclosure || (discIdx >= 0 && discIdx < identIdx));
    const extraIdx = exp.extra && factsLeaf.includes(exp.extra) ? factsIdx : -1;
    const freeIdx = exp.freePost && factsLeaf.includes(exp.freePost) ? factsIdx : -1;
    detail[exp.id] = { ok, identIdx, priceIdx, factsIdx, extraIdx, freeIdx, auctionIdx, struck: struck?.t };
    if (!ok) allOk = false;
  }
  record('tile-identity-price-order', allOk, JSON.stringify(detail));
  await ctx.close();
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

if (want('header-utility-navigation')) {
  const targets = [
    { label: /^Search items/, path: '/search', heading: /^Trending$/ },
    { label: /^Notifications/, path: '/notifications', heading: /^Notifications/ },
    { label: /^Bag/, path: '/bag', heading: /^Your bag/ },
  ];
  const detail = {};
  let allOk = true;
  for (const t of targets) {
    const { ctx, page } = await open('/', 390, 844);
    let nav = { ok: false };
    try {
      const c = page.locator('header button[aria-label], header a[aria-label]');
      const count = await c.count();
      let clicked = false;
      for (let i = 0; i < count && !clicked; i++) {
        const el = c.nth(i);
        const label = (await el.getAttribute('aria-label')) ?? '';
        if (t.label.test(label) && (await el.isVisible())) {
          await Promise.all([
            page.waitForURL(`**${t.path}`, { timeout: 8000 }),
            el.click(),
          ]);
          clicked = true;
        }
      }
      if (clicked) {
        const heading = page.getByRole('heading', { name: t.heading }).first();
        await heading.waitFor({ state: 'visible', timeout: 10000 });
        const rendered = await page.evaluate(() => location.pathname);
        nav = { ok: rendered === t.path, url: rendered, heading: await heading.textContent() };
      }
    } catch (e) {
      nav = { ok: false, error: String(e).slice(0, 120) };
    }
    detail[t.path] = nav;
    if (!nav.ok) allOk = false;
    await ctx.close();
  }
  record('header-utility-navigation', allOk, JSON.stringify(detail));
}

if (want('home-signal-filter-actions')) {
  const { ctx, page } = await open('/', 390, 844);
  const idsOf = () =>
    page.$$eval('[role="tabpanel"] a[href^="/item/"]', (as) => as.map((a) => a.getAttribute('href')));
  await page.waitForFunction(
    () => document.querySelectorAll('[role="tabpanel"] a[href^="/item/"]').length > 0,
    undefined,
    { timeout: 15000 },
  );
  const allIds = await idsOf();
  const allBtn = page.getByRole('button', { name: 'All', exact: true }).first();
  const menBtn = page.getByRole('button', { name: 'Men', exact: true }).first();
  const startPressed = await allBtn.getAttribute('aria-pressed');
  await menBtn.click();
  let men = { pressed: false, allOff: false, changed: false, count: 0 };
  try {
    await page.waitForFunction(
      (prev) => {
        const men = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Men');
        const all = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'All');
        const ids = [...document.querySelectorAll('[role="tabpanel"] a[href^="/item/"]')].map((a) => a.getAttribute('href'));
        return (
          men?.getAttribute('aria-pressed') === 'true' &&
          all?.getAttribute('aria-pressed') === 'false' &&
          ids.length > 0 &&
          ids.join() !== prev
        );
      },
      allIds.join(),
      { timeout: 10000 },
    );
    const menIds = await idsOf();
    men = { pressed: true, allOff: true, changed: true, count: menIds.length };
  } catch {
    men = { pressed: await menBtn.getAttribute('aria-pressed') === 'true', count: (await idsOf()).length };
  }
  await allBtn.click();
  let restored = false;
  try {
    await page.waitForFunction(
      (prev) => {
        const all = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'All');
        const ids = [...document.querySelectorAll('[role="tabpanel"] a[href^="/item/"]')].map((a) => a.getAttribute('href'));
        return all?.getAttribute('aria-pressed') === 'true' && ids.join() === prev;
      },
      allIds.join(),
      { timeout: 10000 },
    );
    restored = true;
  } catch {}
  record(
    'home-signal-filter-actions',
    startPressed === 'true' && men.pressed && men.allOff && men.changed && restored,
    JSON.stringify({ startPressed, men, allCount: allIds.length, restored }),
  );
  await ctx.close();
}

if (want('search-member-recovery')) {
  const { ctx, page } = await open('/search?q=marie', 1440, 900);
  await page.waitForTimeout(3000);
  const m = await page.evaluate(() => {
    const main = document.querySelector('main');
    if (!main) return { missing: true };
    const sections = [...main.querySelectorAll('section[aria-label], [aria-label]')].map((e) => e.getAttribute('aria-label'));
    const members = main.querySelector('section[aria-label="Members"], [aria-label="Members"]');
    const link = members?.querySelector('a[href="/u/mariefullery"]') ?? null;
    const tile = main.querySelector('article a[href^="/item/"]');
    const items = [...main.querySelectorAll('article a[href^="/item/"]')].length;
    const texts = [...main.querySelectorAll('*')]
      .filter((e) => e.children.length === 0 && e.textContent.trim())
      .map((e) => e.textContent.trim());
    const emptyIdx = texts.findIndex((t) => /no results|nothing|try a different|empty/i.test(t));
    const membersIdx = members ? texts.findIndex((t) => t === 'Members') : -1;
    const memberRect = link?.getBoundingClientRect();
    const ordered = tile && members
      ? !!(tile.compareDocumentPosition(members) & Node.DOCUMENT_POSITION_FOLLOWING)
      : emptyIdx >= 0 && membersIdx > emptyIdx;
    return {
      missing: false,
      items,
      primaryTile: tile?.getAttribute('href') ?? null,
      emptyIdx,
      membersIdx,
      membersPresent: !!members,
      membersAfterPrimary: ordered,
      memberLinkVisible: !!memberRect && memberRect.width > 0 && memberRect.height > 0,
      linkHref: link?.getAttribute('href') ?? null,
      sections: sections.filter(Boolean),
    };
  });
  let navOk = false;
  if (m.memberLinkVisible) {
    const link = page.locator('section[aria-label="Members"] a[href="/u/mariefullery"]').first();
    await Promise.all([page.waitForURL('**/u/mariefullery**', { timeout: 8000 }).catch(() => null), link.click()]);
    await page.waitForTimeout(1500);
    navOk = /\/u\/mariefullery/.test(page.url()) && (await page.locator('main').count()) > 0;
  }
  record(
    'search-member-recovery',
    m.membersPresent === true &&
      m.memberLinkVisible === true &&
      m.membersAfterPrimary === true &&
      navOk,
    JSON.stringify({ ...m, navOk }),
  );
  await ctx.close();
}

await browser.close();
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} ${r.detail}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} contract checks pass`);
process.exit(failed ? 1 : 0);
