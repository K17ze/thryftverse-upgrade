import fs from "node:fs";
import path from "node:path";

const ROOTS = { web: "web/src", native: "frontend/src" };
const BENCH = JSON.parse(fs.readFileSync("research/competitor-benchmarks.json", "utf8"));

function readTree(root) {
  const out = [];
  (function walk(dir) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/.(tsx|ts|jsx|js|css)$/.test(e.name)) continue;
      out.push({ rel: path.relative(".", p).split(path.sep).join("/"), text: fs.readFileSync(p, "utf8") });
    }
  })(root);
  return out;
}
const FILES = {}; for (const k in ROOTS) FILES[k] = readTree(ROOTS[k]);

const AXES = JSON.parse(fs.readFileSync("research/ui-parity-axes.json", "utf8"));
const report = { generatedAt: new Date().toISOString(), roots: {} };
for (const k in FILES) {
  const files = FILES[k];
  const axisOut = [];
  for (const ax of AXES) {
    const hitFiles = {};
    let total = 0;
    const byPattern = {};
    for (const [patName, src] of Object.entries(ax.patterns)) {
      const re = new RegExp(src, "g");
      let n = 0;
      for (const f of files) { const m = f.text.match(re); if (!m) continue; n += m.length; hitFiles[f.rel] = (hitFiles[f.rel] || 0) + m.length; }
      byPattern[patName] = n; total += n;
    }
    const top = Object.entries(hitFiles).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const touched = Object.keys(hitFiles).length;
    axisOut.push({ id: ax.id, name: ax.name, total, filesTouched: touched, fileSharePct: Number(((touched / files.length) * 100).toFixed(1)), byPattern, benchmark: ax.benchmark, topOffenders: top.map(t => t[0] + " x" + t[1]) });
  }
  report.roots[k] = { filesScanned: files.length, linesScanned: files.reduce((a, f) => a + f.text.split(String.fromCharCode(10)).length, 0), axes: axisOut };
}
fs.writeFileSync("research/measurements/ui-parity-audit.json", JSON.stringify(report, null, 2));
for (const k in report.roots) {
  const r = report.roots[k];
  console.log("#### " + k + " (" + r.filesScanned + " files, " + r.linesScanned + " lines)");
  for (const ax of r.axes) {
    console.log("  [" + ax.id + "] " + ax.name + "  hits=" + ax.total + "  files=" + ax.filesTouched + " (" + ax.fileSharePct + " pct)");
  }
}
fs.writeFileSync("research/measurements/ui-parity-audit.md", JSON.stringify(report, null, 2));