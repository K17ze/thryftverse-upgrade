// _perf-probe.mjs — one-page probe that answers two questions about the perf
// gate: which CDP metric names this Chromium actually returns, and why the
// asset-footprint total came back as ~1 KB when the build ships ~103 KB of
// shared chunks. Diagnostic only; not a gate.
import { launchBrowser, openSurface } from './_chrome.mjs';
import { SURFACES } from './_visual-surfaces.mjs';

const surface = SURFACES.find((s) => s.id === process.argv[2] || 'home-1440');
const browser = await launchBrowser();
const seen = [];
const handle = await openSurface(browser, surface, {
  perf: true,
  onResponse: (response) => {
    seen.push({
      url: response.url(),
      status: response.status(),
      contentLength: response.headers()['content-length'] ?? null,
      transferLength: response.headers()['x-nextjs-cache'] ?? null,
    });
  },
});

const client = await handle.page.context().newCDPSession(handle.page);
await client.send('Performance.enable');
const metrics = await client.send('Performance.getMetrics');
const list = Array.isArray(metrics) ? metrics : (metrics?.metrics ?? []);

const dom = await handle.page.evaluate(() => {
  const scripts = Array.from(document.querySelectorAll('script[src]')).map((s) => s.src);
  const links = Array.from(document.querySelectorAll('link[rel="stylesheet"][href]')).map((l) => l.href);
  const perf = window.__perf ?? null;
  return {
    scripts,
    links,
    scriptCount: scripts.length,
    nodes: document.getElementsByTagName('*').length,
    perf,
    longTaskSupport: typeof PerformanceObserver === 'function',
  };
});

console.log(`surface: ${surface.id} status: ${handle.response?.status()}`);
console.log(`\n--- CDP Performance.getMetrics payload keys (${list.length} entries)`);
for (const entry of list) console.log(`  ${entry.name} = ${entry.value}`);

console.log(`\n--- responses the gate could have measured (${seen.length} total)`);
for (const item of seen) {
  const kind = item.url.includes('/_next/static/chunks/')
    ? 'js'
    : item.url.includes('/_next/static/css/')
      ? 'css'
      : '-';
  if (kind === '-') continue;
  console.log(`  ${kind}  len=${String(item.contentLength).padStart(8)}  ${item.url.replace('http://localhost:3017', '')}`);
}

console.log(`\n--- what the DOM actually references`);
console.log(`  scripts=${dom.scriptCount} stylesheetLinks=${dom.links.length} nodes=${dom.nodes}`);
for (const src of dom.scripts) console.log(`  script ${src.replace('http://localhost:3017', '')}`);
for (const href of dom.links) console.log(`  css    ${href.replace('http://localhost:3017', '')}`);

console.log('\n--- window.__perf');
console.log(JSON.stringify(dom.perf, null, 2));

await handle.context.close();
await browser.close();
