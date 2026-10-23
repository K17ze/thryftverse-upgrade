// anti-patterns.mjs — UPX-2 anti-pattern register as CI detectors.
// Static analysis over web/src/**/*.{ts,tsx}; sibling to ui-contract.mjs
// (which owns the DOM contract against a running server). Every register
// entry is a named detector with a check id — see DESIGN-SYSTEM.md
// §"Anti-pattern register". Violations are reported, never fixed here.
//
// Run:   node scripts/anti-patterns.mjs [--report <path>]
// Exit:  0 clean · 1 violations (report-only checks never fail the run)
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(WEB, 'src');
const argI = process.argv.indexOf('--report');
const REPORT =
  (argI >= 0 ? process.argv[argI + 1] : null) ||
  join(WEB, '..', '.flagship', 'upx-2026-10', 'upx2-anti-patterns.md');

// ── harness ────────────────────────────────────────────────────────────────
const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx?|jsx?)$/.test(e.name)) files.push(p);
  }
})(SRC);

// Length-preserving comment strip so match indexes still map to real lines.
const stripComments = (s) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, a) => a + m.slice(a.length).replace(/[^\n]/g, ' '));

const lineOf = (s, idx) => s.slice(0, idx).split('\n').length;
const lineText = (s, idx) => {
  const start = s.lastIndexOf('\n', idx - 1) + 1;
  let end = s.indexOf('\n', idx);
  if (end < 0) end = s.length;
  return s.slice(start, end).trim().slice(0, 160);
};
const rel = (f) => relative(SRC, f).split('\\').join('/');

const checks = new Map(); // id -> { title, reportOnly, hits: [] }
const check = (id, title, reportOnly = false) => checks.set(id, { title, reportOnly, hits: [] });
const hit = (id, f, s, idx, snippet, note = '') =>
  checks.get(id).hits.push({ file: rel(f), line: lineOf(s, idx), snippet: snippet || lineText(s, idx), note });

// ── 1 · radius-off-vocabulary ─────────────────────────────────────────────
// Vocabulary = the only radius utilities the Tailwind v4 `--radius-*:
// initial` wipe lets emit (globals.css @theme): none(0) rounded(4) sm(4)
// md(8) lg(12) xl(16) rail(18) chat(20) sheet(20) xxl(24) full(999) — plus
// side prefixes and arbitrary px in the same set. Radius 0 IS in the
// vocabulary (eBay ships `none 0`); `none` is its canonical spelling.
const RADIUS_NAMED = new Set(['none', 'sm', 'md', 'lg', 'xl', 'rail', 'chat', 'sheet', 'xxl', 'full']);
const RADIUS_PX = new Set([2, 4, 6, 8, 12, 16, 18, 20, 24, 999, 9999]);
const SIDE = /^(?:t|r|b|l|s|e|ss|se|es|ee|tl|tr|bl|br)$/;
check('radius-off-vocabulary', 'radius outside the token grammar');
{
  const scan = /(?<![\w-])rounded(?:-(?:[a-z0-9]+|\[[^\]]+\]))*/g;
  for (const f of files) {
    const s = stripComments(readFileSync(f, 'utf8'));
    const dyn = s.match(/(?<![\w-])rounded-\$/);
    if (dyn) hit('radius-off-vocabulary', f, s, s.indexOf('rounded-$'), 'rounded-${…}', 'dynamic radius cannot be verified against the vocabulary');
    for (const m of s.matchAll(scan)) {
      const tail = m[0].slice('rounded'.length);
      if (tail === '') continue; // bare `rounded` = pinned 4px token
      const parts = tail.slice(1).split('-');
      const nameParts = parts.length > 1 && SIDE.test(parts[0]) ? parts.slice(1) : parts;
      const last = nameParts[nameParts.length - 1];
      let ok;
      if (last.startsWith('[')) {
        const v = last.slice(1, -1);
        const px = v.match(/^(\d+(?:\.\d+)?)px$/);
        ok = px ? RADIUS_PX.has(Number(px[1])) : /^var\(--radius/.test(v);
      } else {
        ok = nameParts.every((p) => RADIUS_NAMED.has(p));
      }
      if (!ok) hit('radius-off-vocabulary', f, s, m.index, m[0]);
    }
  }
}

// ── 2 · tile-box-shadow ───────────────────────────────────────────────────
// Family = ProductTile + the sibling modules it imports (`./X`, per its
// decomposition header). Tiles are flat media — any shadow is card-soup.
check('tile-box-shadow', 'box-shadow inside the ProductTile family (must be 0)');
{
  const tileFile = files.find((f) => rel(f) === 'components/cards/ProductTile.tsx');
  const family = new Set();
  if (tileFile) {
    family.add(tileFile);
    for (const m of readFileSync(tileFile, 'utf8').matchAll(/from\s+'\.\/(.+?)'/g)) {
      const base = join(dirname(tileFile), m[1]).toLowerCase();
      const child = files.find((f) => f.toLowerCase() === base + '.tsx' || f.toLowerCase() === base + '.ts');
      if (child) family.add(child);
    }
  }
  const scan = /(?<![\w-])(?:drop-)?shadow(?:-[a-zA-Z0-9[\]#/.-]+)?|boxShadow|box-shadow/g;
  for (const f of family) {
    const s = stripComments(readFileSync(f, 'utf8'));
    for (const m of s.matchAll(scan)) hit('tile-box-shadow', f, s, m.index, m[0]);
  }
}

// ── 3 · transition-all ────────────────────────────────────────────────────
// Layout thrash — animate transform/opacity/background/color/border only.
check('transition-all', 'transition-property: all');
for (const f of files) {
  const s = stripComments(readFileSync(f, 'utf8'));
  for (const m of s.matchAll(/(?<![\w-])transition-all\b/g)) hit('transition-all', f, s, m.index, m[0]);
  for (const m of s.matchAll(/transition-property\s*:\s*all|transitionProperty\s*:\s*(['"])all\1/g))
    hit('transition-all', f, s, m.index, m[0].trim());
}

// ── 4 · font-below-11px ───────────────────────────────────────────────────
// The 11px readability floor is TILE-scoped (UPX-7): the benchmark reads
// "nothing on a tile below 11px", while eBay itself ships 10px signal type
// outside tiles (meta rows, badges, timestamps). Sub-11px type — including
// `text-micro`, whose token resolves 10px (globals.css --text-micro) — is
// flagged only inside the tile family (components/cards/**). Outside
// tiles, `text-micro` is the canonical microtype and exempt.
check('font-below-11px', 'font sizes below the 11px floor on tile surfaces (components/cards/**)');
for (const f of files) {
  if (!rel(f).startsWith('components/cards/')) continue;
  const s = stripComments(readFileSync(f, 'utf8'));
  for (const m of s.matchAll(/(?<![\w-])text-\[(\d+(?:\.\d+)?)px\]/g))
    if (Number(m[1]) < 11) hit('font-below-11px', f, s, m.index, m[0]);
  for (const m of s.matchAll(/(?<![\w-])text-\[(\d+(?:\.\d+)?)rem\]/g))
    if (Number(m[1]) * 16 < 11) hit('font-below-11px', f, s, m.index, m[0]);
  for (const m of s.matchAll(
    /font-size\s*:\s*(\d+(?:\.\d+)?)px|fontSize\s*:\s*['"](\d+(?:\.\d+)?)px['"]|fontSize\s*=\s*\{(\d+(?:\.\d+)?)\}|fontSize\s*:\s*(\d+(?:\.\d+)?)(?=\s*[,}\s])/g,
  )) {
    const v = Number(m[1] ?? m[2] ?? m[3] ?? m[4]);
    if (v < 11) hit('font-below-11px', f, s, m.index, m[0].trim());
  }
  for (const m of s.matchAll(/(?<![\w-])text-micro\b/g))
    hit('font-below-11px', f, s, m.index, m[0], 'token resolves 10px (globals.css --text-micro) — below the 11px tile floor');
}

// ── 5 · hover-lift-scale-glow ─────────────────────────────────────────────
// Hover lift/scale/glow is the decorative-chrome tell. Press feedback
// (`active:scale` ≤ 0.97, the .pressable grammar) is the allowed motion.
check('hover-lift-scale-glow', 'hover translate-y / scale-105+ / shadow / drop-shadow');
for (const f of files) {
  const s = stripComments(readFileSync(f, 'utf8'));
  for (const m of s.matchAll(/(?:group-)?hover:-?translate-y(?:-[a-z0-9.]+|\[[^\]]+\])?/g))
    hit('hover-lift-scale-glow', f, s, m.index, m[0]);
  for (const m of s.matchAll(/(?:group-)?hover:scale-(?:\[([^\]]+)\]|([a-z0-9.]+))/g)) {
    const v = m[2] ?? m[1];
    const bad = m[2] != null ? Number(v) >= 105 : Number(v) > 1;
    if (bad) hit('hover-lift-scale-glow', f, s, m.index, m[0]);
  }
  for (const m of s.matchAll(/(?:group-)?hover:(?:drop-)?shadow(?:-[a-zA-Z0-9[\]#/.-]+)?/g))
    hit('hover-lift-scale-glow', f, s, m.index, m[0]);
}

// ── 6 · duplicate-h1-tile-title (report-only, best-effort) ────────────────
// An <h1> whose text equals a tile title on the same route. Tile titles are
// runtime data, so the static check compares h1 text against the fixture
// listing-title corpus (fixture mode is the default data mode) on files
// that render ProductTile or the MasonryGrid that hosts them.
check('duplicate-h1-tile-title', '<h1> text equal to a tile title on the same route', true);
{
  const corpus = new Set();
  for (const f of files) {
    if (!/^lib[\\/]data[\\/]fixtures/.test(rel(f))) continue;
    for (const m of readFileSync(f, 'utf8').matchAll(/\btitle:\s*(['"])((?:\\.|(?!\1).)*)\1/g))
      corpus.add(m[2].replace(/\\'/g, "'").replace(/\s+/g, ' ').trim().toLowerCase());
  }
  const TILE_SURFACE = /<ProductTile\b|<MasonryGrid\b|from\s+'@\/components\/feed\/MasonryGrid'/;
  for (const f of files) {
    if (!f.endsWith('.tsx') || !TILE_SURFACE.test(readFileSync(f, 'utf8'))) continue;
    const s = stripComments(readFileSync(f, 'utf8')).replace(/=>/g, '→');
    for (const m of s.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)) {
      const inner = m[1].replace(/<[^>]+>/g, ' ');
      const literals = [...inner.matchAll(/'([^']*)'|"([^"]*)"|`([^`]*)`/g)].map((x) => x[1] ?? x[2] ?? x[3]);
      const bare = inner.replace(/\{[^}]*\}/g, ' ').replace(/['"`]/g, ' ');
      const dup = [...literals, bare]
        .map((t) => t.replace(/\s+/g, ' ').trim().toLowerCase())
        .find((t) => t && corpus.has(t));
      if (dup) hit('duplicate-h1-tile-title', f, s, m.index, `h1 "${dup}"`, 'equals a fixture tile title on a ProductTile surface');
    }
  }
}

// ── 7 · positive-tabindex ─────────────────────────────────────────────────
// Tabindex itis — positive values break DOM/reading order.
check('positive-tabindex', 'tabindex > 0');
for (const f of files) {
  const s = stripComments(readFileSync(f, 'utf8'));
  for (const m of s.matchAll(/tab[Ii]ndex\s*=\s*\{?\s*(\d+)|tabindex\s*=\s*"(\d+)"/g)) {
    if (Number(m[1] ?? m[2]) > 0) hit('positive-tabindex', f, s, m.index, m[0].trim());
  }
}

// ── 8 · title-tooltip ─────────────────────────────────────────────────────
// Native title tooltips are unstylable, untouchable and delay-hidden —
// visible affordances own the job. Scoped to native interactive elements;
// `title` props on project components (Sheet, EmptyState…) are API, not
// tooltips, and stay out of scope.
check('title-tooltip', 'title= tooltip attribute on native interactive elements');
{
  const INTERACTIVE = /^(?:a|button|input|select|textarea|summary|label|img|svg|iframe)$/;
  for (const f of files) {
    if (!f.endsWith('.tsx')) continue;
    const s = stripComments(readFileSync(f, 'utf8')).replace(/=>/g, '→');
    for (const m of s.matchAll(/<([a-z][a-z0-9]*)((?:[^>]|\n)*?)>/g)) {
      if (!INTERACTIVE.test(m[1]) || !/\stitle\s*=\s*["{]/.test(m[2])) continue;
      hit('title-tooltip', f, s, m.index, `<${m[1]} … title=…`, 'native tooltip on interactive element');
    }
  }
}

// ── 9 · primitive-token-reference ─────────────────────────────────────────
// There is no primitive tier today (DESIGN-SYSTEM.md §5.2) — every `var(--primitive-*)`
// reference resolves to nothing. Pre-guard so a future primitive tier lands as a
// deliberate migration, not as silent breakage.
check('primitive-token-reference', 'var(--primitive-*) reference — no primitive tier exists (§5.2 pre-guard)');
for (const f of files) {
  const s = stripComments(readFileSync(f, 'utf8'));
  for (const m of s.matchAll(/var\(\s*--primitive-[\w-]*/g))
    hit('primitive-token-reference', f, s, m.index, m[0]);
}

// ── 10 · raw-hex-in-component ─────────────────────────────────────────────
// Hex literals bypass the theme vars — dark/light theming dies with them.
// Legit sites are allowlisted explicitly, one comment per entry:
const RAW_HEX_ALLOWLIST = new Map([
  // token tier itself — hex sources that generate the globals.css vars
  ['theme/tokens.ts', 'token definitions — the hex -> CSS-var source of truth'],
  ['lib/accent/accent.ts', 'accent palette definitions — token-tier data, not component styling'],
  ['lib/data/fixtures-content.ts', 'fixture theme data (poster/board covers) — seed content, not UI styling'],
  ['lib/data/fixtures-posters.ts', 'fixture authored CreatorDocument data — document palette, not UI styling'],
  // authored document tier — CreatorDocument contract defaults + palette
  // constants render user-authored content verbatim; theming does not apply
  ['lib/creator/document.ts', 'CreatorDocument contract — authored default/palette constants, not theme styling'],
  ['components/poster/composition/PosterCompositionCanvas.tsx', 'renders authored document colors verbatim — content, not chrome'],
  // print media — @media print ink colours, CSS vars intentionally avoided
  ['components/orders/OrderReceipt.tsx', '@media print stylesheet — literal ink colours'],
  ['app/seller-hub/fulfilment/label/page.tsx', '@media print stylesheet — fulfilment label ink colours'],
  // theme-less surfaces — render before providers/CSS vars exist
  ['app/global-error.tsx', 'theme-less global error page — inline vars replace the theme'],
  ['components/settings/AccessibilityPrefs.tsx', 'high-contrast override vars — mirror the token set verbatim'],
  // platform metadata — must be literal, cannot reference CSS vars
  ['app/icon.tsx', 'generated favicon — ImageResponse requires literal colours'],
  ['app/apple-icon.tsx', 'generated apple-touch icon — ImageResponse literal colours'],
  ['app/manifest.ts', 'PWA manifest — theme_color/background_color are platform metadata'],
  ['app/layout.tsx', 'viewport themeColor meta — browser chrome colour, not CSS'],
]);
check('raw-hex-in-component', 'raw #hex colour literal outside the documented allowlist');
for (const f of files) {
  if (RAW_HEX_ALLOWLIST.has(rel(f))) continue;
  const s = stripComments(readFileSync(f, 'utf8'));
  for (const m of s.matchAll(/#[0-9a-fA-F]{3,8}\b/g))
    hit('raw-hex-in-component', f, s, m.index, m[0], 'use a theme token — hex literals break theming');
}

// ── 11 · aspect-off-rung ──────────────────────────────────────────────────
// Media frames take the named role rungs (globals.css @utility aspect-* +
// native aspect-square). Banned forms: `aspectRatio={0.8}` / `{'0.8'}` /
// `aspectRatio="0.8"` JSX literals, `aspectRatio: '0.8'` / numeric inside
// style={…} objects, and `aspect-[…]` / `aspect-N` arbitrary classes.
// Allowed: data-driven expressions (`aspectRatio={var}`, `x ?? fallback`,
// `String(aspectRatio)`), skeleton mirrors of dynamic media, and
// `aspectRatio: <num>` DATA fields (fixtures, API projections — intrinsic
// media metadata, not frame geometry).
const ASPECT_NUMERIC = /^['"]?\s*\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)*\s*['"]?$/;
check('aspect-off-rung', 'hardcoded aspectRatio literal — use the aspect-* role rungs (globals.css)');
for (const f of files) {
  const s = stripComments(readFileSync(f, 'utf8'));
  // JSX prop literals: aspectRatio={0.8} · {16 / 10} · {'0.8'} · ="0.8"
  for (const m of s.matchAll(/aspectRatio\s*=\s*\{([^}]*)\}/g))
    if (ASPECT_NUMERIC.test(m[1].trim()))
      hit('aspect-off-rung', f, s, m.index, m[0].trim(), 'map to an aspect-* rung class');
  for (const m of s.matchAll(/aspectRatio\s*=\s*(['"])([\d./\s]+)\1/g))
    hit('aspect-off-rung', f, s, m.index, m[0], 'map to an aspect-* rung class');
  // style-object literals: style={{ aspectRatio: '0.8' | 0.8 }}
  for (const m of s.matchAll(/style\s*=\s*\{\{([\s\S]*?)\}\}/g)) {
    const inner = m[1];
    const at = inner.search(/\baspect-?[rR]atio\s*:\s*(['"]?\s*\d)/);
    if (at >= 0)
      hit('aspect-off-rung', f, s, m.index + at, inner.slice(at).split(/[,}]/)[0].trim(), 'map to an aspect-* rung class');
  }
  // arbitrary / numeric aspect classes
  for (const m of s.matchAll(/(?<![\w-])aspect-\[[^\]]*\]|(?<![\w-])aspect-\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?/g))
    hit('aspect-off-rung', f, s, m.index, m[0]);
}

// ── 12 · backdrop-blur-chrome ─────────────────────────────────────────────
// Glass chrome on layout/sticky surfaces is the assembled-not-authored tell.
// Media overlays (scrim legibility) are the only allowed use — none remain
// today; the register is strict.
check('backdrop-blur-chrome', 'backdrop-blur on layout/chrome/sticky surfaces');
for (const f of files) {
  const s = stripComments(readFileSync(f, 'utf8'));
  for (const m of s.matchAll(/(?<![\w-])backdrop-blur(?:-[\w[\]./]+)?/g))
    hit('backdrop-blur-chrome', f, s, m.index, m[0], 'chrome stays flat — blur is for media overlays only');
}

// ── 13 · busy-without-live-region ─────────────────────────────────────────
// `aria-busy` is a live-region state: it tells assistive tech to hold off on
// announcing *a region it is watching*. Attached to anything else it is
// decoration. Measured with `node scripts/_a11y-grammar-probe.mjs`:
//   <div aria-busy aria-label="…"><i></i></div>          → aria-prohibited-attr [serious]
//   <div aria-busy aria-label="…">visible text</div>     → pass (name comes from content)
//   <div role="status" aria-busy aria-label="…">…</div>  → pass, and announced
// The defect is the missing live region, never the label. wave28 converted 146
// skeleton regions to role="status"; this detector keeps that at zero and also
// catches the mirror-image bug: `aria-busy` on the node that *carries* the
// announcement inside an aria-live region, which suppresses the very message
// it means to announce. Controls are exempt — `aria-busy` on a button that is
// mid-action is a legal state on the element the user is operating on.
check('busy-without-live-region', 'aria-busy outside a live region');
{
  const GENERIC_TAGS = new Set([
    'div', 'span', 'p', 'section', 'article', 'figure', 'ul', 'ol', 'li', 'nav', 'aside',
  ]);
  const LIVE_ROLE = /^(status|log|alert|alertdialog|progressbar|marquee|timer)$/;

  for (const f of files) {
    const s = stripComments(readFileSync(f, 'utf8'));
    // Single forward scan keeping a stack of open tags, so "is this inside a
    // live region?" is answered from real ancestry instead of guessed. Tag ends
    // are found with brace tracking: `disabled={a > b}` must not end a tag.
    const stack = [];
    for (let i = 0; i < s.length; i += 1) {
      if (s[i] !== '<') continue;
      const head = /^<(\/?)([a-zA-Z][\w.]*)/.exec(s.slice(i, i + 64));
      if (!head) continue;
      const tag = head[2];
      const closing = head[1] === '/';
      let depth = 0;
      let end = -1;
      for (let j = i + head[0].length; j < s.length; j += 1) {
        const c = s[j];
        if (c === '{' || c === '(' || c === '[') depth += 1;
        else if (c === '}' || c === ')' || c === ']') depth -= 1;
        else if (c === '>' && depth === 0) {
          end = j;
          break;
        }
        if (depth < 0) break;
      }
      if (end < 0) continue;
      if (closing) {
        // The stack holds {tag, live} entries — lastIndexOf(tag) compared the
        // tag STRING to entry objects, always returned -1, and the stack never
        // popped: a live region's `live` stuck for the rest of the file and
        // under-reported every aria-busy after it. Scan backward on .tag.
        let at = -1;
        for (let k = stack.length - 1; k >= 0; k -= 1) {
          if (stack[k].tag === tag) { at = k; break; }
        }
        if (at >= 0) stack.length = at;
        i = end;
        continue;
      }
      const attrs = s.slice(i + tag.length + 1, end);
      if (GENERIC_TAGS.has(tag) && /\baria-busy\b/.test(attrs) && !/\brole=/.test(attrs)) {
        if (!stack.some((a) => a.live)) {
          hit('busy-without-live-region', f, s, i, s.slice(i, Math.min(end + 1, i + 150)).replace(/\s+/g, ' '),
            'give the region role="status", or drop aria-busy: on an aria-hidden skeleton it announces nothing, and on the node that holds the loading text inside an aria-live region it suppresses that text');
        }
      }
      if (s[end - 1] !== '/') {
        const role = /\brole=["']?([a-z]+)/.exec(attrs);
        stack.push({ tag, live: (role && LIVE_ROLE.test(role[1])) || /\baria-live=/.test(attrs) });
      }
      i = end;
    }
  }
}

// ── 14 · aria-label-text-mismatch (report-only, heuristic) ─────────────────
// Label-in-Name, inverted: a static aria-label that shares NO significant
// token with the element's visible inner text is usually a stale copy-paste
// ("Close" labelled "Open menu") — assistive tech announces something the
// sighted user never sees. Report-only and heuristic by design, scoped to
// *controls*: aria-label on a landmark/structure region (section, aside, nav,
// form, role="group"…) is the region's NAME, which correctly differs from its
// content — only interactive elements carry a visible label the accessible
// name should agree with. Dynamic labels are unverifiable statically, and
// icon-only controls (no rendered inner text — glyphs, entities, lone
// symbols) are skipped by construction since aria-label IS their name. Same
// tag-stack scan as detector 13; inner text accumulates up the stack so
// nested <span> children count toward the parent's visible text.
check('aria-label-text-mismatch', 'aria-label shares no significant token with its visible inner text', true);
{
  const STOP = new Set([
    'the', 'and', 'for', 'you', 'your', 'with', 'this', 'that', 'are', 'was',
    'all', 'any', 'not', 'from', 'into', 'per', 'via', 'now', 'new',
  ]);
  // Significant tokens = real words only (≥3 chars); dropping anything with
  // code punctuation (=>, calls, member access) keeps expression-tail leaks
  // like `cond && ` from masquerading as visible text.
  const tokens = (t) =>
    new Set(
      t
        .replace(/&[a-zA-Z#0-9]+;/g, ' ') // &times;/&#215; are glyphs, not words
        .toLowerCase()
        .split(/[^a-z0-9'-]+/)
        .filter((w) => w.length >= 3 && /^[a-z][a-z'-]*$/.test(w) && !STOP.has(w)),
    );
  // Label-in-Name applies where a visible label exists: native interactive
  // elements, ARIA widget roles, de-facto controls (onClick/tabIndex on a
  // generic), and components — aria-label passes through them. Landmark and
  // structure elements name regions, not labels, and stay out of scope.
  const INTERACTIVE_TAG = /^(a|button|input|select|textarea|summary|label|option)$/;
  const WIDGET_ROLE =
    /^(button|link|checkbox|radio|switch|tab|menuitem|menuitemcheckbox|menuitemradio|option|slider|spinbutton|combobox|searchbox|textbox|treeitem|gridcell|columnheader|rowheader)$/;
  const isControl = (tag, attrs) => {
    if (/^[A-Z]/.test(tag)) return true;
    if (INTERACTIVE_TAG.test(tag)) return true;
    const role = /\brole\s*=\s*["']?([a-z]+)/.exec(attrs);
    if (role) return WIDGET_ROLE.test(role[1]);
    return /\bonclick\s*=|\btabindex\s*=/i.test(attrs);
  };
  // Text between two tags inside an element: keep raw JSX text and string
  // literals in expression containers ({'hello'}); drop everything else
  // (identifiers, calls) — a conservative approximation of rendered text.
  const gapText = (gap) => {
    let t = '';
    for (const m of gap.matchAll(/\{\s*(['"`])((?:\\.|(?!\1)[\s\S])*?)\1\s*\}/g))
      t += ` ${m[2].replace(/\$\{[^}]*\}/g, ' ')}`;
    let bare = gap;
    for (let k = 0; k < 4; k += 1) bare = bare.replace(/\{[^{}]*\}/g, ' ');
    t += ` ${bare.replace(/\{[\s\S]*$/, ' ').replace(/^[\s\S]*?\}/, ' ')}`;
    return t;
  };
  for (const f of files) {
    if (!f.endsWith('.tsx')) continue;
    const s = stripComments(readFileSync(f, 'utf8'));
    const stack = []; // open elements -> { tag, label|null, control, text, idx, snippet }
    const evaluate = (e) => {
      if (e.label == null || !e.control) return; // no label, dynamic label, aria-hidden, or a region/structure element
      const inner = tokens(e.text);
      if (!inner.size) return; // icon-only / expression-only — nothing visible to compare
      // Long inner text is region content, not a control label — only a short
      // visible label is something the accessible name should agree with.
      if (inner.size > 8 || e.text.trim().length > 100) return;
      if (![...tokens(e.label)].some((w) => inner.has(w)))
        hit(
          'aria-label-text-mismatch', f, s, e.idx, e.snippet,
          `label "${e.label.replace(/\s+/g, ' ').trim().slice(0, 60)}" shares no token with visible text "${e.text.replace(/\s+/g, ' ').trim().slice(0, 60)}"`,
        );
    };
    let i = 0;
    while (i < s.length) {
      const lt = s.indexOf('<', i);
      if (stack.length) stack[stack.length - 1].text += gapText(s.slice(i, lt < 0 ? s.length : lt));
      if (lt < 0) break;
      const head = /^<(\/?)([a-zA-Z][\w.]*)/.exec(s.slice(lt, lt + 64));
      if (!head) { i = lt + 1; continue; } // `<` in an expression (a < b) — not a tag
      const tag = head[2];
      // Tag end with brace tracking, same as detector 13: `disabled={a > b}`.
      let depth = 0;
      let end = -1;
      for (let j = lt + head[0].length; j < s.length; j += 1) {
        const c = s[j];
        if (c === '{' || c === '(' || c === '[') depth += 1;
        else if (c === '}' || c === ')' || c === ']') depth -= 1;
        else if (c === '>' && depth === 0) { end = j; break; }
        if (depth < 0) break;
      }
      if (end < 0) { i = lt + 1; continue; }
      if (head[1] === '/') {
        // Closing tag: pop through the matching open element, evaluating each
        // popped entry and propagating its inner text to the parent.
        let at = -1;
        for (let k = stack.length - 1; k >= 0; k -= 1)
          if (stack[k].tag === tag) { at = k; break; }
        while (at >= 0 && stack.length > at) {
          const e = stack.pop();
          evaluate(e);
          if (stack.length) stack[stack.length - 1].text += ` ${e.text}`;
        }
        i = end + 1;
        continue;
      }
      const attrs = s.slice(lt + tag.length + 1, end);
      let label = null;
      if (!/\baria-hidden\s*=/.test(attrs)) {
        const lm = /\baria-label\s*=\s*("[^"]*"|'[^']*'|\{[^}]*\})/.exec(attrs);
        if (lm) {
          const v = lm[1];
          if (v[0] === '{') {
            // Only {'literal'} / {"literal"} — dynamic expressions stay unverifiable.
            const lit = /^\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1\s*$/.exec(v.slice(1, -1));
            if (lit) label = lit[2];
          } else {
            label = v.slice(1, -1);
          }
        }
      }
      const snippet = s.slice(lt, Math.min(end + 1, lt + 150)).replace(/\s+/g, ' ');
      const control = isControl(tag, attrs);
      if (s[end - 1] === '/') evaluate({ tag, label, control, text: '', idx: lt, snippet }); // self-closing: no inner text possible
      else stack.push({ tag, label, control, text: '', idx: lt, snippet });
      i = end + 1;
    }
    for (const e of stack) evaluate(e); // unclosed remnants (stray `<` in types) — same rules
  }
}

// ── 15 · on-media-status-token ───────────────────────────────────────────
// Theme-scoped status colours (text-warning*, text-danger*, text-success*,
// text-brand) are computed for canvas — on a media scrim they invert the
// wrong way (light-theme warning-text is ~1:1 on the dark scrim). The
// scrim family (text-scrim-warning / -danger / -text-*) is theme-stable by
// construction.
// Enforced leg: ONE quoted segment mixing a canvas status token and an
// on-media marker (drop-scrim / bg-overlay / media-overlay-scrim /
// text-scrim-*) is always a defect — the same class list lands both.
// Ternary branches are evaluated per quoted segment, so a component that
// correctly picks scrim-safe classes for its media branch stays clean.
check('on-media-status-token', 'theme-scoped status colour sharing a class segment with an on-media marker — use text-scrim-*');
// Advisory leg: a canvas status token anywhere in a component that also
// renders scrim chrome is worth an eyeball — the marker may live on a
// parent (e.g. a live dock) rather than in the same segment.
check('on-media-status-token-advisory', 'canvas status token in a file that renders scrim chrome — verify it never lands on media', true);
{
  const STATUS = /\btext-(?:warning|warning-text|danger|danger-text|success|success-text|brand)\b/;
  const ON_MEDIA = /\b(?:drop-scrim|bg-overlay|bg-media-overlay-scrim|from-media-overlay-scrim|text-scrim-text-\w+|text-scrim-warning|text-scrim-danger)\b/;
  const SEGMENT = /'([^'\n]*)'|"([^"\n]*)"/g;
  for (const f of files) {
    const s = stripComments(readFileSync(f, 'utf8'));
    let fileHasMediaChrome = false;
    for (const m of s.matchAll(SEGMENT)) {
      const seg = m[1] ?? m[2] ?? '';
      const hasStatus = STATUS.test(seg);
      const hasMedia = ON_MEDIA.test(seg);
      if (hasStatus && hasMedia)
        hit('on-media-status-token', f, s, m.index, seg.replace(/\s+/g, ' ').trim().slice(0, 80),
          'theme-scoped token on media — swap to the text-scrim-* family');
      if (hasMedia) fileHasMediaChrome = true;
    }
    // Advisory second pass: status tokens in a scrim-chrome file whose
    // segment carried no marker — the element may still sit on media.
    if (fileHasMediaChrome) {
      for (const m of s.matchAll(SEGMENT)) {
        const seg = m[1] ?? m[2] ?? '';
        if (STATUS.test(seg) && !ON_MEDIA.test(seg))
          hit('on-media-status-token-advisory', f, s, m.index, seg.replace(/\s+/g, ' ').trim().slice(0, 80),
            'verify this colour never renders over media');
      }
    }
  }
}

// ── 16 · media-intrinsic-dims-ignored (report-only, heuristic) ────────────
// The media contract carries natural pixel dims — media[].width/height on
// listings, coverWidth/coverHeight on look/poster/moodboard/live covers,
// mediaWidth/mediaHeight on editorial units — precisely so a render can
// reserve honest geometry instead of a guessed box. A file that has those
// fields in scope but still mounts <img>/<Image>/<AppImage> with NO
// geometry mechanism at all (no aspectRatio prop, no aspect-* class, no
// width/height/naturalWidth attrs, no fill) is the CLS gap the contract
// was built to close. File-level gate + tag-level reservation scan, both
// heuristic: a hit means "verify this element consumes the available dims
// or reserves its box another way" — never a hard failure.
check('media-intrinsic-dims-ignored', 'image render with no reserved geometry while natural-dims fields are in scope', true);
{
  const DIMS_SCOPE =
    /\b(?:naturalWidth|naturalHeight|mediaWidth|mediaHeight|coverWidth|coverHeight|resolveCoverAspectRatio|resolveListingMediaDims|resolveListingMediaAspectRatio)\b/;
  const IMG_OPEN = /<(img|Image|AppImage)\b/g;
  // `sizes` alone is not a reservation — an AppImage with only `sizes`
  // renders fill inside a wrapper with no height and collapses; that's a
  // latent bug the detector should see, not exempt.
  const RESERVES =
    /\b(?:aspectRatio|naturalWidth|naturalHeight|width|height|fill)\s*=|aspect-[a-z\[]/;
  for (const f of files) {
    if (!f.endsWith('.tsx')) continue;
    const s = stripComments(readFileSync(f, 'utf8'));
    if (!DIMS_SCOPE.test(s)) continue;
    for (const m of s.matchAll(IMG_OPEN)) {
      // Tag end with brace tracking (same as detectors 13/14): a `>` inside
      // {cond > x} must not end the tag early and hide a width= prop.
      let depth = 0;
      let end = -1;
      for (let j = m.index + m[0].length; j < s.length; j += 1) {
        const c = s[j];
        if (c === '{' || c === '(' || c === '[') depth += 1;
        else if (c === '}' || c === ')' || c === ']') depth -= 1;
        else if (c === '>' && depth === 0) { end = j; break; }
        if (depth < 0) break;
      }
      const attrs = s.slice(m.index, end < 0 ? m.index + 400 : end);
      if (!RESERVES.test(attrs))
        hit('media-intrinsic-dims-ignored', f, s, m.index, `<${m[1]} …>`,
          'natural dims are in scope — pass naturalWidth/naturalHeight or reserve an aspect box so the frame cannot shift');
    }
  }
}

// ── 17 · entrance-animation-gates-content (report-only) ──────────────────
// F17 measured-slop canon: an element born invisible and animated in on
// mount gates content behind motion — the "invisible-content trap".
// Entrance utilities in this codebase (globals.css) are the opacity/rise
// set — fade-in, sheet-enter, toast-enter, hint-in — plus the
// tailwindcss-animate vocabulary (animate-in, fade-in-N, slide-in-*,
// zoom-in-*) if it ever lands. Loopers (animate-spin/pulse/ping/bounce)
// and media-load fades (img-fade, media-zoom) are a different job and
// stay out. Allowed targets are chrome/overlay: the heuristic treats a
// class segment carrying a position or overlay marker (fixed, absolute,
// inset, z-*, overlay, scrim, pointer-events) as chrome. Reduced-motion
// isn't a per-site question — the global squash + AccessibilityPrefs
// overrides guard every one of these utilities; what this detector hunts
// is the pattern itself on content nodes. Report-only: sanctioned
// entrances (scrim fades, sheet/toast entrances, the search hint) carry
// the markers, so a hit means "verify this animated node is chrome, not
// gated content".
check('entrance-animation-gates-content', 'entrance-animation utility on a node without overlay/chrome markers — content must be born visible', true);
{
  const ENTRANCE =
    /(?<![\w-])(?:animate-in|(?:fade|slide|zoom|spin)-in(?:-[\w[\]./%]+)?|sheet-enter|toast-enter|hint-in)\b/g;
  const CHROME = /\b(?:fixed|absolute|inset(?:-[a-z0-9.\[\]-]+)?|z-[a-z]+|scrim|overlay|pointer-events|sr-only)\b/;
  // Template literals too — class strings like `${x ? 'a' : 'b'} pointer-events-auto`
  // put the marker outside the quoted sub-segments.
  const SEGMENT = /'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`/g;
  for (const f of files) {
    const s = stripComments(readFileSync(f, 'utf8'));
    for (const m of s.matchAll(SEGMENT)) {
      const seg = m[1] ?? m[2] ?? m[3] ?? '';
      if (!ENTRANCE.test(seg)) continue;
      ENTRANCE.lastIndex = 0;
      if (CHROME.test(seg)) continue;
      hit('entrance-animation-gates-content', f, s, m.index, seg.replace(/\s+/g, ' ').trim().slice(0, 80),
        'born-invisible entrance on a non-overlay node — gate motion on state changes, not on content existing');
    }
  }
}

// ── 18 · underline-fill-hover ─────────────────────────────────────────────
// F17 measured-slop canon: the growing/filling underline — a pseudo bar
// seeded at width/scale 0 and stretched to full on hover — is a hover-boop
// tell. Plain text `hover:underline` is a different, allowed grammar (the
// glyph itself gains decoration; nothing slides). Flagged forms:
//   · hover/focus variants gating a pseudo-element (after:/before: is the
//     fill layer — `hover:after:w-full`, `group-hover:after:scale-x-100`)
//   · a zero-size pseudo seed (after:w-0, after:scale-x-0, after:h-0)
//   · a child-element variant: `w-0` → `group-hover:w-full` on one node
// Hit-area pseudos (after:-inset-*, the codebase's legal ::after use)
// match none of these — no grow mechanics, no hover gate.
check('underline-fill-hover', 'pseudo-element underline fill that grows on hover — a text underline is the honest affordance', true);
{
  const PSEUDO_GATE = /(?:group-hover|group-focus(?:-within)?|hover|focus-visible|focus):(after|before):/;
  const PSEUDO_SEED = /(?<![\w-])(?:after|before):(?:scale-x-0|w-0|h-0|w-\[0|scale-x-\[0)/;
  const CHILD_FILL = /\bw-0\b[\s\S]*?\b(?:group-hover|hover|group-focus(?:-within)?|focus-visible):w-(?:full|\[)/;
  const SEGMENT = /'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`/g;
  for (const f of files) {
    const s = stripComments(readFileSync(f, 'utf8'));
    for (const m of s.matchAll(SEGMENT)) {
      const seg = m[1] ?? m[2] ?? m[3] ?? '';
      if (PSEUDO_GATE.test(seg) || PSEUDO_SEED.test(seg) || CHILD_FILL.test(seg))
        hit('underline-fill-hover', f, s, m.index, seg.replace(/\s+/g, ' ').trim().slice(0, 80),
          'growing-underline hover is the assembled tell — use text underline/colour or the pressed grammar');
    }
  }
}

// ── 19 · gradient-on-chrome ───────────────────────────────────────────────
// F17 measured-slop canon (the bg-indigo-500 emblem): a decorative gradient
// wash on chrome — headers, cards, buttons, panels — is the loudest
// generated-not-authored tell. The legal gradients in this codebase are
// media scrims: every one carries a scrim/overlay marker class
// (from-scrim-ink, media-overlay-scrim) on the same segment, so the
// detector keys on gradient classes *without* that marker. Leg 2 flags a
// literal linear-gradient() assigned to background/backgroundImage in an
// inline style — mask-image fades (Rail, LiveChatRail) are excluded by the
// property name, and skeleton shimmer files are exempt (the shimmer *is* a
// sheen gradient, its own grammar).
check('gradient-on-chrome', 'gradient on a non-media container — scrims are the only gradients, and they carry scrim/overlay tokens');
{
  const GRADIENT_CLASS = /(?<![\w-])(?:bg-gradient-(?:to|conic|radial)|bg-linear-(?:to|\[)|bg-radial(?:-|\b)|bg-conic(?:-|\b))/;
  const SCRIM_MARKER = /scrim|overlay/;
  const STYLE_GRADIENT = /\bbackground(?:Image)?\s*:\s*['"`][^'"`]*linear-gradient/g;
  const SEGMENT = /'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`/g;
  for (const f of files) {
    if (/skeleton/i.test(rel(f))) continue; // shimmer sheens are their own grammar
    // The composition canvas renders document-authored gradient backgrounds —
    // user content (bg.type === 'gradient'), not chrome decoration.
    if (rel(f) === 'components/poster/composition/PosterCompositionCanvas.tsx') continue;
    const s = stripComments(readFileSync(f, 'utf8'));
    for (const m of s.matchAll(SEGMENT)) {
      const seg = m[1] ?? m[2] ?? m[3] ?? '';
      if (GRADIENT_CLASS.test(seg) && !SCRIM_MARKER.test(seg))
        hit('gradient-on-chrome', f, s, m.index, seg.replace(/\s+/g, ' ').trim().slice(0, 80),
          'gradient without a scrim/overlay marker reads as chrome decoration — flat canvas + hairlines carry hierarchy');
    }
    for (const m of s.matchAll(STYLE_GRADIENT))
      hit('gradient-on-chrome', f, s, m.index, m[0].slice(0, 80),
        'inline background gradient — media scrims use the bg-gradient-to-* + scrim-ink token grammar, not a bespoke linear-gradient()');
  }
}

// ── 20 · price-without-tnum (report-only, heuristic) ──────────────────────
// F8 figure grammar: tabular lining numerals stop changing values from
// twitching layout — every formatPrice()/formatCount() render needs `tnum`
// (or a numeric role class) in its element's class scope. The tag-stack
// scan (same forward parse as detectors 13/14) checks the enclosing
// element and its ancestors for a tnum marker: the `.tnum` utility,
// `tabular-nums`, the numeric text roles (text-price-*, text-numeric-meta,
// text-display-small), a `tnum` boolean prop, or font-variant-numeric.
// Calls inside attribute expressions (aria-label={formatPrice(…)},
// title=…) are inside the tag's attr span and never scanned — labels need
// no figure set. Calls outside any JSX element (CSV builders, string
// assembly) leave the stack empty and are skipped by construction, so the
// count under-reports rather than guesses.
check('price-without-tnum', 'formatPrice()/formatCount() rendered without a tnum/tabular figure scope', true);
{
  const PRICE_CALL = /\bformat(?:Price|Count)\s*\(/g;
  const TNUM = /\btnum\b|tabular-nums|text-price-|text-numeric-meta|text-display-small|fontVariantNumeric|font-variant-numeric/;
  for (const f of files) {
    if (!f.endsWith('.tsx')) continue;
    const s = stripComments(readFileSync(f, 'utf8'));
    const stack = []; // open elements -> { tag, attrs }
    const gapScan = (gap, gapStart) => {
      if (!stack.length) return; // statement context — not a render
      if (!stack.some((e) => TNUM.test(e.attrs))) {
        for (const m of gap.matchAll(PRICE_CALL))
          hit('price-without-tnum', f, s, gapStart + m.index, m[0],
            'no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures');
      }
    };
    let i = 0;
    while (i < s.length) {
      const lt = s.indexOf('<', i);
      if (lt < 0) break;
      const head = /^<(\/?)([a-zA-Z][\w.]*)/.exec(s.slice(lt, lt + 64));
      if (!head) { i = lt + 1; continue; } // `<` in an expression
      const tag = head[2];
      let depth = 0;
      let end = -1;
      for (let j = lt + head[0].length; j < s.length; j += 1) {
        const c = s[j];
        if (c === '{' || c === '(' || c === '[') depth += 1;
        else if (c === '}' || c === ')' || c === ']') depth -= 1;
        else if (c === '>' && depth === 0) { end = j; break; }
        if (depth < 0) break;
      }
      if (end < 0) { i = lt + 1; continue; }
      gapScan(s.slice(i, lt), i);
      if (head[1] === '/') {
        let at = -1;
        for (let k = stack.length - 1; k >= 0; k -= 1)
          if (stack[k].tag === tag) { at = k; break; }
        if (at >= 0) stack.length = at;
        i = end + 1;
        continue;
      }
      const attrs = s.slice(lt + tag.length + 1, end);
      if (s[end - 1] !== '/') stack.push({ tag, attrs });
      i = end + 1;
    }
  }
}

// ── 21 · motion-over-budget (report-only) ─────────────────────────────────
// F5/T15: the duration bands cap at 400ms for consumer surfaces — 600ms+
// is whitelisted to hero/onboarding motion (and the crawl token itself).
// Detector legs: Tailwind duration classes (`duration-600`,
// `duration-[750ms]`), style props (`transitionDuration: '700ms'` /
// `animationDuration`), style-object literals (`duration: 700` inside
// style={{…}}), and the MOTION.duration.crawl token consumed off-whitelist.
// Whitelist is path-scoped: files under a hero/onboarding path segment.
// Loopers (animate-spin, shimmer) carry no duration class and stay out;
// JS timers (setTimeout, HOLD_MS) are not motion declarations.
check('motion-over-budget', 'transition/animation duration ≥600ms outside the hero/onboarding whitelist', true);
{
  const WHITELIST = /hero|onboarding|tokens\.ts/i;
  const CLASS_MS = /(?<![\w-])duration-\[?(\d{3,4})(?:ms)?\]?/g;
  // Style props — longhand (`transitionDuration: '700ms'`) and shorthand
  // (`transition: 'opacity 700ms'` / `animation: 'x 800ms …'`).
  const STYLE_MS = /\b(?:transition|animation)(?:Duration)?\s*[:=]\s*['"][^'"`]*?(\d{3,4})ms/g;
  const CRAWL = /\bMOTION\.duration\.crawl\b/g;
  for (const f of files) {
    if (WHITELIST.test(rel(f))) continue;
    const s = stripComments(readFileSync(f, 'utf8'));
    for (const m of s.matchAll(CLASS_MS))
      if (Number(m[1]) >= 600)
        hit('motion-over-budget', f, s, m.index, m[0],
          '≥600ms is hero/onboarding territory — consumer surfaces cap at the 400ms slower rung');
    for (const m of s.matchAll(STYLE_MS))
      if (Number(m[1]) >= 600)
        hit('motion-over-budget', f, s, m.index, m[0].trim(),
          '≥600ms is hero/onboarding territory — consumer surfaces cap at the 400ms slower rung');
    for (const m of s.matchAll(CRAWL))
      hit('motion-over-budget', f, s, m.index, m[0],
        'duration.crawl is the 600ms rung — whitelisted to hero/onboarding surfaces only');
  }
}

// ── wave-40 type-scale tables (detectors 22–24) ───────────────────────────
// The collapsed scale lives in globals.css @theme: `--text-<role>: <size>`
// plus the `--line-height`/`--letter-spacing`/`--font-weight` sub-keys.
// Role set, signatures, case/register, and the colour namespace that shares
// the text-* utility prefix all parse from the one file — the stylesheet is
// the contract, this table is its reflection.
const GLOBALS = join(SRC, 'app', 'globals.css');
const globalsCss = readFileSync(GLOBALS, 'utf8');
const typeRoles = new Map(); // role -> { size, lineHeight, letterSpacing, fontWeight }
for (const block of globalsCss.matchAll(/@theme\b[^{]*\{([\s\S]*?)^\}/gm)) {
  for (const m of block[1].matchAll(/--text-([a-z0-9*-]+)\s*:\s*([^;\n]+);/g)) {
    if (m[1].includes('*')) continue; // `--text-*: initial` — the namespace wipe
    const [role, sub] = m[1].split('--'); // `--` separates the sub-key, never the role
    if (!typeRoles.has(role)) typeRoles.set(role, {});
    const r = typeRoles.get(role);
    const v = m[2].trim();
    if (!sub) r.size = parseFloat(v);
    else if (sub === 'line-height') r.lineHeight = parseFloat(v);
    else if (sub === 'letter-spacing') r.letterSpacing = parseFloat(v);
    else if (sub === 'font-weight') r.fontWeight = Number(v);
  }
}
// A `.text-*` rule assigning font-family declares a separate register (the
// Playfair editorial set — exempt from the sans signature/cluster rules);
// one assigning text-transform declares the role's case.
const SERIF_REGISTER = new Set();
const UPPER_ROLES = new Set();
for (const m of globalsCss.matchAll(/((?:\.text-[a-z0-9-]+\s*,?\s*)+)\{([^}]*)\}/g)) {
  const sels = [...m[1].matchAll(/\.text-([a-z0-9-]+)/g)].map((x) => x[1]);
  if (/\bfont-family\s*:/.test(m[2])) for (const r of sels) SERIF_REGISTER.add(r);
  if (/text-transform\s*:\s*uppercase/.test(m[2])) for (const r of sels) UPPER_ROLES.add(r);
}
// text-<name> is a COLOUR utility when --color-<name> exists — the colour
// token names come from globals.css, never a hand-maintained list.
const COLOR_TOKENS = new Set(
  [...globalsCss.matchAll(/--color-([a-z0-9-]+)\s*:/g)].map((m) => m[1]),
);
// Non-size, non-colour text-* vocabulary: alignment (incl. v4 logical
// start/end), colour keywords needing no token, text-wrap and overflow
// utilities, and the SVG text-anchor attribute spelling.
const TEXT_NONSIZE = new Set([
  'left', 'right', 'center', 'justify', 'start', 'end',
  'inherit', 'current', 'transparent',
  'wrap', 'nowrap', 'balance', 'pretty',
  'ellipsis', 'clip', 'anchor',
]);
const TEXT_TOKEN = /(?<![\w-])text-([a-z0-9][a-z0-9-]*|\[[^\]]+\])/g;
// Size-shaped arbitrary values — `text-[#hex]`/`text-[var(--color-*)]` are a
// colour bypass, the raw-hex/colour detectors' job, not this one.
const ARB_SIZE = /^-?[\d.]+(?:px|rem|em|%)$|^(?:length|size)\s*:|^var\(--text-|^(?:calc|clamp|min|max)\(/;

// ── 22 · type-role-orphan ─────────────────────────────────────────────────
// The `--text-*: initial` wipe killed the default size scale (text-xs…9xl
// now emit nothing); the only size utilities that exist are the declared
// roles. Any other text-* token is either a colour (allowed via the
// --color-* namespace), a non-size keyword (allowlisted above), or an
// orphan: a class that renders no size at all, or an arbitrary value that
// bypasses the scale outright. Arbitrary sizes are permitted only where the
// file carries a `wave40-arb` comment justifying the exception.
check('type-role-orphan', 'text-* size token outside the declared scale (role, arbitrary, or wiped default)');
for (const f of files) {
  const raw = readFileSync(f, 'utf8');
  const s = stripComments(raw);
  const arbOk = /wave40-arb/.test(raw); // the marker is a comment — check the unstripped source
  for (const m of s.matchAll(TEXT_TOKEN)) {
    const tok = m[1];
    if (tok.startsWith('[')) {
      const inner = tok.slice(1, -1).trim();
      if (ARB_SIZE.test(inner) && !arbOk)
        hit('type-role-orphan', f, s, m.index, m[0],
          'arbitrary size bypasses the 7-rung scale — use a --text-* role, or justify the exception with a `wave40-arb` comment');
      continue;
    }
    if (typeRoles.has(tok) || COLOR_TOKENS.has(tok) || TEXT_NONSIZE.has(tok)) continue;
    hit('type-role-orphan', f, s, m.index, m[0],
      'not a declared --text-* role and not a colour/alignment utility — the wiped default scale (text-xs…9xl) emits no CSS here');
  }
}

// ── 23 · type-role-signature ──────────────────────────────────────────────
// Wave-40 rule 1: no two SANS roles may share a signature (size + weight +
// letter-spacing + case) — identical signatures are a duplicate rung, the
// staircase tell the collapse removed. The serif register is exempt: it is
// a second voice with its own rules, not a rung of the sans scale.
check('type-role-signature', 'two sans roles sharing an identical signature (size + weight + tracking + case)');
{
  const sigs = new Map(); // signature -> roles
  for (const [role, r] of typeRoles) {
    if (SERIF_REGISTER.has(role) || r.size == null) continue;
    const sig = `${r.size}px w${r.fontWeight ?? '?'} ls${r.letterSpacing ?? '?'} ${UPPER_ROLES.has(role) ? 'upper' : 'lower'}`;
    if (!sigs.has(sig)) sigs.set(sig, []);
    sigs.get(sig).push(role);
  }
  for (const [sig, roles] of sigs) {
    for (const dup of roles.slice(1))
      hit('type-role-signature', GLOBALS, globalsCss, globalsCss.indexOf(`--text-${dup}:`), `--text-${dup}`,
        `identical signature (${sig}) as \`${roles[0]}\` — differentiate on weight, tracking or case, never a duplicate rung`);
  }
}

// ── 24 · type-role-cluster ────────────────────────────────────────────────
// Wave-40 rule 2: within any 4px window over the sans roles, >3 roles must
// not coexist unless they span ≥2 distinct font-weights or a case change —
// a flat middle (4+ roles at one weight/case stepping 1–2px apart) is the
// AI-staircase tell. Windows anchor at each declared size; the densest
// cluster always has a role on its left edge, so anchored windows suffice.
check('type-role-cluster', '>3 sans roles in one 4px size window without a weight/case spread — the flat middle');
{
  const sans = [...typeRoles.entries()]
    .filter(([role, r]) => !SERIF_REGISTER.has(role) && r.size != null)
    .map(([role, r]) => ({ role, size: r.size, w: r.fontWeight, upper: UPPER_ROLES.has(role) }))
    .sort((a, b) => a.size - b.size);
  for (const a of sans) {
    const cluster = sans.filter((b) => b.size - a.size >= 0 && b.size - a.size <= 4);
    if (cluster.length <= 3) continue;
    if (new Set(cluster.map((c) => c.w)).size >= 2 || new Set(cluster.map((c) => c.upper)).size >= 2) continue;
    hit('type-role-cluster', GLOBALS, globalsCss, globalsCss.indexOf(`--text-${a.role}:`), `--text-${a.role}`,
      `${cluster.length} roles in the ${a.size}–${a.size + 4}px window at one weight/case (${cluster.map((c) => c.role).join(', ')}) — spread the cluster on weight or case, or cut a rung`);
  }
}

// ── report ────────────────────────────────────────────────────────────────
const stamp = new Date().toISOString().slice(0, 10);
let failed = 0;
let total = 0;
const md = [`# UPX-2 — Anti-pattern register run (${stamp})`, '',
  `Scope: \`web/src/**/*.{ts,tsx}\` (${files.length} files) · detector: \`web/scripts/anti-patterns.mjs\` · run: \`npm run anti-patterns\` in \`web/\``,
  'Register authority: DESIGN-SYSTEM.md §"Anti-pattern register". Violations are reported here; fixing them belongs to the owning agents of `web/src/**`.', ''];
for (const [id, v] of checks) {
  const status = v.reportOnly ? 'WARN (report-only)' : v.hits.length ? 'FAIL' : 'PASS';
  total += v.reportOnly ? 0 : v.hits.length;
  if (!v.reportOnly && v.hits.length) failed += 1;
  md.push(`## ${id} — ${v.hits.length} violation${v.hits.length === 1 ? '' : 's'} · ${status}`, '',
    `_${v.title}_`, '');
  if (v.hits.length) {
    md.push('| # | Location | Match |', '|---|---|---|');
    v.hits.slice(0, 20).forEach((h, i) =>
      md.push(`| ${i + 1} | \`web/src/${h.file}:${h.line}\` | \`${h.snippet.replace(/\|/g, '\\|')}\`${h.note ? ` — ${h.note}` : ''} |`));
    if (v.hits.length > 20) md.push('', `_…${v.hits.length - 20} further hits omitted — the count in the heading is the complete total._`);
    md.push('');
  }
}
md.push('## Refinement notes', '',
  '- `font-below-11px` is tile-scoped (UPX-7): the 11px floor is enforced only inside the tile family (`components/cards/**`) — the benchmark reads "nothing on a tile below 11px", while eBay itself ships 10px signal type outside tiles. `text-micro` (token resolves 10px, globals.css) is exempt outside tiles as the canonical microtype; on a tile it still flags.',
  '- `duplicate-h1-tile-title` is best-effort by design: tile titles are runtime data, so equality is checked against the fixture-title corpus on ProductTile/MasonryGrid surfaces only. Dynamic h1 expressions are unverifiable statically and skipped.',
  '- `radius-off-vocabulary` allow-list is derived from globals.css @theme tokens (adds `rail` 18px to the directive set); arbitrary `rounded-[var(--radius*)]` passes as token-mediated. UPX-7 adds `none` (radius 0 — eBay ships `none 0`) to the vocabulary; `none` is the canonical radius-0 spelling, so off-list spellings (`rounded-0`, `rounded-0.5`) stay flagged.',
  '- No false positives observed for `title-tooltip` (component `title` props such as Sheet/EmptyState are out of scope by construction).',
  '- `aria-label-text-mismatch` is a heuristic advisory (wave29 Track-I residual): it compares static string-literal `aria-label`s against rendered inner text (raw JSX text + `{\'literal\'}` containers, accumulated through nested elements) on interactive elements only — `aria-label` on a landmark/structure region is the region\'s name, which correctly differs from its content. Dynamic labels, icon-only controls (no visible inner text), `aria-hidden` subtrees, and long inner text (>8 significant tokens / >100 chars — region content, not a label) are skipped; the row count under-reports by design rather than guessing.',
  '- `media-intrinsic-dims-ignored` is a burn-in heuristic (wave32 O4): it gates on natural-dims fields being in scope (`naturalWidth`/`naturalHeight`/`mediaWidth`/`mediaHeight`/`coverWidth`/`coverHeight`/the `resolve*` helpers) then flags `<img>`/`<Image>`/`<AppImage>` elements with zero geometry mechanism (`aspectRatio`, `aspect-*`, `width`/`height`, `naturalWidth`/`naturalHeight`, `fill`). `sizes` is deliberately not a reservation — an AppImage with only `sizes` renders fill inside a height-less wrapper and collapses. The file-level gate can over-flag when dims exist for a sibling element, so it stays report-only until the hit pattern proves out.',
  '- `type-role-orphan`/-`signature`/-`cluster` (wave-40) enforce the collapsed 7-rung scale: the role set, signatures, case and the serif-register exemption all parse from globals.css — `--text-<role>` declarations inside `@theme`, `.text-*` rules for `font-family` (register) and `text-transform` (case). Colour utilities are not hand-listed: `text-<name>` is a colour when `--color-<name>` exists. Arbitrary `text-[…]` size values fail unless the file carries a `wave40-arb` justification comment; `web/scripts/typography-census.mjs` is the measured sibling (usage census, per-component size spread).', '');

mkdirSync(dirname(REPORT), { recursive: true });
writeFileSync(REPORT, md.join('\n'));

for (const [id, v] of checks) {
  const tag = v.reportOnly ? 'WARN' : v.hits.length ? 'FAIL' : 'PASS';
  console.log(`${tag} ${id} ${v.hits.length}${v.reportOnly ? ' (report-only)' : ''}`);
}
const clean = [...checks.values()].filter((v) => !v.reportOnly && !v.hits.length).length;
const enforced = [...checks.values()].filter((v) => !v.reportOnly).length;
console.log(`\n${clean}/${enforced} enforced detectors clean — ${total} violations`);
console.log(`report: ${REPORT}`);
process.exit(failed ? 1 : 0);
