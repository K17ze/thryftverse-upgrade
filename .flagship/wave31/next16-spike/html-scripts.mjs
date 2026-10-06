// gzip-sum the <script src> files an HTML page references.
// Usage: MSYS_NO_PATHCONV=1 node html-scripts.mjs <distDir> <htmlFile>
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
const [dist, htmlFile] = process.argv.slice(2);
const html = readFileSync(htmlFile, 'utf8');
const srcs = [
  ...new Set([...html.matchAll(/src="([^"]+\.js[^"]*)"/g)].map((m) => m[1])),
];
let total = 0;
let raw = 0;
for (const s of srcs) {
  const f = join(dist, s.replace(/^\/_next\//, ''));
  const b = readFileSync(f);
  raw += b.length;
  total += gzipSync(b, { level: 9 }).length;
}
console.log(
  `${htmlFile}: ${srcs.length} scripts, raw ${(raw / 1024).toFixed(1)} KiB, gzip ${(total / 1024).toFixed(1)} KiB`,
);
