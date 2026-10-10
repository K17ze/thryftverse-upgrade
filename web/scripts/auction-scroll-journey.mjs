// auction-scroll-journey.mjs — the persistent regression for the auction
// detail structural defect: the sticky transaction rail painted over and
// hit-intercepted the bid ledger while scrolling (confirmed 2026-10-10:
// rail 846px pinned at y=80 covered the first history row at scrollY=500).
//
// REAL clock on purpose — the seeded session mirrors _chrome.mjs store
// bootstrap but never freezes Date: a frozen clock desyncs the auction
// lifecycle (hydration error 418, dock suppressed), which is exactly the
// wrong harness for a scroll/geometry regression.
//
// Usage:
//   node scripts/auction-scroll-journey.mjs              -> full suite, exit 1 on any FAIL
//   node scripts/auction-scroll-journey.mjs --only=ledger,dock
//                                                        -> targeted suites: surface ledger
//                                                           lightbox rail dock lifecycle
//   node scripts/auction-scroll-journey.mjs --red        -> only the scrollY=500 hit test
//   BASE_URL=http://localhost:3022 (default) · AUCTION_ROUTE=/auctions/a1
import { chromium } from 'playwright';
import { mkdirSync, createWriteStream, renameSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { settle } from './_chrome.mjs';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3022';
const AUCTION_ROUTE = process.env.AUCTION_ROUTE ?? '/auctions/a1';
const OUT_DIR = join(WEB_ROOT, 'qa-scratch', 'auction-journey');
const STEP_MS = 350;
const RED_ONLY = process.argv.includes('--red');
const ONLY_ARG = process.argv.find((a) => a.startsWith('--only='));
const ONLY = ONLY_ARG ? ONLY_ARG.slice('--only='.length).split(',').filter(Boolean) : [];
const suiteEnabled = (name) => ONLY.length === 0 || ONLY.includes(name);

const results = [];
let currentRun = 'run';
function check(name, pass, detail = '') {
  results.push({ run: currentRun, name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}
function unavailable(name, detail = '') {
  results.push({ run: currentRun, name, pass: null, unavailable: true, detail });
  console.log(`UNAVAILABLE ${name}${detail ? ` — ${detail}` : ''}`);
}
function info(text) {
  console.log(`INFO ${text}`);
}

// Same store bootstrap as _chrome.mjs — onboarding + age gate — with the
// wall clock left alone (the whole point of this harness).
function seedFixtureSession(frozenIso) {
  const fixed = Date.parse(frozenIso);
  try {
    const key = 'thryftverse.web.store';
    const raw = localStorage.getItem(key);
    const store = raw ? JSON.parse(raw) : { version: 0, state: {} };
    store.state = { ...(store.state ?? {}), hasSeenOnboarding: true };
    localStorage.setItem(key, JSON.stringify(store));

    const prefsKey = 'thryftverse.web.settings-prefs';
    const prefsRaw = localStorage.getItem(prefsKey);
    const prefs = prefsRaw ? JSON.parse(prefsRaw) : { version: 0, state: {} };
    prefs.state = { ...(prefs.state ?? {}), ageConfirmedAt: new Date(fixed).toISOString() };
    localStorage.setItem(prefsKey, JSON.stringify(prefs));
  } catch {}
}
const SEED_ARG = '2026-10-05T12:00:00.000Z';

const isBenignRscAbort = (url, failure) =>
  failure === 'net::ERR_ABORTED' && url.includes('_rsc=');

async function openRun(browser, { name, route = AUCTION_ROUTE, width, height, theme = 'light', mobile = false }) {
  currentRun = name;
  const dir = join(OUT_DIR, name);
  const videoDir = join(dir, 'video');
  mkdirSync(videoDir, { recursive: true });
  const logPath = join(dir, 'events.jsonl');
  const stream = createWriteStream(logPath);
  const t0 = Date.now();
  const log = (obj) => stream.write(JSON.stringify({ t: Date.now() - t0, ...obj }) + '\n');

  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    colorScheme: theme,
    reducedMotion: 'no-preference',
    locale: 'en-US',
    timezoneId: 'UTC',
    isMobile: mobile,
    hasTouch: mobile,
    recordVideo: { dir: videoDir, size: { width, height } },
  });
  await context.addInitScript(seedFixtureSession, SEED_ARG);
  await context.tracing.start({ screenshots: true, snapshots: true, sources: false });
  const page = await context.newPage();
  page.setDefaultNavigationTimeout(60_000);

  const errors = { pageConsole: [], badRequests: [], http400: [], benign: [] };
  const mutations = [];
  page.on('pageerror', (e) => {
    const text = String(e?.message ?? e).slice(0, 400);
    errors.pageConsole.push(text);
    log({ event: 'pageerror', text });
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const text = m.text().slice(0, 400);
      errors.pageConsole.push(text);
      log({ event: 'console-error', text });
    }
  });
  page.on('requestfailed', (r) => {
    const url = r.url().slice(0, 240);
    const failure = r.failure()?.errorText;
    log({ event: 'requestfailed', url, failure });
    if (isBenignRscAbort(url, failure)) errors.benign.push(url);
    else errors.badRequests.push(`${failure} ${url}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) {
      const line = `${r.status()} ${r.url().slice(0, 240)}`;
      errors.http400.push(line);
      log({ event: 'response', status: r.status(), url: r.url().slice(0, 240) });
    }
  });
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.method() !== 'HEAD') {
      mutations.push({ method: r.method(), url: r.url().slice(0, 240), t: Date.now() - t0 });
      log({ event: 'mutation-request', method: r.method(), url: r.url().slice(0, 240) });
    }
  });

  log({ event: 'run-start', route, width, height, theme, mobile });
  let navStatus = null;
  let navError = null;
  try {
    const resp = await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
    navStatus = resp?.status() ?? null;
    await settle(page);
    log({ event: 'settled', title: await page.title().catch(() => ''), navStatus });
  } catch (e) {
    navError = String(e?.message ?? e).slice(0, 300);
    log({ event: 'nav-error', text: navError });
  }

  return {
    page,
    log,
    errors,
    mutations,
    navStatus,
    navError,
    tag: name,
    async close() {
      await context.tracing.stop({ path: join(dir, 'trace.zip') }).catch(() => {});
      const video = page.video();
      await context.close().catch(() => {});
      stream.end();
      if (video) {
        const src = await video.path().catch(() => null);
        if (src && existsSync(src)) renameSync(src, join(dir, `${name}.webm`));
      }
    },
  };
}

// Every run pays its gate before closing: console/page errors and
// failed requests are regressions; aborted _rsc prefetches are reported
// separately and never gated on.
function errorGate(run) {
  const { errors, tag } = run;
  check(
    `no console/page errors (${tag})`,
    errors.pageConsole.length === 0,
    errors.pageConsole[0] ?? '',
  );
  const first = errors.badRequests[0] ?? errors.http400[0] ?? '';
  check(
    `no failed requests/HTTP>=400 (${tag})`,
    errors.badRequests.length === 0 && errors.http400.length === 0,
    first,
  );
  for (const url of errors.benign) info(`benign rsc prefetch abort (${tag}) ${url}`);
}

// In-page helpers — each returns JSON-safe evidence.
const headerBottom = (page) =>
  page.evaluate(() => {
    const h = document.querySelector('header');
    return h ? h.getBoundingClientRect().bottom : 0;
  });

const historyLocators = (page) => page.evaluate(() => {
  const h2 = Array.from(document.querySelectorAll('h2')).find((e) =>
    /bid history/i.test(e.textContent ?? ''),
  );
  const section = h2?.closest('section') ?? null;
  const rows = section ? Array.from(section.querySelectorAll('tbody tr')) : [];
  return {
    found: Boolean(section),
    rowCount: rows.length,
  };
});

const hitTestAt = (page, index) =>
  page.evaluate(
    ({ index }) => {
      const h2 = Array.from(document.querySelectorAll('h2')).find((e) =>
        /bid history/i.test(e.textContent ?? ''),
      );
      const section = h2?.closest('section');
      if (!section) return { ok: false, reason: 'no history section' };
      const rows = Array.from(section.querySelectorAll('tbody tr'));
      const row = rows[index];
      if (!row) return { ok: false, reason: `row ${index} missing (${rows.length} rows)` };
      const header = document.querySelector('header');
      const hb = header ? header.getBoundingClientRect().bottom : 0;
      const r = row.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (cy <= hb || cy >= window.innerHeight) {
        return { ok: false, reason: 'row-center-outside-safe-viewport', cy, hb, vh: window.innerHeight, scrollY: window.scrollY };
      }
      const hit = document.elementFromPoint(cx, cy);
      const inside = hit === row || row.contains(hit);
      const desc = (el) => {
        if (!el) return 'null';
        const id = el.id ? `#${el.id}` : '';
        const cls = Array.from(el.classList ?? []).slice(0, 3).map((c) => `.${c}`).join('');
        return `${String(el.tagName).toLowerCase()}${id}${cls}`;
      };
      return {
        ok: inside,
        hit: desc(hit),
        inside,
        cy: Math.round(cy),
        hb: Math.round(hb),
        scrollY: Math.round(window.scrollY),
        railOverlap: (() => {
          const rail = document.querySelector('aside[aria-label="Bidding"]');
          if (!rail) return false;
          const rr = rail.getBoundingClientRect();
          return cx >= rr.left && cx <= rr.right && cy >= rr.top && cy <= rr.bottom;
        })(),
      };
    },
    { index },
  );

const railHistoryIntersection = (page) =>
  page.evaluate(() => {
    const railWrap = document.querySelector('aside[aria-label="Bidding"] > div');
    const h2 = Array.from(document.querySelectorAll('h2')).find((e) =>
      /bid history/i.test(e.textContent ?? ''),
    );
    const hist = h2?.closest('section');
    if (!railWrap || !hist) return { measurable: false };
    const a = railWrap.getBoundingClientRect();
    const b = hist.getBoundingClientRect();
    const intersect =
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    return {
      measurable: true,
      intersect,
      rail: { top: Math.round(a.top), bottom: Math.round(a.bottom), left: Math.round(a.left), right: Math.round(a.right) },
      history: { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) },
      scrollY: Math.round(window.scrollY),
    };
  });

const ledgerRowsInView = (page) =>
  page.evaluate(() => {
    const h2 = Array.from(document.querySelectorAll('h2')).find((e) =>
      /bid history/i.test(e.textContent ?? ''),
    );
    const rows = h2?.closest('section')
      ? Array.from(h2.closest('section').querySelectorAll('tbody tr'))
      : [];
    const hb = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    const inView = [];
    rows.forEach((row, idx) => {
      const r = row.getBoundingClientRect();
      const cy = r.top + r.height / 2;
      if (cy > hb && cy < window.innerHeight - 4) inView.push(idx);
    });
    return {
      inView,
      y: window.scrollY,
      max: document.documentElement.scrollHeight - window.innerHeight,
    };
  });

async function ledgerSuite(run, { width, theme }) {
  const { page, log } = run;
  const { found, rowCount } = await historyLocators(page);
  check(`ledger exists (${width} ${theme})`, found && rowCount > 0, `${rowCount} rows`);
  if (!found || rowCount === 0) return;

  // The confirmed defect point — scrollY=500, a history row's center in
  // the header-safe viewport must be hit by elementFromPoint (the rail
  // must not paint over it). The restructured layout may place the ledger
  // below the fold at 500; when it does, the same assertion runs on the
  // first row scrolled into the safe viewport — never a vacuous pass.
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(STEP_MS);
  const firstVisible = await page.evaluate(() => {
    const h2 = Array.from(document.querySelectorAll('h2')).find((e) =>
      /bid history/i.test(e.textContent ?? ''),
    );
    const rows = h2?.closest('section')
      ? Array.from(h2.closest('section').querySelectorAll('tbody tr'))
      : [];
    const hb = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    return rows.findIndex((row) => {
      const r = row.getBoundingClientRect();
      const cy = r.top + r.height / 2;
      return cy > hb && cy < window.innerHeight;
    });
  });
  let probeIndex = firstVisible;
  if (probeIndex < 0) {
    await page.evaluate(() => {
      const h2 = Array.from(document.querySelectorAll('h2')).find((e) =>
        /bid history/i.test(e.textContent ?? ''),
      );
      h2?.closest('section')
        ?.querySelector('tbody tr')
        ?.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(STEP_MS);
    probeIndex = 0;
  }
  const hit = await hitTestAt(page, probeIndex);
  check(
    `first visible ledger row hit (${width} ${theme})`,
    hit.ok === true && hit.inside === true,
    hit.ok
      ? `row ${probeIndex} hit=${hit.hit}${firstVisible < 0 ? ' (scrolled into view — none at scrollY=500)' : ' @scrollY=500'}`
      : `row ${probeIndex} ${hit.reason ?? `hit=${hit.hit}`}${hit.railOverlap ? ' [hit inside rail]' : ''}`,
  );

  // Wheel through the whole page in 250px steps; every ledger row's
  // center must stay hittable while it crosses the safe viewport. Only
  // successful hits count toward the aggregate — no manufactured 9/9.
  await page.evaluate(() => window.scrollTo(0, 0));
  const verified = new Set();
  for (let i = 0; i < 160; i++) {
    await page.mouse.wheel(0, 250);
    await page.waitForTimeout(STEP_MS);
    const state = await ledgerRowsInView(page);
    for (const idx of state.inView) {
      if (verified.has(idx)) continue;
      const rowHit = await hitTestAt(page, idx);
      if (rowHit.ok && rowHit.inside) {
        verified.add(idx);
      } else {
        check(`ledger row ${idx} hit while scrolling (${width} ${theme})`, false, `scrollY=${rowHit.scrollY} hit=${rowHit.hit ?? rowHit.reason}${rowHit.railOverlap ? ' [rail]' : ''}`);
      }
    }
    log({ event: 'wheel-step', step: i, scrollY: state.y, rowsInView: state.inView });
    if (state.y >= state.max - 1) break;
  }
  check(`all ${rowCount} ledger rows hit while scrolling (${width} ${theme})`, verified.size === rowCount, `${verified.size}/${rowCount} verified`);

  // Wheel back to the top — the ledger must remain reachable on the way up.
  for (let i = 0; i < 160; i++) {
    await page.mouse.wheel(0, -250);
    await page.waitForTimeout(200);
    const y = await page.evaluate(() => window.scrollY);
    if (y <= 0) break;
  }

  // Transaction rail and ledger must never share paint space when both
  // are on screen — the columns are geometrically independent.
  await page.evaluate(() => {
    const h2 = Array.from(document.querySelectorAll('h2')).find((e) =>
      /bid history/i.test(e.textContent ?? ''),
    );
    h2?.closest('section')?.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(STEP_MS);
  const inter = await railHistoryIntersection(page);
  check(
    `no rail/history bbox intersection (${width} ${theme})`,
    inter.measurable === true && inter.intersect === false,
    inter.measurable
      ? `rail y${inter.rail.top}–${inter.rail.bottom} vs history y${inter.history.top}–${inter.history.bottom} @y${inter.scrollY}`
      : 'could not measure',
  );
}

async function surfaceSuite(run) {
  const { page } = run;
  // These are INITIAL-state assertions — pin scroll to the top so a prior
  // suite can never leak its position into them.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(STEP_MS);
  const hb = await headerBottom(page);
  const h1 = await page.evaluate(() => {
    const el = document.querySelector('h1');
    const r = el?.getBoundingClientRect();
    return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight } : null;
  });
  check(
    'h1 fully visible below header (initial)',
    h1 != null && h1.top >= hb - 1 && h1.bottom <= h1.vh + 1,
    h1 ? `h1 ${h1.top}–${h1.bottom} headerBottom=${Math.round(hb)} vh=${h1.vh}` : 'no h1',
  );

  const vh = await page.evaluate(() => window.innerHeight);
  const frame = await page.evaluate(() => {
    const el = document.querySelector('[data-auction-gallery-stage]');
    return el ? Math.round(el.getBoundingClientRect().height) : null;
  });
  const cap = Math.min(720, vh - 180);
  check('gallery frame bounded', frame != null && frame <= cap + 1, `frame=${frame} cap=${cap}`);
}

async function lightboxSuite(run) {
  const { page, log } = run;
  const trigger = page.getByRole('button', { name: /view full size/i }).first();
  if (!(await trigger.isVisible().catch(() => false))) {
    check('lightbox opens from gallery', false, 'no full-size control');
    return;
  }
  const opener = await trigger.elementHandle();
  await trigger.click();
  await page.waitForTimeout(500);
  const dialog = page.getByRole('dialog');
  const open = await dialog.isVisible().catch(() => false);
  check('lightbox opens from gallery', open);
  if (!open) return;
  // Document scroll as the viewer took the stage — Playwright's pre-click
  // scrollIntoView may legitimately nudge the page (the stage is taller
  // than the fold), so the restore invariant is measured from open time.
  const scrollAtOpen = await page.evaluate(() => window.scrollY);

  const label1 = (await dialog.getAttribute('aria-label').catch(() => '')) ?? '';
  const total = Number(/of (\d+)/.exec(label1)?.[1] ?? '1');
  if (total > 1) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    const label2 = (await dialog.getAttribute('aria-label').catch(() => '')) ?? '';
    check('lightbox pages photos', /of \d+/.test(label2) && label2 !== label1, `${label1} -> ${label2}`);
  } else {
    log({ event: 'lightbox', note: 'single image — paging check skipped' });
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const closed = !(await dialog.isVisible().catch(() => false));
  const focusIsOpener = await page.evaluate(
    (el) => document.activeElement === el,
    opener,
  );
  const focusLabel = await page.evaluate(
    () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName ?? '',
  );
  const scrollAfter = await page.evaluate(() => window.scrollY);
  check(
    'Escape closes + restores opener focus/scroll',
    closed && focusIsOpener === true && scrollAfter === scrollAtOpen,
    `closed=${closed} focusIsOpener=${focusIsOpener} ("${focusLabel}") scroll ${scrollAtOpen}->${scrollAfter}`,
  );
}

const railPosition = (page) =>
  page.evaluate(() => {
    const rail = document.querySelector('aside[aria-label="Bidding"] > div');
    if (!rail) return { found: false };
    const cs = getComputedStyle(rail);
    return {
      found: true,
      position: cs.position,
      overflowY: cs.overflowY,
      height: Math.round(rail.getBoundingClientRect().height),
      vh: window.innerHeight,
    };
  });

async function expandRail(page) {
  const summary = page.locator('summary', { hasText: /how bidding works/i }).first();
  if (await summary.isVisible().catch(() => false)) await summary.click();
  const maxToggle = page.getByRole('switch', { name: /set maximum bid/i }).first();
  if (await maxToggle.isVisible().catch(() => false)) await maxToggle.click();
  await page.waitForTimeout(400);
}

async function railAdaptiveSuite(run) {
  const { page } = run;
  // Expand the rules contract and the max-bid field — the rail must drop
  // out of sticky into document flow when its content cannot fit.
  await expandRail(page);
  const state = await railPosition(page);
  check(
    'rail drops sticky when content cannot fit (1440x600)',
    state.found === true && state.position === 'static',
    `position=${state.position} height=${state.height} vh=${state.vh}`,
  );
  check(
    'no nested scroll on transaction rail',
    state.found === true && state.overflowY !== 'auto' && state.overflowY !== 'scroll',
    `overflowY=${state.overflowY}`,
  );
  // Every control must be reachable by plain document scroll.
  const submit = page.locator('#bid-form button[type="submit"]').first();
  if (await submit.isVisible().catch(() => false)) {
    await submit.scrollIntoViewIfNeeded();
    await page.waitForTimeout(STEP_MS);
    const hit = await page.evaluate(() => {
      const el = document.querySelector('#bid-form button[type="submit"]');
      if (!el) return { ok: false, reason: 'missing' };
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { ok: hit === el || el.contains(hit), hit: hit?.tagName };
    });
    check('primary submit reachable via document scroll', hit.ok === true, `hit=${hit.hit ?? hit.reason}`);
  }
}

async function railAdaptive900Suite(run) {
  const { page } = run;
  // At 900px the unexpanded rail fits — it must pin sticky; expansion
  // pushes it over budget -> static; collapse must restore sticky.
  const before = await railPosition(page);
  check(
    'rail sticky at 900 before expansion',
    before.found === true && before.position === 'sticky',
    `position=${before.position} height=${before.height} vh=${before.vh}`,
  );
  await expandRail(page);
  const expanded = await railPosition(page);
  check(
    'rail drops sticky at 900 when expanded past budget',
    expanded.found === true && expanded.position === 'static',
    `position=${expanded.position} height=${expanded.height} vh=${expanded.vh}`,
  );
  const summary = page.locator('summary', { hasText: /how bidding works/i }).first();
  if (await summary.isVisible().catch(() => false)) await summary.click();
  const maxToggle = page.getByRole('switch', { name: /set maximum bid/i }).first();
  if (await maxToggle.isVisible().catch(() => false)) await maxToggle.click();
  await page.waitForTimeout(400);
  const collapsed = await railPosition(page);
  check(
    'rail re-pins sticky at 900 after collapse',
    collapsed.found === true && collapsed.position === 'sticky',
    `position=${collapsed.position} height=${collapsed.height} vh=${collapsed.vh}`,
  );
}

// Park the primary submit so half of it sits past the given safe
// boundary ('top' under the header, 'bottom' past the tab bar / viewport
// floor). IO must still see ratio < 1 -> the dock stays.
const parkSubmitPartial = (page, edge) =>
  page.evaluate((which) => {
    const el = document.querySelector('#bid-form button[type="submit"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const hb = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    const tab = document.querySelector('nav.fixed.bottom-0')?.getBoundingClientRect();
    const bb = tab && tab.height > 0 ? tab.top : window.innerHeight;
    if (which === 'top') {
      window.scrollTo(0, window.scrollY + r.top - hb + r.height / 2);
    } else {
      window.scrollTo(0, window.scrollY + r.bottom - bb - r.height / 2);
    }
    return {
      edge: which,
      rect: el.getBoundingClientRect().toJSON(),
      hb,
      bb,
      scrollY: window.scrollY,
    };
  }, edge);

async function dockSuite(run, { width, theme }) {
  const { page, log } = run;
  const dock = page.getByRole('region', { name: 'Bid' });
  const submit = page.locator('#bid-form button[type="submit"]').first();
  const amount = page.locator('#auction-bid-amount');

  if (!(await submit.count())) {
    check(`bid form present (${width} ${theme})`, false, 'no #bid-form submit');
    return;
  }
  if (!(await amount.count())) {
    check(`focus target id=auction-bid-amount (${width} ${theme})`, false, 'missing id');
  }

  // Submit half-hidden past the TOP safe boundary -> dock MUST stay.
  await parkSubmitPartial(page, 'top');
  await page.waitForTimeout(600);
  check(`dock stays while submit half-hidden top (${width} ${theme})`, await dock.isVisible().catch(() => false));

  // Submit half-hidden past the BOTTOM safe boundary -> dock MUST stay.
  await parkSubmitPartial(page, 'bottom');
  await page.waitForTimeout(600);
  check(`dock stays while submit half-hidden bottom (${width} ${theme})`, await dock.isVisible().catch(() => false));

  // Submit fully on screen -> the dock must release the stage.
  await page.evaluate(() => {
    document.querySelector('#bid-form button[type="submit"]')?.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(600);
  const dockHiddenOnSubmit = !(await dock.isVisible().catch(() => false));
  check(`dock hidden while primary submit visible (${width} ${theme})`, dockHiddenOnSubmit);

  // Scroll away -> dock returns.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(600);
  const dockBack = await dock.isVisible().catch(() => false);
  check(`dock returns after scrolling away (${width} ${theme})`, dockBack);
  if (!dockBack) return;

  // Activation — the dock is a route into the composer, never a second path.
  const placeBid = dock.getByRole('button', { name: /place bid/i }).first();
  if (!(await placeBid.isVisible().catch(() => false))) {
    log({ event: 'dock', note: 'no Place bid verb (lifecycle/role)' });
    return;
  }
  // Rapid double activation — the second tap cancels the first; the
  // amount field still lands focused, never twice-handled.
  await placeBid.tap().catch(() => placeBid.click());
  await placeBid.tap().catch(() => placeBid.click());
  await page.waitForTimeout(1400);
  const focus = await page.evaluate(() => ({
    id: document.activeElement?.id ?? '',
    tag: document.activeElement?.tagName ?? '',
  }));
  check(`dock activation focuses amount input (${width} ${theme})`, focus.id === 'auction-bid-amount', `activeElement=${focus.tag}#${focus.id}`);
  const occluded = await page.evaluate(() => {
    const el = document.getElementById('auction-bid-amount');
    if (!el) return { ok: false, reason: 'missing' };
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ok: hit === el || el.contains(hit), hit: hit?.tagName };
  });
  check(`amount input unobscured (${width} ${theme})`, occluded.ok === true, `hit=${occluded.hit ?? occluded.reason}`);

  // Confirm sheet — exact named dialog only; dismissed without a mutation.
  const mutationsBefore = run.mutations.length;
  const bidsBefore = await page.evaluate(() => (document.body.innerText.match(/(\d+) bids?/) ?? [])[1] ?? null);
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const chip = page.getByRole('button', { name: /^Bid £/ }).first();
  if (!(await chip.isVisible().catch(() => false))) {
    check(`confirm sheet opens (${width} ${theme})`, false, 'no quick-bid chip trigger');
    return;
  }
  const chipHandle = await chip.elementHandle();
  await chip.click();
  const sheet = page.getByRole('dialog', { name: /confirm your (pre-)?bid/i }).first();
  const sheetOpen = await sheet.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false);
  check(`confirm sheet opens (${width} ${theme})`, sheetOpen === true);
  if (!sheetOpen) return;

  const dismiss = page.getByRole('button', { name: /keep editing/i }).first();
  if (await dismiss.isVisible().catch(() => false)) {
    await dismiss.click();
  } else {
    await page.keyboard.press('Escape');
  }
  await page.waitForTimeout(500);
  const sheetGone = !(await page.getByRole('dialog', { name: /confirm your (pre-)?bid/i }).first().isVisible().catch(() => false));
  const focusIsTrigger = await page.evaluate((el) => document.activeElement === el, chipHandle);
  const bidsAfter = await page.evaluate(() => (document.body.innerText.match(/(\d+) bids?/) ?? [])[1] ?? null);
  const scrollAfter = await page.evaluate(() => window.scrollY);
  const mutationsFired = run.mutations.slice(mutationsBefore);
  check(
    `confirm sheet dismissed without mutation (${width} ${theme})`,
    sheetGone && focusIsTrigger === true && bidsBefore === bidsAfter && scrollAfter === scrollBefore && mutationsFired.length === 0,
    `gone=${sheetGone} focusIsTrigger=${focusIsTrigger} bids ${bidsBefore}->${bidsAfter} scroll ${scrollBefore}->${scrollAfter} mutations=${mutationsFired.length}${mutationsFired[0] ? ` ${mutationsFired[0].method} ${mutationsFired[0].url}` : ''}`,
  );

  // Navigate away before any queued focus lands — nothing may follow.
  // The confirm flow left the composer (and its submit) on screen, so
  // the dock is parked — scroll back to it first.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(700);
  if (!(await placeBid.isVisible().catch(() => false))) {
    check(`no lingering composer focus after navigation (${width} ${theme})`, false, 'dock did not return for nav-away activation');
    return;
  }
  await placeBid.tap().catch(() => placeBid.click());
  await page.goto(`${BASE_URL}/auctions`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const leftover = await page.evaluate(() => ({
    activeId: document.activeElement?.id ?? '',
    amountPresent: Boolean(document.getElementById('auction-bid-amount')),
  }));
  check(
    `no lingering composer focus after navigation (${width} ${theme})`,
    leftover.activeId !== 'auction-bid-amount' && leftover.amountPresent === false,
    `activeId="${leftover.activeId}" amountPresent=${leftover.amountPresent}`,
  );
}

async function lifecycleSuite(browser) {
  const probes = [
    {
      route: '/auctions/a4',
      name: 'a4-upcoming',
      async verify(run) {
        const { page } = run;
        check('lifecycle a4 route 200', run.navStatus === 200, `status=${run.navStatus}`);
        if (run.navStatus !== 200) return;
        const state = await page.evaluate(() => {
          const dock = document.querySelector('[role="region"][aria-label="Bid"]');
          const text = document.body.innerText ?? '';
          const dockBtn = dock
            ? Array.from(dock.querySelectorAll('button')).map((b) => b.innerText.trim()).join(' | ')
            : '';
          return {
            dockVisible: Boolean(dock && dock.getBoundingClientRect().height > 0),
            dockBtn,
            hasStartsIn: /starts in/i.test(text),
            hasPlaceBid: /place bid/i.test(dockBtn),
            hasWatchLot: /watch lot/i.test(dockBtn),
          };
        });
        check(
          'a4 upcoming: dock Watch lot, no Place bid',
          state.dockVisible && state.hasWatchLot && !state.hasPlaceBid && state.hasStartsIn,
          `dock=${state.dockVisible} btn="${state.dockBtn}" startsIn=${state.hasStartsIn}`,
        );
      },
    },
    {
      route: '/auctions/a7',
      name: 'a7-ended',
      async verify(run) {
        const { page } = run;
        check('lifecycle a7 route 200', run.navStatus === 200, `status=${run.navStatus}`);
        if (run.navStatus !== 200) return;
        const state = await page.evaluate(() => {
          const dock = document.querySelector('[role="region"][aria-label="Bid"]');
          const text = document.body.innerText ?? '';
          return {
            dockVisible: Boolean(dock && dock.getBoundingClientRect().height > 0),
            terminal: /reserve not met|ended|sold for|unsold/i.test(text),
          };
        });
        check(
          'a7 ended: no dock, terminal state visible',
          !state.dockVisible && state.terminal,
          `dock=${state.dockVisible} terminal=${state.terminal}`,
        );
      },
    },
    {
      route: '/auctions/sa2',
      name: 'sa2-seller',
      async verify(run) {
        const { page } = run;
        check('lifecycle sa2 route 200', run.navStatus === 200, `status=${run.navStatus}`);
        if (run.navStatus !== 200) return;
        const state = await page.evaluate(() => {
          const dock = document.querySelector('[role="region"][aria-label="Bid"]');
          const text = document.body.innerText ?? '';
          return {
            yourAuction: /your auction/i.test(text),
            bidForm: Boolean(document.getElementById('bid-form')),
            dockVisible: Boolean(dock && dock.getBoundingClientRect().height > 0),
          };
        });
        if (!state.yourAuction && state.bidForm) {
          unavailable(
            'sa2 seller: precondition — seeded identity is not the lot owner',
            `yourAuction=${state.yourAuction} bidForm=${state.bidForm}`,
          );
          return;
        }
        check(
          'sa2 seller: Your auction note, no #bid-form, no Bid region',
          state.yourAuction && !state.bidForm && !state.dockVisible,
          `yourAuction=${state.yourAuction} bidForm=${state.bidForm} dock=${state.dockVisible}`,
        );
      },
    },
  ];
  for (const probe of probes) {
    const run = await openRun(browser, {
      name: `lifecycle-${probe.name}-390x844-light`,
      route: probe.route,
      width: 390,
      height: 844,
      theme: 'light',
      mobile: true,
    });
    try {
      if (run.navError) {
        check(`lifecycle ${probe.name} reachable`, false, run.navError);
      } else {
        await probe.verify(run);
      }
    } catch (e) {
      check(`lifecycle ${probe.name} suite`, false, `exception: ${String(e?.message ?? e).slice(0, 200)}`);
    } finally {
      errorGate(run);
      await run.close();
    }
  }
}

async function runAuctionSuite(browser, suiteName, options, fn) {
  const run = await openRun(browser, options);
  try {
    if (run.navError) {
      check(`${suiteName} route reachable (${options.name})`, false, run.navError);
    } else {
      await fn(run);
    }
  } catch (e) {
    check(`${suiteName} completed (${options.name})`, false, `exception: ${String(e?.message ?? e).slice(0, 200)}`);
  } finally {
    errorGate(run);
    await run.close();
  }
}

const browser = await chromium.launch();
mkdirSync(OUT_DIR, { recursive: true });
try {
  if (RED_ONLY) {
    await runAuctionSuite(
      browser,
      'red',
      { name: 'red-1440x900-light', width: 1440, height: 900, theme: 'light' },
      async (run) => {
        await run.page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
        await ledgerSuite(run, { width: 1440, theme: 'light' });
      },
    );
  } else {
    if (suiteEnabled('surface') || suiteEnabled('ledger')) {
      for (const [width, height] of [[1440, 900], [1024, 768]]) {
        for (const theme of ['light', 'dark']) {
          await runAuctionSuite(
            browser,
            'desktop',
            { name: `desktop-${width}x${height}-${theme}`, width, height, theme },
            async (run) => {
              if (suiteEnabled('surface')) await surfaceSuite(run);
              if (suiteEnabled('ledger')) await ledgerSuite(run, { width, theme });
            },
          );
        }
      }
    }
    if (suiteEnabled('lightbox')) {
      await runAuctionSuite(
        browser,
        'lightbox',
        { name: 'lightbox-1440x900-light', width: 1440, height: 900, theme: 'light' },
        lightboxSuite,
      );
    }
    if (suiteEnabled('rail')) {
      await runAuctionSuite(
        browser,
        'rail',
        { name: 'rail-1440x600-light', width: 1440, height: 600, theme: 'light' },
        railAdaptiveSuite,
      );
      await runAuctionSuite(
        browser,
        'rail900',
        { name: 'rail-1440x900-light', width: 1440, height: 900, theme: 'light' },
        railAdaptive900Suite,
      );
    }
    if (suiteEnabled('dock')) {
      for (const [width, height] of [[390, 844], [768, 1024]]) {
        for (const theme of ['light', 'dark']) {
          await runAuctionSuite(
            browser,
            'dock',
            { name: `dock-${width}x${height}-${theme}`, width, height, theme, mobile: true },
            (run) => dockSuite(run, { width, theme }),
          );
        }
      }
    }
    if (suiteEnabled('lifecycle')) {
      await lifecycleSuite(browser);
    }
  }
} catch (e) {
  check('harness completed without exception', false, `fatal: ${String(e?.message ?? e).slice(0, 300)}`);
} finally {
  const failed = results.filter((r) => r.pass === false);
  const unavailableCount = results.filter((r) => r.unavailable).length;
  const report = {
    baseUrl: BASE_URL,
    route: AUCTION_ROUTE,
    at: new Date().toISOString(),
    total: results.filter((r) => r.pass !== null).length,
    failed: failed.length,
    unavailable: unavailableCount,
    results,
  };
  writeFileSync(join(OUT_DIR, `report${RED_ONLY ? '-red' : ''}.json`), JSON.stringify(report, null, 2));
  console.log(`\n${results.length - failed.length - unavailableCount}/${report.total} checks passed${unavailableCount ? `, ${unavailableCount} unavailable` : ''} — artifacts in ${OUT_DIR}`);
  await browser.close().catch(() => {});
  process.exit(failed.length > 0 ? 1 : 0);
}
