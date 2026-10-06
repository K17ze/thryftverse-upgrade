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

const bump = (h, k, n = 1) => { if (k) h[k] = (h[k] || 0) + n; };

// ---- 1. FULL TYPE ROLE CENSUS (every role actually declared in the bridge) ----
const ROLES = [
  "micro", "caption", "meta", "label", "body", "body-emphasis", "body-large",
  "caption-elevated", "numeric-meta", "section-title", "item-title", "price-list",
  "screen-title", "price-hero", "hero", "editorial-title", "editorial-hero",
  "editorial-display", "wordmark", "wordmark-lg", "h1", "h2", "h3", "eyebrow",
];
const typeHist = {};
let typeTotal = 0;

// ---- 2. ARBITRARY-VALUE (off-token) CENSUS ----
const ARB = {
  "text-[Npx]": /\btext-\[\d+(\.\d+)?px\]/g,
  "text-[N]": /\btext-\[\d+\](?![a-z])/g,
  "text-[clamp]": /\btext-\[clamp/g,
  "leading-[N]": /\bleading-\[[\d.]+\]/g,
  "tracking-[N]": /\btracking-\[(-?[\d.]+px|none)\]/g,
  "uppercase": /\buppercase\b/g,
  "gap-[N]": /\bgap(?:-x|-y)?-\[\d/g,
  "p/px-[N]": /\bp(?:x|y|t|b|l|r)?-\[\d/g,
  "w/h-[N]": /\b[wh]-\[\d/g,
  "max-w-[N]": /\bmax-w-\[\d/g,
  "rounded-[N]": /\brounded-\[\d/g,
  "border-[N]": /\bborder-\[\d/g,
  "shadow-[literal]": /\bshadow-\[#/g,
  "font-[literal]": /\bfont-\[/g,
};
const arbTotals = {};

// ---- 3. ACCENT / CHROME DISCIPLINE ----
const accentHist = {};
const brandPerFile = {};
const ACCENT = {
  "bg-brand": /\bbg-brand\b(?!-)/g,
  "text-brand": /\btext-brand\b(?!-)/g,
  "border-brand": /\bborder-brand\b(?!-)/g,
  "bg-danger": /\bbg-danger\b(?!-)/g,
  "bg-success": /\bbg-success\b(?!-)/g,
  "bg-warning": /\bbg-warning\b(?!-)/g,
  "bg-coown": /\bbg-coown/g,
  "bg-antique-gold": /\bbg-antique-gold\b/g,
  "bg-rating-star": /\bbg-rating-star\b/g,
};

// ---- 4. RAW HEX IN COMPONENT SOURCE (off-palette) ----
const hexByFile = {};

// ---- 5. MEDIA GRAMMAR ----
const mediaHist = {};
const MEDIA = {
  "object-cover": /\bobject-cover\b/g,
  "object-contain": /\bobject-contain\b/g,
  "object-position": /\bobject-position\b/g,
  "aspect-square": /\baspect-square\b/g,
  "aspect-video": /\baspect-video\b/g,
  "aspect-[arbitrary]": /\baspect-\[/g,
  "raw-img": /<img\b/g,
  "next-image": /\bnext\/image/g,
  "blur-placeholder": /\bplaceholderBlur|blurDataURL/g,
};

// ---- 6. MOTION ----
const motionHist = {};
const MOTION = {
  "transition-all": /\btransition-all\b/g,
  "transition-generic": /\btransition\b(?!-\w)/g,
  "duration-arbitrary": /\bduration-\[\d+\]/g,
  "animate-arbitrary": /\banimate-\[/g,
  "motion-safe": /\bmotion-safe:/g,
  "motion-reduce": /\bmotion-reduce:/g,
  "hover-utility": /\bhover:/g,
  "group-hover": /\bgroup-hover:/g,
};

for (const { p, rel } of rows) {
  const src = fs.readFileSync(p, "utf8");
  for (const r of ROLES) {
    const re = new RegExp("\\btext-" + r.replace(/[-]/g, "-") + "\\b", "g");
    const m = src.match(re);
    if (m) { bump(typeHist, r, m.length); typeTotal += m.length; }
  }
  for (const [k, re] of Object.entries(ARB)) { const m = src.match(re); if (m) bump(arbTotals, k, m.length); }
  let fileBrand = 0;
  for (const [k, re] of Object.entries(ACCENT)) {
    const m = src.match(re);
    if (m) { bump(accentHist, k, m.length); if (k === "bg-brand" || k === "text-brand") fileBrand += m.length; }
  }
  if (fileBrand) brandPerFile[rel] = fileBrand;
  const hex = src.match(/["'#]#[0-9a-fA-F]{6}\b/g);
  if (hex && !rel.includes("globals.css") && !rel.includes("tokens.ts")) hexByFile[rel] = hex.length;
  for (const [k, re] of Object.entries(MEDIA)) { const m = src.match(re); if (m) bump(mediaHist, k, m.length); }
  for (const [k, re] of Object.entries(MOTION)) { const m = src.match(re); if (m) bump(motionHist, k, m.length); }
}

const show = (title, h) => {
  console.log("\n=== " + title + " ===");
  const e = Object.entries(h).sort((a, b) => b[1] - a[1]);
  const total = e.reduce((s, [, v]) => s + v, 0);
  e.forEach(([k, v]) => console.log("  " + k.padEnd(22), String(v).padStart(5), " " + ((v / total) * 100).toFixed(1) + "%"));
  console.log("  TOTAL".padEnd(22), String(total).padStart(5));
};

console.log("TARGET:", ROOT, "| files:", rows.length);
show("TYPE ROLE CENSUS", typeHist);
console.log("  (declared roles in bridge: 20+ | roles actually used:", Object.keys(typeHist).length, ")");
show("ARBITRARY-VALUE (OFF-TOKEN) CENSUS", arbTotals);
show("ACCENT / CHROME CENSUS", accentHist);
show("MEDIA GRAMMAR CENSUS", mediaHist);
show("MOTION CENSUS", motionHist);

console.log("\n=== FILES WITH >=6 BRAND-COLOUR USAGES (accent scarcity check) ===");
Object.entries(brandPerFile).filter(([, v]) => v >= 6).sort((a, b) => b[1] - a[1]).slice(0, 25)
  .forEach(([k, v]) => console.log("  " + String(v).padStart(4), k));
console.log("  files with any brand usage:", Object.keys(brandPerFile).length);

console.log("\n=== RAW HEX IN COMPONENT SOURCE (off-palette) ===");
const hexTotal = Object.values(hexByFile).reduce((s, v) => s + v, 0);
console.log("  total literal hexes:", hexTotal, "in", Object.keys(hexByFile).length, "files");
Object.entries(hexByFile).sort((a, b) => b[1] - a[1]).slice(0, 20).forEach(([k, v]) => console.log("  " + String(v).padStart(4), k));
