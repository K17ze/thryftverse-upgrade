import fs from "fs";
import path from "path";

const ROOT = process.argv[2] || "c:/Users/User/Desktop/thryftverse-upgrade/web/src";
const files = [];
function walk(d) {
  let entries;
  try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name === "node_modules") continue; walk(p); }
    else if (/\.(tsx|ts|jsx|css)$/.test(e.name)) files.push(p);
  }
}
walk(ROOT);

const CHECKS = [
  ["hardcoded_radius", /borderRadius:\s*\d+/g, 1],
  ["full_pill_radius", /borderRadius:\s*(9999|99999|999|1000|9001)\b/g, 2],
  ["contentFit_cover", /contentFit="cover"/g, 2],
  ["shadow_chrome", /shadow(?:Color|Opacity|Radius|Offset)/g, 1],
  ["uppercase_eyebrow", /textTransform:\s*["']uppercase/g, 2],
  ["gradient_chrome", /LinearGradient|RadialGradient/g, 2],
  ["blur_chrome", /BlurView|backdropFilter/g, 2],
  ["hardcoded_hex", /["']#[0-9a-fA-F]{3,8}["']/g, 1],
  ["ts_any", /:\s*any\b|as any\b/g, 2],
  ["coming_soon", /coming soon/i, 4],
  ["alert_dialog", /Alert\.alert\(/g, 2],
  ["emoji_in_ui", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, 3],
  ["literal_icon_size", /size=\{[0-9]{1,2}\}/g, 1],
  ["blanket_memo", /React\.memo\(/g, 1],
  ["hardcoded_height", /height:\s*[0-9]{2,}\b/g, 1],
  ["no_press_state", /<Pressable/g, 0],
  ["empty_state_text", /no (items|results|data) yet/i, 0],
  ["css_box_shadow", /box-shadow:/g, 2],
  ["css_radius_literal", /border-radius:\s*\d+/g, 1],
  ["css_gradient", /linear-gradient|radial-gradient|conic-gradient/g, 2],
  ["css_backdrop_filter", /backdrop-filter/g, 3],
  ["tw_shadow_utility", /\bshadow-(sm|md|lg|xl|2xl)\b/g, 2],
  ["tw_round_xl", /\brounded-(xl|2xl|3xl)\b/g, 2],
  ["tw_gradient_utility", /\b(bg-(gradient|linear)-to|bg-linear-to)/g, 2],
  ["tw_blur_utility", /\bbackdrop-blur\b/g, 3],
  ["tw_anim_utility", /\banimate-(pulse|spin|bounce|ping)\b/g, 2],
  ["text_glyph_icon", /[▲▼↑↓★✓✔•→]/g, 3],
  ["lorem_or_dummy", /lorem ipsum|dummy|sample data|TODO: replace/i, 3],
];

let total = {};
let pressables = 0, a11yLabels = 0, touchTargets = 0;
const scored = [];
const bigFiles = [];

for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const lines = src.split("\n").length;
  const rel = "src/" + path.relative(ROOT, f).split(path.sep).join("/");
  const hits = {};
  let score = 0;
  for (const [key, re, w] of CHECKS) {
    const m = src.match(re);
    const n = m ? m.length : 0;
    if (n) { hits[key] = n; total[key] = (total[key] || 0) + n; score += n * w; }
  }
  pressables += (src.match(/<Pressable/g) || []).length;
  a11yLabels += (src.match(/accessibilityLabel/g) || []).length;
  touchTargets += (src.match(/minHeight:\s*(4[0-9]|5[0-9])|minWidth:\s*(4[0-9]|5[0-9])/g) || []).length;
  if (lines > 400) bigFiles.push([rel, lines]);
  if (score > 0) scored.push([score, rel, lines, hits]);
}

scored.sort((a, b) => b[0] - a[0]);
bigFiles.sort((a, b) => b[1] - a[1]);

console.log("=== FILE INVENTORY ===");
console.log("files scanned:", files.length);
const byDir = {};
for (const f of files) {
  const rel = ["", ...path.relative(ROOT, f).split(path.sep)];
  const d = rel.length > 2 ? rel.slice(1, 3).join("/") : rel[1];
  byDir[d] = (byDir[d] || 0) + 1;
}
Object.entries(byDir).sort((a, b) => b[1] - a[1]).slice(0, 25).forEach(([d, n]) => console.log("  ", d, n));

console.log("\n=== AI-SLOP SIGNAL TOTALS ===");
Object.entries(total).sort((a, b) => b[1] - a[1]).forEach(([k, n]) => console.log("  ", k.padEnd(20), n));
console.log("   Pressable usages:", pressables, "| accessibilityLabel:", a11yLabels, "| 44+pt minHeight/Width:", touchTargets);

console.log("\n=== FILES OVER 400 LINES (kitchen-sink risk) ===");
bigFiles.slice(0, 30).forEach(([f, l]) => console.log("  ", l.toString().padStart(5), f));
console.log("  total:", bigFiles.length);

console.log("\n=== TOP 35 SLOP-DENSE FILES ===");
scored.slice(0, 35).forEach(([s, f, l, h]) => {
  console.log("  score", String(s).padStart(4), "|", l.toString().padStart(5), "lines |", f);
  console.log("        ", Object.entries(h).map(([k, v]) => k + ":" + v).join(" "));
});

console.log("\n=== SLOP BY SURFACE / COMPONENT FAMILY ===");
const bySurface = {};
for (const [s, f, l, h] of scored) {
  const parts = f.split("/");
  let surface = parts[1] === "app"
    ? "route:" + (parts[2] || "(root)").replace(/\[(id|username|orderId)\]/g, "[x]")
    : parts.slice(1, 3).join("/");
  bySurface[surface] = bySurface[surface] || { score: 0, files: 0 };
  bySurface[surface].score += s;
  bySurface[surface].files += 1;
}
Object.entries(bySurface)
  .sort((a, b) => b[1].score - a[1].score)
  .slice(0, 30)
  .forEach(([k, v]) => console.log("  ", String(v.score).padStart(5), k, "(" + v.files + " files)");
