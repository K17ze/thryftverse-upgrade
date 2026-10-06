import { readFileSync, statSync } from 'node:fs';
const stats = JSON.parse(
  readFileSync('.next/diagnostics/route-bundle-stats.json', 'utf8'),
);
const route = process.argv[2] ?? '/accessibility';
const r = stats.find((x) => x.route === route);
const rows = r.firstLoadChunkPaths
  .map((p) => {
    const rel = p.split(/[\\/]/).slice(1).join('/');
    return [rel, statSync('.next/' + rel).size];
  })
  .sort((a, b) => b[1] - a[1]);
for (const [f, sz] of rows.slice(0, 15))
  console.log((sz / 1024).toFixed(1).padStart(8) + ' KiB  ' + f);
console.log('total raw:', (r.firstLoadUncompressedJsBytes / 1024).toFixed(1), 'KiB');
const big = rows.find(([f]) => !f.includes('turbopack'));
const src = readFileSync('.next/' + big[0], 'utf8');
for (const probe of [
  'react-icons', 'livekit', '@tanstack', 'zustand', 'fixture',
  'unsplash', 'simplewebauthn', 'qrcode', 'usePathname', 'createContext',
]) console.log(probe, src.includes(probe));
