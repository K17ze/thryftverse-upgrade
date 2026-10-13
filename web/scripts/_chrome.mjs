// _chrome.mjs — the deterministic browser context every browser gate shares.
//
// A screenshot gate is only as trustworthy as its determinism. Everything here
// exists to remove a known source of pixel drift between two runs of the same
// commit: session state, the wall clock, fonts still loading, images decoding
// late, hover state, scroll position, motion, and locale-dependent formatting.
//
// Run against a production server (`next build && next start`). A dev server
// injects its own indicator overlay and resolves fonts differently, which is not
// the thing we are trying to protect.
import { chromium } from 'playwright';

export const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3017';

// Relative timestamps ("2h ago", "ends in 4m") are rendered from the clock. Two
// runs at different times would differ by real elapsed time, so the clock is
// pinned for gate runs.
export const FROZEN_NOW_ISO = '2026-10-05T12:00:00.000Z';

const VIEWPORT_DEFAULTS = { width: 1440, height: 900 };

export function seedFixtureSession(frozenIso) {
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
    // Pinned on purpose: a real timestamp here would make every surface that
    // reads it differ between two runs of the same commit.
    prefs.state = { ...(prefs.state ?? {}), ageConfirmedAt: new Date(fixed).toISOString() };
    localStorage.setItem(prefsKey, JSON.stringify(prefs));
  } catch {
    // Fixture bootstrap is best-effort: a surface that cannot read its store
    // still renders, and the gate should see what a user would see.
  }

  class FrozenDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(fixed);
      else super(...args);
    }
    static now() {
      return fixed;
    }
  }
  window.Date = FrozenDate;
}

/**
 * Lab collector for the performance gate. It runs before any app script so LCP
 * and CLS are observed from the first paint — the only way those two metrics
 * exist, since neither is readable from a buffered snapshot afterwards.
 */
function perfCollector() {
  const state = {
    fcp: null,
    lcp: 0,
    cls: 0,
    shifts: 0,
    shiftSources: [],
    longTasks: 0,
    longTaskMs: 0,
    blockingMs: 0,
    interactions: 0,
    inpMs: null,
  };
  window.__perf = state;

  // A shift is only fixable if the report says what moved. Layout-shift sources
  // are not always element nodes, so both shapes are read and, failing those,
  // the frame is fingerprinted: the next section under the shifted region is the
  // fastest way to a real cause.
  const describe = (item) => {
    const node = item && item.node ? item.node : item;
    if (node && node.nodeType === 1) {
      const id = node.id ? `#${node.id}` : '';
      const cls = Array.from(node.classList ?? [])
        .slice(0, 3)
        .map((c) => `.${c}`)
        .join('');
      return `${String(node.tagName).toLowerCase()}${id}${cls}`.slice(0, 120);
    }
    const nodeName = node?.nodeName ?? item?.nodeName ?? null;
    if (nodeName) return String(nodeName).toLowerCase();
    if (item?.disappeared) return 'disappeared';
    return 'unattributed';
  };

  const frameBelow = (timeMs) => {
    try {
      const skip = /^(HTML|HEAD|BODY|SCRIPT|LINK|META|STYLE|TITLE)$/;
      const elements = document.elementsFromPoint(
        Math.round(window.innerWidth / 2),
        Math.max(1, Math.round(window.innerHeight * 0.2)),
      );
      const el = elements.find((candidate) => !skip.test(String(candidate.tagName)));
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        at: timeMs,
        element: describe(el),
        top: Math.round(rect.top),
        height: Math.round(rect.height),
      };
    } catch {
      return null;
    }
  };

  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.entryType === 'paint' && entry.name === 'first-contentful-paint') {
          state.fcp = Math.round(entry.startTime);
        } else if (entry.entryType === 'largest-contentful-paint') {
          state.lcp = Math.max(state.lcp, Math.round(entry.startTime));
        } else if (entry.entryType === 'layout-shift' && !entry.hadRecentInput) {
          state.cls = Math.round((state.cls + entry.value) * 10000) / 10000;
          state.shifts += 1;
          if (state.shiftSources.length < 8) {
            state.shiftSources.push({
              value: Math.round(entry.value * 10000) / 10000,
              at: Math.round(entry.startTime),
              sources: (entry.sources ?? []).slice(0, 3).map(describe),
              frame: entry.value >= 0.01 ? frameBelow(Math.round(entry.startTime)) : null,
            });
          }
        } else if (entry.entryType === 'longtask') {
          // Main-thread cost, measured in the page instead of through CDP:
          // Chrome's Performance.getMetrics stopped reporting ScriptDuration and
          // NodeCount, and a gate cannot rest on names a browser may drop.
          state.longTasks += 1;
          state.longTaskMs += Math.round(entry.duration);
          state.blockingMs += Math.round(Math.max(0, entry.duration - 50));
        } else if (entry.entryType === 'event') {
          // INP as the spec defines it: input delay plus the processing that the
          // input caused. The worst interaction wins, which is why this is a max.
          const delay = Math.max(0, entry.processingStart - entry.startTime);
          const processing = Math.max(0, entry.processingEnd - entry.processingStart);
          state.inpMs = Math.max(state.inpMs ?? 0, Math.round(delay + processing));
        }
      }
    });
    observer.observe({ type: 'paint', buffered: true });
    observer.observe({ type: 'largest-contentful-paint', buffered: true });
    observer.observe({ type: 'layout-shift', buffered: true });
    observer.observe({ type: 'longtask', buffered: true });
    try {
      observer.observe({ type: 'event', durationThreshold: 40 });
    } catch {
      // Older browsers: the gate reports inpMs null rather than guessing it.
    }
  } catch {
    // If the browser cannot observe them the gate reports null rather than a
    // number it did not measure.
  }
}

/**
 * Launch a browser once and reuse it for a whole gate run — launching per page
 * is the single biggest cost in these scripts and adds startup jitter.
 */
export async function launchBrowser() {
  return chromium.launch();
}

/**
 * Open one surface in a pinned context and return a page whose content has
 * settled enough to be measured or screenshotted.
 *
 * `perf` arms a lab collector before any app script runs, so LCP and CLS are
 * observed rather than guessed. `onResponse` is attached before navigation,
 * because a response listener attached after navigation only sees what loaded
 * late — which is not what a per-route budget measures.
 */
export async function openSurface(browser, surface, { theme = 'dark', perf = false, onResponse = null } = {}) {
  const width = surface.width ?? VIEWPORT_DEFAULTS.width;
  const height = surface.height ?? VIEWPORT_DEFAULTS.height;
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    colorScheme: theme,
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
  });
  await context.addInitScript(seedFixtureSession, FROZEN_NOW_ISO);
  if (perf) await context.addInitScript(perfCollector);
  const page = await context.newPage();
  page.setDefaultNavigationTimeout(60_000);
  // Attach the descriptor so later probes can build page-specific selectors
  // instead of guessing a class name that another page does not use.
  page.surfaceDescriptor = { route: surface.route, width, height };
  if (onResponse) page.on('response', onResponse);

  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error?.message ?? error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 200));
  });

  const response = await page.goto(`${BASE_URL}${surface.route}`, { waitUntil: 'domcontentloaded' }).catch(() => null);
  await settle(page);
  return { page, context, response, errors };
}

/**
 * Wait for the parts of a page that finish after DOMContentLoaded: fonts,
 * images, then a short settle so lazy mounts land. Never throws — a surface
 * that never goes idle is itself a finding the caller should see.
 *
 * Every wait here is bounded on purpose. `img.decode()` never resolves for a
 * lazy image that has not started loading, and an unbounded settle turns a
 * twelve-surface run into a hung process; a bounded settle turns the same
 * situation into a frame that simply shows what the page had drawn by then,
 * which is what the eye would have seen too.
 */
export async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page
    .evaluate(async () => {
      const withTimeout = (promise, ms) =>
        Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);
      if (document.fonts?.ready) await withTimeout(document.fonts.ready, 3000).catch(() => {});
      const margin = 200;
      const inFrame = (img) => {
        if (img.complete) return false;
        const rect = img.getBoundingClientRect();
        return rect.bottom > -margin && rect.top < window.innerHeight + margin;
      };
      const images = Array.from(document.images ?? []).filter(inFrame);
      await Promise.allSettled(images.map((img) => withTimeout(img.decode(), 2000)));
    })
    .catch(() => {});
  await page.waitForTimeout(400);
  await page
    .evaluate(() => {
      document.activeElement?.blur?.();
      window.scrollTo(0, 0);
    })
    .catch(() => {});
  await page.mouse.move(-10, -10);
}

/**
 * Screenshot with CSS animations frozen at their end state. `reduce` motion is
 * already pinned on the context; this closes the gap for animations the app
 * declares directly.
 */
export async function shoot(page, file) {
  await page.screenshot({ path: file, animations: 'disabled', fullPage: false });
}
