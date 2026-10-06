// Spike tool: per-route first-load JS from a Next 16 Turbopack distDir.
// Reads <distDir>/diagnostics/route-bundle-stats.json and gzip-sums the
// listed chunk files — the same methodology Next <=15 used for the printed
// "First Load JS" column (gzipSize of each first-load file).
// Usage: node route-stats.mjs <distDir> <outCsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, resolve, basename } from 'node:path';

const [distDir = '.next', out = 'route-stats.csv'] = process.argv.slice(2);
const dist = resolve(distDir);
const stats = JSON.parse(
  readFileSync(join(dist, 'diagnostics', 'route-bundle-stats.json'), 'utf8'),
);

const rows = [['route', 'first_load_uncompressed_bytes', 'first_load_gzip_bytes']];
for (const r of stats) {
  let gzipTotal = 0;
  for (const p of r.firstLoadChunkPaths) {
    // paths are written relative to the project root with the dist dir as
    // the first segment (e.g. ".next\\static\\chunks\\x.js")
    const rel = p.split(/[\\/]/).slice(1).join('/');
    const abs = join(dist, rel);
    gzipTotal += gzipSync(readFileSync(abs), { level: 9 }).length;
  }
  rows.push([r.route, r.firstLoadUncompressedJsBytes, gzipTotal]);
}
writeFileSync(out, rows.map((r) => r.join(',')).join('\n') + '\n');
console.log(`wrote ${rows.length - 1} routes -> ${out}`);
