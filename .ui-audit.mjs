import fs from "fs";
import path from "path";

const ROOT = process.argv[2];
const rows = [];
(function walk(d) {
  let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of es) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx|ts|css)$/.test(e.name)) rows.push({ p, rel: path.relative(ROOT, p).split(path.sep).join("/") });
  }
})(ROOT);

const hist = {};
const bump = (h, k, n = 1) => { if (k) h[k] = (h[k] || 0) + n; };
const totals = {};
const routeStats = {};
const offenders = {};

const PATTERNS = {
  rounded_md_lg: /\brounded-(md|lg)\b/g,
  rounded_full: /\brounded-full\b/g,
  rounded_sm_or_bare: /\brounded(-sm)?\b(?![-\w])/g,
  rounded_xl_plus: /\brounded-(xl|2xl|3xl)\b/g,
  bordered_box: /\bborder\s+border-/g,
  surface_fill: /\bbg-surface(-alt|-raised|-elevated)?\b/g,
  tw_shadow: /\bshadow-(sm|md|lg|xl|2xl)\b/g,
  tw_gradient: /\b(bg-gradient-to|bg-linear-to|from-\[|via-)/g,
  backdrop_blur: /backdrop-blur/g,
  animate_spin: /\banimate-(spin|pulse|bounce|ping)\b/g,
  text_glyph: /[▲▼↑↓★✓✔•→]/g,
  icon_size_literal: /size=\{(\d{1,2})\}/g,
  text_utility: /\btext-(h1|h2|eyebrow|body-large|body|meta|caption|label)\b/g,
  tnum_numbers: /\btnum\b/g,
  aria_label: /aria-label=/g,
  live_region: /aria-live=|role="status"/g,
  reduced_motion: /prefers-reduced-motion|useReducedMotion/g,
  skeleton: /\bSkeleton\b/g,
  empty_state: /\bEmptyState\b/g,
  retry_action: /Try again|onRetry|Retry/g,
  native_button: /<button/g,
  raw_hex: /["'#]#[0-9a-fA-F]{3,8}\b/g,
  css_radius_literal: /border-radius:\s*[^v;\s]{1,10}\s*;/g,
};

for (const { p, rel } of rows) {
  const src = fs.readFileSync(p, "utf8");
  const lines = src.split("\n").length;
  const route = rel.startsWith("app/") ? ("app/" + (rel.split("/")[1] || "").replace(/\[[^\]]+\]/g, "x")) : rel.split("/").slice(0, 2).join("/");
  const rs = routeStats[route] || (routeStats[route] = { files: 0, lines: 0 });
  rs.files++; rs.lines += lines;
  for (const [key, re] of Object.entries(PATTERNS)) {
    const m = src.match(re);
    if (!m || !m.length) continue;
    bump(totals, key, m.length);
    bump(rs, key, m.length);
    if (key === "icon_size_literal") m.forEach((s) => bump(hist, "icon:" + s, 1));
    if (key === "text_utility") m.forEach((s) => bump(hist, "type:" + s, 1));
    if (key === "rounded_md_lg" || key === "rounded_full" || key === "rounded_xl_plus" || key === "rounded_sm_or_bare") {
      m.forEach((s) => bump(hist, s, 1));
    }
    if (key === "text_glyph") { offenders[rel] = offenders[rel] || []; offenders[rel].push(key + ":" + m.length); }
    if (key === "rounded_xl_plus" || key === "tw_shadow" || key === "backdrop_blur" || key === "tw_gradient") {
      offenders[rel] = offenders[rel] || []; offenders[rel].push(key + ":" + m.length);
    }
  }
}

console.log("TARGET:", ROOT, "| files:", rows.length);
console.log("\n=== SIGNAL TOTALS ===");
Object.entries(totals).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log("  " + k.padEnd(20), v));

console.log("\n=== GEOMETRY GRAMMAR HISTOGRAM (Tailwind radius) ===");
Object.entries(hist).filter(([k]) => k.startsWith("rounded")).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log("  " + k.padEnd(16), v));

console.log("\n=== TYPE SCALE DISTRIBUTION ===");
Object.entries(hist).filter(([k]) => k.startsWith("type:")).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log("  " + k.padEnd(20), v));

console.log("\n=== ICON OPTICAL-SIZE DISTRIBUTION ===");
const iconEntries = Object.entries(hist).filter(([k]) => k.startsWith("icon:")).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
const distinct = iconEntries.length;
console.log("  distinct sizes:", distinct, "->", iconEntries.map(([k, v]) => k.slice(5) + "×" + v).join(" "));

console.log("\n=== STATE COVERAGE BY ROUTE ===");
Object.entries(routeStats)
  .filter(([, v]) => v.files > 1)
  .sort((a, b) => b[1].lines - a[1].lines)
  .slice(0, 24)
  .forEach(([r, v]) => {
    console.log("  " + r.padEnd(28), "files:" + String(v.files).padStart(3), "loc:" + String(v.lines).padStart(6),
      "skel:" + String(v.skeleton || 0).padStart(3), "empty:" + String(v.empty_state || 0).padStart(3),
      "retry:" + String(v.retry_action || 0).padStart(3), "live:" + String(v.live_region || 0).padStart(3),
      "round-lg/md:" + String(v.rounded_md_lg || 0).padStart(3), "surf:" + String(v.surface_fill || 0).padStart(3), "border:" + String(v.bordered_box || 0).padStart(3));
  });

console.log("\n=== CHROME-OFFENDER FILES (radius-xl / shadow / blur / gradient) ===");
Object.entries(offenders)
  .filter(([, v]) => v.some((x) => !x.startsWith("text_glyph")))
  .sort((a, b) => b[1].length - a[1].length)
  .slice(0, 25)
  .forEach(([f, v]) => console.log("  ", f, "→", v.join(" ")));
