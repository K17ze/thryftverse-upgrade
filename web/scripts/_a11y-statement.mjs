// _a11y-statement.mjs — accessibility-statement rot gate (finding O22).
//
// /accessibility is a public promise page: it names the standard we build to,
// tells people where to report, and dates its own review. Nothing in the type
// system keeps those honest — the page's own premise ("a statement without a
// method is not a statement") makes silent rot the worst outcome: a stale
// review date or a dead report link reads as a promise withdrawn without
// saying so.
//
// Four promises, checked against source text — no build, no browser:
//   wcag-standard  the page still names a WCAG version + conformance level
//   report-route   the page still links a route where a11y issues are reported
//   review-date    "Last reviewed:" still parses and is ≤ 12 months old
//   footer-link    the site footer still links to /accessibility
//
// Run:   node scripts/_a11y-statement.mjs
// Exit:  0 clean · 1 a promise rotted (the failure names which one)
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(WEB, 'src');
const PAGE = join(SRC, 'app', 'accessibility', 'page.tsx');
const FOOTER = join(SRC, 'components', 'layout', 'Footer.tsx');
const rel = (f) => relative(WEB, f).split('\\').join('/');

const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : null);
const page = read(PAGE);
const footer = read(FOOTER);

// ── date parsing ────────────────────────────────────────────────────────────
// The statement writes "Last reviewed: 5 October 2026". Accept the sibling
// forms too ("October 5, 2026", "2026-10-05") so a copy edit fails only on
// age, never on format drift.
const MONTHS = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
  july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
};
const parseReviewed = (src) => {
  const m = src.match(/last\s+reviewed:?\s*([^\n<.}]{4,40})/i);
  if (!m) return { found: false };
  const text = m[1].trim().replace(/[.,;]+$/, '');
  let d = null;
  let mm = text.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (mm && MONTHS[mm[2].toLowerCase()] !== undefined)
    d = new Date(Date.UTC(+mm[3], MONTHS[mm[2].toLowerCase()], +mm[1]));
  mm = text.match(/^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);
  if (!d && mm && MONTHS[mm[1].toLowerCase()] !== undefined)
    d = new Date(Date.UTC(+mm[3], MONTHS[mm[1].toLowerCase()], +mm[2]));
  mm = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!d && mm) d = new Date(Date.UTC(+mm[1], +mm[2] - 1, +mm[3]));
  return { found: true, text, date: d };
};

// ── the promises ────────────────────────────────────────────────────────────
const results = []; // { id, title, ok, note }
const promise = (id, title, ok, note = '') => results.push({ id, title, ok, note });

// (a) named WCAG standard / conformance claim — "WCAG 2.2 Level AA".
if (page === null) {
  promise('wcag-standard', 'statement names a WCAG version + conformance level', false,
    `${rel(PAGE)} is missing — the whole statement is gone`);
} else {
  const m = page.match(/WCAG\s*2\.\d+\s*Level\s*A{1,3}/i);
  promise('wcag-standard', 'statement names a WCAG version + conformance level', !!m,
    m ? `found "${m[0]}"` : 'no "WCAG 2.x Level A/AA/AAA" claim in page source');
}

// (b) contact / report route — a link out to support, help or contact.
if (page === null) {
  promise('report-route', 'statement links a route where a11y issues are reported', false,
    `${rel(PAGE)} is missing — no report route can exist`);
} else {
  const m = page.match(/href=["'](\/(?:support|help|contact)[^"']*)["']/);
  promise('report-route', 'statement links a route where a11y issues are reported', !!m,
    m ? `links ${m[1]}` : 'no href to /support, /help or /contact in page source');
}

// (c) review date ≤ 12 months old. A missing marker, an unparsable date, a
// stale date and a far-future date all mean the promise rotted.
{
  const LIMIT_MS = 366 * 24 * 60 * 60 * 1000; // 12 months, worst case
  const FUTURE_SKEW_MS = 7 * 24 * 60 * 60 * 1000; // tolerate tz/copy-ahead drift
  if (page === null) {
    promise('review-date', 'statement carries a review date ≤ 12 months old', false,
      `${rel(PAGE)} is missing — nothing to review`);
  } else {
    const r = parseReviewed(page);
    const now = Date.now();
    if (!r.found) {
      promise('review-date', 'statement carries a review date ≤ 12 months old', false,
        'no "Last reviewed: <date>" marker in page source');
    } else if (!r.date) {
      promise('review-date', 'statement carries a review date ≤ 12 months old', false,
        `"Last reviewed: ${r.text}" does not parse as a date`);
    } else if (now - r.date.getTime() > LIMIT_MS) {
      const months = Math.floor((now - r.date.getTime()) / (30.44 * 24 * 60 * 60 * 1000));
      promise('review-date', 'statement carries a review date ≤ 12 months old', false,
        `"${r.text}" is ~${months} months old — statement is stale; review it or stop claiming a review cycle`);
    } else if (r.date.getTime() - now > FUTURE_SKEW_MS) {
      promise('review-date', 'statement carries a review date ≤ 12 months old', false,
        `"${r.text}" is dated in the future — a review cannot be claimed ahead of itself`);
    } else {
      promise('review-date', 'statement carries a review date ≤ 12 months old', true,
        `last reviewed ${r.text}`);
    }
  }
}

// (d) the footer still links to /accessibility — both the column-table
// (`href: '/accessibility'`) and a plain attribute form count.
if (footer === null) {
  promise('footer-link', 'site footer still links to /accessibility', false,
    `${rel(FOOTER)} is missing — the link source is gone`);
} else {
  const m = footer.match(/(?:href\s*[:=]\s*)["']\/accessibility["']/);
  promise('footer-link', 'site footer still links to /accessibility', !!m,
    m ? `found ${m[0].trim()}` : `no '/accessibility' href in ${rel(FOOTER)}`);
}

// ── report ──────────────────────────────────────────────────────────────────
const failed = results.filter((r) => !r.ok);
for (const r of results)
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.id.padEnd(14)} ${r.title}${r.note ? ` — ${r.note}` : ''}`);

if (failed.length) {
  console.log(`\n${failed.length} accessibility-statement promise${failed.length === 1 ? '' : 's'} rotted:`);
  for (const r of failed) console.log(`  · ${r.id}: ${r.note}`);
  console.log('fix the promise in the source, or retire the claim — do not edit the gate.');
  process.exit(1);
}
console.log(`\nPASS a11y-statement — ${results.length}/${results.length} promises intact`);
process.exit(0);
