/*
 * Brand display-name consistency gate.
 *
 * Contract (decided from the measurements in .flagship/oct13-rea/brand-variants-2026-10-16.json —
 * every shipped reference app shows its own name in one capitalisation and reserves lowercase for
 * identifiers):
 *
 *   Thryftverse   display form — everything a person reads
 *   thryftverse   identifier form — package ids, hosts, schemes, storage keys, slugs
 *   THRYFTVERSE   stylised lockup — only the exception sites listed below
 *   ThryftVerse   banned — an internal capitalisation alongside another form
 *
 * Rules, all decidable:
 *   A. Any spelling that case-folds to "thryftverse" and is not exactly one of the three accepted
 *      forms is a violation. This catches ThryftVerse today and any future drift tomorrow.
 *   B. The all-caps lockup is allowed only at the declared exception sites, each with a reason. An
 *      exception that no longer matches a real occurrence is itself an error, so stale allowances fail.
 *   C. Inside the copy catalogues, a lowercase form is a violation unless the text is a URL, a host,
 *      or a handle — the same distinction the references make.
 *   D. The Expo configuration must declare the display form as the app name and keep the identifier
 *      fields lowercase.
 */
import fs from 'node:fs';
import path from 'node:path';

export const DISPLAY = 'Thryftverse';
export const IDENTIFIER = 'thryftverse';
export const LOCKUP = 'THRYFTVERSE';

export const LOCKUP_EXCEPTIONS = [
  {
    file: 'src/components/BrandedSplash.tsx',
    reason: 'Per-letter animated wordmark. Its accessibilityLabel carries the readable name.',
  },
  {
    file: 'src/__tests__/notificationFeedSectioning.test.ts',
    reason: 'Provenance comment citing the report file by its real name, whose filename carries the lockup. Not a rendered surface.',
  },
];
// Runtime identifiers such as __THRYFTVERSE_THEME_OVERRIDE__ and __THRYFTVERSE_ACCENT_OVERRIDE__ are
// not listed here: they are underscore-joined, so they are not standalone occurrences of the name and
// the contract does not speak to them. The first version of this list claimed them as exceptions and
// the gate reported them as stale, which is the gate correcting the author rather than the reverse.

const ROOT = process.cwd();
const SKIP = new Set(['node_modules', 'android', 'build', '__snapshots__', 'generated']);
const EXTENSIONS = /\.(ts|tsx|js|mjs|cjs|json)$/;
const COPY_CATALOGUES = [/^src\/i18n\/locales\/[a-z-]+\.json$/, /^src\/i18n\/index\.ts$/];
// A lowercase form in copy is fine when it is part of an address or a handle, never as a name.
// A hashtag carries a tag the person is typing, not the product's name, so `#thryftverse` is the
// same case as `@thryftverse`: the sigil is what distinguishes a token from a name.
const IDENTIFIER_IN_TEXT = /(https?:\/\/|www\.|\.com|\.app|\.dev|@thryftverse|#thryftverse|thryftverse:\/\/|thryftverse\.|-upgrade|_[tT]hryftverse_|"slug"|"scheme"|"package"|bundleIdentifier)/;

const walk = (target, out = []) => {
  if (!fs.existsSync(target)) return out;
  const st = fs.statSync(target);
  if (st.isFile()) { out.push(target); return out; }
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (EXTENSIONS.test(entry.name)) out.push(full);
  }
  return out;
};

const isCopyCatalogue = (rel) => COPY_CATALOGUES.some((re) => re.test(rel));

export const scanBrandConsistency = () => {
  const violations = [];
  const lockupSites = new Map();
  const acceptedCounts = { [DISPLAY]: 0, [IDENTIFIER]: 0, [LOCKUP]: 0 };

  const files = walk(path.join(ROOT, 'src'));
  for (const file of files) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { continue; }
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!/thryftverse/i.test(line)) continue;
      const matches = line.match(/\bthryftverse\b/gi) ?? [];
      for (const found of matches) {
        if (found === DISPLAY) { acceptedCounts[DISPLAY] += 1; continue; }
        if (found === IDENTIFIER) {
          if (isCopyCatalogue(rel) && !IDENTIFIER_IN_TEXT.test(line)) {
            violations.push({ file: rel, line: i + 1, form: found, rule: 'C', text: line.trim().slice(0, 160) });
          } else {
            acceptedCounts[IDENTIFIER] += 1;
          }
          continue;
        }
        if (found === LOCKUP) {
          acceptedCounts[LOCKUP] += 1;
          const entry = lockupSites.get(rel) ?? { count: 0, examples: [] };
          entry.count += 1;
          if (entry.examples.length < 2) entry.examples.push({ line: i + 1, text: line.trim().slice(0, 120) });
          lockupSites.set(rel, entry);
          continue;
        }
        violations.push({ file: rel, line: i + 1, form: found, rule: 'A', text: line.trim().slice(0, 160) });
      }
    }
  }

  const staleExceptions = [];
  for (const exception of LOCKUP_EXCEPTIONS) {
    if (!lockupSites.has(exception.file)) staleExceptions.push(exception);
  }
  const unallowedLockup = [...lockupSites.keys()].filter(
    (file) => !LOCKUP_EXCEPTIONS.some((e) => e.file === file),
  );

  // Rule D — the Expo configuration.
  const appConfigPath = path.join(ROOT, 'app.json');
  const configFindings = [];
  let config = null;
  if (fs.existsSync(appConfigPath)) {
    config = JSON.parse(fs.readFileSync(appConfigPath, 'utf8')).expo ?? {};
    if (config.name !== DISPLAY) {
      configFindings.push({ field: 'expo.name', found: config.name, expected: DISPLAY, rule: 'D' });
    }
    for (const [field, value] of [
      ['slug', config.slug],
      ['scheme', config.scheme],
      ['android.package', config.android?.package],
      ['ios.bundleIdentifier', config.ios?.bundleIdentifier],
    ]) {
      const identifierOnly = String(value ?? '').toLowerCase().includes(IDENTIFIER) && !String(value ?? '').includes(DISPLAY);
      if (!identifierOnly) configFindings.push({ field, found: value, expected: 'identifier form only', rule: 'D' });
    }
    for (const [key, value] of Object.entries(config.ios?.infoPlist ?? {})) {
      if (!/^NS.*UsageDescription$/.test(key)) continue;
      if (String(value).includes('ThryftVerse') || String(value).includes(LOCKUP)) {
        configFindings.push({ field: `ios.infoPlist.${key}`, found: String(value).slice(0, 80), expected: DISPLAY, rule: 'D' });
      }
    }
  }

  return { filesScanned: files.length, acceptedCounts, violations, staleExceptions, unallowedLockup, configFindings, lockupSites: [...lockupSites.entries()] };
};

const format = (result) => {
  const lines = [];
  lines.push('brand display-name forms accepted: ' + JSON.stringify(result.acceptedCounts));
  lines.push('files scanned: ' + result.filesScanned);
  for (const v of result.violations) lines.push(`  VIOLATION rule ${v.rule} ${v.file}:${v.line} "${v.form}" — ${v.text}`);
  for (const s of result.staleExceptions) lines.push(`  STALE EXCEPTION ${s.file} — ${s.reason}`);
  for (const f of result.unallowedLockup) lines.push(`  UNALLOWED ALL-CAPS SITE ${f}`);
  for (const c of result.configFindings) lines.push(`  CONFIG rule ${c.rule} ${c.field} = ${JSON.stringify(c.found)}`);
  return lines.join('\n');
};

if (process.argv[1] && process.argv[1].endsWith('brand-consistency.mjs')) {
  const result = scanBrandConsistency();
  console.log(format(result));
  const failed = result.violations.length > 0 || result.staleExceptions.length > 0
    || result.unallowedLockup.length > 0 || result.configFindings.length > 0;
  if (failed) {
    console.log('BRAND CONTRACT FAILED');
    process.exitCode = 1;
  } else {
    console.log('BRAND CONTRACT OK');
  }
}
