#!/usr/bin/env node
/**
 * Wave-34 control-height adoption — the clean half (2026-11-04).
 *
 * Bars adopt the new Control.topBar rung (VNT-022: Vinted's `nav_height`
 * and `actionBarSize` 56dp, 13× in layouts, plus `bundle_items_header_height`
 * 56). Primary CTAs adopt the already-published DockConstants.primaryButtonHeight.
 * Every swap is value-preserving. The remaining 52/56 sites are rows,
 * inputs and secondary controls whose grammar is per-surface; they are
 * registered, drop-only, by controlHeightLedger.test.ts and deferred.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const BAR = 'minHeight: Control.topBar,';
const CTA = 'minHeight: DockConstants.primaryButtonHeight,';

const SITES = [
  // full-width chrome bars — one occurrence each (verified by census)
  { file: 'src/components/chat/ChatListingContextBar.tsx', token: 'Control', all: true, to: BAR },
  { file: 'src/components/chat/ChatTopBar.tsx', token: 'Control', all: true, to: BAR },
  { file: 'src/components/coown/CoOwnMarketHeader.tsx', token: 'Control', all: true, to: BAR },
  { file: 'src/components/coown/asset-detail/CoOwnDossierRibbon.tsx', token: 'Control', all: true, to: BAR },
  { file: 'src/components/flagship/FlagshipHeader.tsx', token: 'Control', all: true, to: BAR },
  { file: 'src/components/trade/TradeHeader.tsx', token: 'Control', all: true, to: BAR },
  // primary CTAs — auth/login social + verify + save
  { file: 'src/components/login/authLandingStyles.ts', token: 'DockConstants', all: true, to: CTA },
  { file: 'src/components/login/loginScreenStyles.ts', token: 'DockConstants', all: true, to: CTA },
  { file: 'src/screens/SignUpScreen.tsx', token: 'DockConstants', pattern: /minHeight: 52(?![\d.])/, to: CTA, expect: 1 },
  { file: 'src/screens/EditProfileScreen.tsx', token: 'DockConstants', block: 'saveBtn', to: CTA, expect: 1 },
];

function ensureImport(src, file, token) {
  if (new RegExp(`import\\s*\\{[^}]*\\b${token}\\b[^}]*\\}\\s*from`).test(src)) return src;
  const lines = src.split('\n');
  let anchor = -1;
  for (let i = 0; i < lines.length; i++) if (/^import\s.*;\s*$/.test(lines[i])) anchor = i;
  if (anchor < 0) throw new Error(`no import anchor in ${file}`);
  const rel = path.relative(path.dirname(file), 'src/theme/designTokens').replace(/\\/g, '/');
  lines.splice(anchor + 1, 0, `import { ${token} } from '${rel}';`);
  return lines.join('\n');
}

let swaps = 0;
for (const site of SITES) {
  let src;
  try { src = readFileSync(site.file, 'utf8'); } catch { if (site.optional) { console.log(`skip (path moved): ${site.file}`); continue; } throw new Error(`missing ${site.file}`); }
  let out;
  if (site.block) {
    // replace the first `minHeight: <n>` inside the named style block
    const blockRe = new RegExp(`(${site.block}:\\s*\\{[^}]*?)minHeight:\\s*\\d+(?![\\d.])([^}]*\\})`, 's');
    const m = src.match(blockRe);
    if (!m) throw new Error(`block ${site.block} not found in ${site.file}`);
    out = src.replace(blockRe, (_w, a, b) => `${a}${site.to.replace(/,$/, '')}${b}`);
  } else if (site.all) {
    out = src.replace(/minHeight:\s*5[26](?![\d.])/g, site.to.replace(/,$/, ''));
  } else {
    out = src.replace(site.pattern, site.to.replace(/,$/, ''));
  }
  if (out === src) { if (site.optional) { console.log(`skip (no match): ${site.file}`); continue; } throw new Error(`no match in ${site.file}`); }
  const n = (src.match(/minHeight:\s*5[26](?![\d.])/g) || []).length - (out.match(/minHeight:\s*5[26](?![\d.])/g) || []).length;
  if (site.expect && n !== site.expect) throw new Error(`${site.file}: expected ${site.expect} swaps, saw ${n}`);
  out = ensureImport(out, site.file, site.token);
  writeFileSync(site.file, out);
  swaps += n;
  console.log(`${site.file}: ${n} swaps -> ${site.to.replace(/,$/, '')}`);
}
console.log(`APPLIED: ${swaps} control-height adoptions`);
