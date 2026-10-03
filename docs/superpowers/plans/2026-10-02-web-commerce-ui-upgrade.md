# Web Commerce UI Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the shared commerce primitives (product tile, grid, rail, section header, media badge, header, filter rail, theme control) and apply them to Home, Browse/Search/Category, PDP, Profile and Explore so the web app matches or exceeds Depop / Vestiaire / eBay quality.

**Architecture:** Upgrade existing components in place (`ProductTile`, `TileMetadata`, `TileQuickActions`, `MasonryGrid`, `Rail`, `RefinementRail`, header, settings). Two small new primitives (`MediaBadge`, `SectionHeader`) replace hand-rolled duplicates. A Playwright DOM contract script (`web/scripts/ui-contract.mjs`) is the failing test that each task turns green.

**Tech Stack:** Next.js 15.5 (App Router), React 19, TypeScript 5.9, Tailwind CSS v4 (tokens in `web/src/app/globals.css`), Playwright 1.63 for scripts. No unit-test runner exists; verification = typecheck + lint + contract script + route smoke + journeys + screenshots.

**Spec:** `docs/superpowers/specs/2026-10-02-web-commerce-ui-upgrade-design.md` (binding authority).

## Global Constraints

- Work inside `C:\Users\User\Desktop\thryftverse-upgrade\web`. Do NOT commit, push, reset, stash or clean — the tree carries ~430 pre-existing uncommitted changes that must survive.
- Upgrade in place; do not fork tile rendering; do not add dependencies.
- `Button` keeps `rounded-md`. Chips/search/filters stay pills.
- Product media radius stays `rounded-lg` (12px).
- Money uses `tnum`. No text glyph icons (→ ▲ ★ etc.) — use `Icon`.
- 44px hit areas; visible glyph may be smaller. No grey icon wells.
- Sentence case for section titles; no uppercase `text-label` eyebrows above headings on touched surfaces (on-media labels inside cards may stay).
- Respect `prefers-reduced-motion` for every new transition.
- Both themes (`[data-theme="dark"]`, `[data-theme="light"]`) must render correctly.
- Iterate against a dev server: `cd web && npx next dev -p 3011` (BASE=http://localhost:3011). Port 3010 is reserved for the lead's production verify server — do not kill it.
- Git Bash: prefix node script runs with `MSYS_NO_PATHCONV=1`.
- Per-task verification: `npx tsc --noEmit` and `npx eslint <touched files> --quiet` must pass, plus the contract checks named in the task.

## File Map

- Create `web/scripts/ui-contract.mjs` — DOM contract (test).
- Create `web/src/components/ui/MediaBadge.tsx` — on-media status pill.
- Create `web/src/components/ui/SectionHeader.tsx` — section title + "See all".
- Modify `web/src/components/cards/{ProductTile,TileMetadata,TileQuickActions}.tsx`, `web/src/app/globals.css` (tile hover swap).
- Modify `web/src/components/feed/MasonryGrid.tsx`, `web/src/components/feed/masonry/MasonryTypes.ts`, `web/src/components/search/RefinedResults.tsx`.
- Modify `web/src/components/home/modules/Rail.tsx` and every `snap-mandatory` rail.
- Modify header files under `web/src/components/layout/header/`.
- Modify `web/src/components/search/RefinementRail.tsx` + search heading owner.
- Modify `web/src/components/pdp/PdpPriceBlock.tsx`, `PdpSellerCard.tsx`.
- Modify `web/src/components/closet/ClosetListingsSection.tsx`, profile hero badges.
- Modify `web/src/components/settings/{SettingsView,SettingsExperienceSection}.tsx`, `web/src/app/layout.tsx`, theme resolver in `web/src/app/providers.tsx` (or wherever `thryftverse.theme` is resolved client-side).
- Sweep files listed in Task 5.

---

### Task 1: DOM contract script (failing test)

**Files:**
- Create: `web/scripts/ui-contract.mjs`

**Interfaces:**
- Produces: `node scripts/ui-contract.mjs` → prints one line per check `PASS|FAIL <name> <detail>` and exits 1 if any FAIL. Env `BASE` (default `http://localhost:3011`), optional `ONLY=<comma-separated check names>`.

- [ ] **Step 1: Write the script**

```js
// ui-contract.mjs — DOM contract for the commerce UI upgrade spec
// (docs/superpowers/specs/2026-10-02-web-commerce-ui-upgrade-design.md).
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:3011';
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
const results = [];
const record = (name, ok, detail = '') => results.push({ name, ok, detail });

const seed = () => {
  try {
    const key = 'thryftverse.web.store';
    const s = JSON.parse(localStorage.getItem(key) || '{"version":0,"state":{}}');
    s.state = { ...(s.state ?? {}), hasSeenOnboarding: true };
    localStorage.setItem(key, JSON.stringify(s));
    const pk = 'thryftverse.web.settings-prefs';
    const ps = JSON.parse(localStorage.getItem(pk) || '{"version":0,"state":{}}');
    ps.state = { ...(ps.state ?? {}), ageConfirmedAt: new Date().toISOString() };
    localStorage.setItem(pk, JSON.stringify(ps));
    localStorage.setItem('thryftverse:coown-hub-tour', '1');
  } catch {}
};

const browser = await chromium.launch();
async function open(path, w, h) {
  const mobile = w < 600;
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    colorScheme: 'dark',
    hasTouch: mobile,
    isMobile: mobile,
  });
  await ctx.addInitScript(seed);
  const page = await ctx.newPage();
  await page.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);
  return { ctx, page };
}
const want = (name) => !ONLY || ONLY.has(name);

// Effective opacity of an element (product of ancestor opacities).
const effectiveOpacity = (el) => {
  let o = 1;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    o *= Number.parseFloat(getComputedStyle(n).opacity || '1');
  }
  return o;
};

// ── Browse 1440 ──
{
  const { ctx, page } = await open('/browse', 1440, 900);
  if (want('tile-no-percent-badge')) {
    const n = await page.$$eval('article', (arts) =>
      arts.filter((a) =>
        [...a.querySelectorAll('span')].some((s) => /^-\d+%$/.test(s.textContent.trim())),
      ).length,
    );
    record('tile-no-percent-badge', n === 0, `${n} tiles carry a -NN% badge`);
  }
  if (want('grid-uniform-3x4')) {
    const ratios = await page.$$eval('article', (arts) =>
      arts.slice(0, 10).map((a) => {
        const m = a.firstElementChild.getBoundingClientRect();
        return +(m.width / m.height).toFixed(3);
      }),
    );
    const ok = ratios.length >= 6 && ratios.every((r) => Math.abs(r - 0.75) <= 0.02);
    record('grid-uniform-3x4', ok, JSON.stringify(ratios));
  }
  if (want('tile-heart-visible-desktop')) {
    const op = await page
      .locator('article button[aria-label="Add to wishlist"], article button[aria-label="Remove from wishlist"]')
      .first()
      .evaluate(effectiveOpacity)
      .catch(() => 0);
    record('tile-heart-visible-desktop', op > 0.9, `opacity ${op}`);
  }
  if (want('tile-no-seller-row')) {
    const n = await page.$$eval('article a[href^="/u/"]', (els) => els.length);
    record('tile-no-seller-row', n === 0, `${n} seller links inside tiles`);
  }
  if (want('rail-no-refine-heading')) {
    const n = await page.getByRole('heading', { name: 'Refine', exact: true }).count();
    record('rail-no-refine-heading', n === 0, `${n} "Refine" headings`);
  }
  if (want('header-search-placeholder')) {
    const ph = await page.locator('form[role="search"] input').first().getAttribute('placeholder');
    record('header-search-placeholder', ph === 'Search for anything', `placeholder=${ph}`);
  }
  if (want('header-no-create-desktop')) {
    const n = await page.$$eval('header button[aria-label]', (els) =>
      els.filter((b) => /create/i.test(b.getAttribute('aria-label')) && getComputedStyle(b).display !== 'none').length,
    );
    record('header-no-create-desktop', n === 0, `${n} visible create buttons`);
  }
  await ctx.close();
}

// ── Browse 390 (touch) ──
if (want('tile-heart-visible-mobile')) {
  const { ctx, page } = await open('/browse', 390, 844);
  const op = await page
    .locator('article button[aria-label="Add to wishlist"], article button[aria-label="Remove from wishlist"]')
    .first()
    .evaluate(effectiveOpacity)
    .catch(() => 0);
  record('tile-heart-visible-mobile', op > 0.9, `opacity ${op}`);
  await ctx.close();
}

// ── Home 1440: rails start at the gutter, no fade mask ──
if (want('rail-first-card-at-gutter')) {
  const { ctx, page } = await open('/', 1440, 900);
  const rails = await page.$$eval('[role="list"]', (lists) =>
    lists
      .filter((l) => getComputedStyle(l).overflowX === 'auto' && l.scrollWidth > l.clientWidth)
      .map((l) => {
        const first = l.firstElementChild?.getBoundingClientRect();
        return {
          label: l.getAttribute('aria-label'),
          scrollLeft: l.scrollLeft,
          firstLeft: first ? Math.round(first.left - l.getBoundingClientRect().left) : -1,
          mask: getComputedStyle(l).maskImage || getComputedStyle(l).webkitMaskImage || 'none',
        };
      }),
  );
  const bad = rails.filter((r) => r.scrollLeft !== 0 || r.firstLeft < 15 || (r.mask && r.mask !== 'none'));
  record('rail-first-card-at-gutter', rails.length > 0 && bad.length === 0, JSON.stringify(bad.length ? bad : rails.length));
  await ctx.close();
}

// ── PDP: discount as text, no filled -NN% chip ──
if (want('pdp-discount-text')) {
  const { ctx, page } = await open('/item/l3', 1440, 900);
  const chip = await page.getByText(/^-\d+%$/).count();
  const text = await page.getByText(/^\d+% off$/).count();
  record('pdp-discount-text', chip === 0 && text >= 1, `chip=${chip} text=${text}`);
  await ctx.close();
}

// ── Search heading: “query” (N results) ──
if (want('search-heading')) {
  const { ctx, page } = await open('/search?q=jacket', 1440, 900);
  const h = (await page.locator('h1').first().textContent())?.replace(/\s+/g, ' ').trim() ?? '';
  record('search-heading', /“jacket”/.test(h) && /\(\d+ results?\)/.test(h), `h1=${h}`);
  await ctx.close();
}

// ── Settings: System / Light / Dark ──
if (want('settings-theme-three-way')) {
  const { ctx, page } = await open('/settings', 1440, 900);
  const names = ['System', 'Light', 'Dark'];
  const counts = await Promise.all(
    names.map((n) => page.getByRole('button', { name: n, exact: true }).count()),
  );
  record('settings-theme-three-way', counts.every((c) => c >= 1), JSON.stringify(counts));
  await ctx.close();
}

await browser.close();
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} ${r.detail}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} contract checks pass`);
process.exit(failed ? 1 : 0);
```

- [ ] **Step 2: Start the dev server and run the script**

Run: `cd web && npx next dev -p 3011` (background), wait for ready, then `MSYS_NO_PATHCONV=1 node scripts/ui-contract.mjs`
Expected: exit 1; FAIL on `tile-no-percent-badge`, `grid-uniform-3x4`, `tile-heart-visible-desktop`, `tile-no-seller-row`, `rail-no-refine-heading`, `header-search-placeholder`, `header-no-create-desktop`, `rail-first-card-at-gutter`, `pdp-discount-text`, `search-heading`, `settings-theme-three-way`. `tile-heart-visible-mobile` may already PASS. Record the baseline output in the report.

---

### Task 2: MediaBadge primitive + product tile upgrade

**Files:**
- Create: `web/src/components/ui/MediaBadge.tsx`
- Modify: `web/src/components/cards/ProductTile.tsx`, `TileMetadata.tsx`, `TileQuickActions.tsx`, `web/src/components/cards/TileVideo.tsx` (its play badge only), `web/src/app/globals.css`

**Interfaces:**
- Produces: `MediaBadge({ children?, icon?: AppIconName, tone?: 'neutral' | 'live', className?, ...span attrs })` exported from `@/components/ui/MediaBadge`.

- [ ] **Step 1: Create MediaBadge**

```tsx
import type { HTMLAttributes, ReactNode } from 'react';
import { Icon, type AppIconName } from './Icon';

interface MediaBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  children?: ReactNode;
  icon?: AppIconName;
  tone?: 'neutral' | 'live';
}

/** On-media status pill — Sold/Paused/Video/Live and similar. One shape
 *  for every badge that sits on imagery; never used on canvas. */
export function MediaBadge({ children, icon, tone = 'neutral', className = '', ...rest }: MediaBadgeProps) {
  return (
    <span
      className={`inline-flex h-6 items-center gap-1 rounded-full px-2 text-meta font-semibold text-scrim-text-primary ${
        tone === 'live' ? 'bg-danger' : 'bg-overlay'
      } ${className}`}
      {...rest}
    >
      {icon ? <Icon name={icon} size={12} filled /> : null}
      {children}
    </span>
  );
}
```

- [ ] **Step 2: Rewrite TileMetadata**

Replace the component body (keep the file's imports minus `Link`/`Avatar` once unused):

```tsx
/**
 * TileMetadata — Vestiaire structure with eBay's "Was" price:
 * disclosure → brand → title → (authenticity) size · condition →
 * price + struck original + free delivery. Seller lives on PDP.
 */
export function TileMetadata({ item }: TileMetadataProps) {
  const isFreePostage =
    item.shippingPayer === 'seller' ||
    (typeof item.shippingPrice === 'number' && item.shippingPrice === 0);
  const isVerifiedAuthentic = item.authenticity?.status === 'verified';
  const hasPriceDrop =
    !item.isSold &&
    item.status !== 'sold' &&
    typeof item.originalPrice === 'number' &&
    item.price != null &&
    item.originalPrice > item.price;
  const facts = [item.size, item.condition].filter(Boolean).join(' · ');

  return (
    <div className="flex flex-col px-0.5 pt-2">
      {item.disclosure ? (
        <span className="text-meta font-medium text-text-muted">{item.disclosure}</span>
      ) : null}
      <h3 className="flex flex-col">
        <span className="clamp-1 text-body font-semibold text-text-primary">
          {item.brand ?? item.title}
        </span>
        {item.brand ? (
          <span className="clamp-1 text-body text-text-secondary">{item.title}</span>
        ) : null}
      </h3>
      {facts || isVerifiedAuthentic ? (
        <p className="mt-0.5 flex items-center gap-1 text-meta text-text-muted">
          {isVerifiedAuthentic ? (
            <>
              <Icon name="verified" size={12} className="shrink-0 text-commerce-trust" />
              <span className="sr-only">Authenticity verified</span>
            </>
          ) : null}
          <span className="clamp-1">{facts}</span>
        </p>
      ) : null}
      {item.price != null ? (
        <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
          <span className="tnum text-body-large font-bold text-text-primary">
            {formatPrice(item.price)}
          </span>
          {hasPriceDrop ? (
            <s className="tnum text-meta text-text-muted">
              <span className="sr-only">Was </span>
              {formatPrice(item.originalPrice!)}
            </s>
          ) : null}
          {isFreePostage ? (
            <span className="text-meta font-medium text-commerce-trust">Free delivery</span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 3: Upgrade ProductTile media**

In `ProductTile.tsx`:
1. Delete `hasPriceDrop`, `priceDropPercent`, `showSustainability`, the `SustainabilityChip` import, the price-drop/sustainability badge block, and the multi-image indicator branch.
2. Paused: replace the hand-rolled span with `<MediaBadge className="absolute left-2 top-2">Paused</MediaBadge>`.
3. Non-cover video: replace the hand-rolled span with `<MediaBadge icon="play" className="absolute left-2 top-2" aria-label="Has video" />` (left, so it never collides with the heart).
4. Hover swap — compute after `cover`:
   ```tsx
   const altImage = coverIsVideo
     ? undefined
     : usableImages.find((u) => u !== cover && !isVideoUri(u));
   ```
   Give the primary `AppImage` `className={altImage ? '' : 'media-zoom'}`. After it (still inside the media box, before badges) render:
   ```tsx
   {altImage ? (
     <div aria-hidden className="tile-alt pointer-events-none absolute inset-0">
       <AppImage
         src={altImage}
         alt=""
         fill
         focalPoint={primaryMedia?.focalPoint ?? getCategoryFocalPoint(item.category)}
         sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
       />
     </div>
   ) : null}
   ```
   Confirm `AppImage` supports `fill` (read `components/ui/AppImage.tsx`); if its prop is named differently, use that name.
5. Extend the stretched-link `aria-label` with `, was £X` when `originalPrice > price` (use `formatPrice`).
6. Update the header doc comment to the new metadata order.

- [ ] **Step 4: Hover-swap CSS** — append to `globals.css` next to the `.quick-actions` block:

```css
/* Tile hover swap — second photo crossfades in on hover-capable devices.
   Touch devices never load-show it (display none keeps it out of paint). */
@media (hover: hover) {
  .tile-alt {
    opacity: 0;
    transition: opacity 200ms var(--ease-standard);
  }
  .group:hover .tile-alt {
    opacity: 1;
  }
}
@media (hover: none) {
  .tile-alt {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .tile-alt {
    transition: none;
  }
}
```

- [ ] **Step 5: Heart always visible (TileQuickActions)**

Restructure the return: the heart leaves the `.quick-actions` cluster and sits top-right, always visible; share/save stay in the bottom cluster and are hidden on touch.

```tsx
return (
  <>
    {item.isSold ? null : (
      <button
        type="button"
        onClick={handleHeart}
        aria-label={isFav ? 'Remove from wishlist' : 'Add to wishlist'}
        aria-pressed={isFav}
        className="pressable absolute right-0 top-0 z-elevated flex h-11 w-11 items-center justify-center"
      >
        <Icon
          name="heart"
          filled={isFav}
          size={22}
          className={isFav ? 'text-danger-text drop-scrim' : 'text-scrim-text-primary drop-scrim'}
        />
      </button>
    )}
    <div className="quick-actions absolute bottom-0 right-0 z-elevated flex items-center transition-opacity">
      <FeedItemMenu item={item} />
      {item.isSold ? null : (
        <div className="flex items-center [@media(hover:none)]:hidden">
          {/* existing share button, unchanged */}
          {/* existing save button, unchanged */}
        </div>
      )}
    </div>
  </>
);
```
(Copy the existing share and save `<button>` elements verbatim into the inner div; delete the old heart button.) Update the doc comment.

- [ ] **Step 6: TileVideo play badge** — replace its hand-rolled `rounded-md bg-overlay` play pill with `<MediaBadge icon="play" ... />` keeping its existing position classes and its suppress-while-playing logic.

- [ ] **Step 7: Verify**

Run: `npx tsc --noEmit`, `npx eslint src/components/cards src/components/ui/MediaBadge.tsx --quiet`, then `MSYS_NO_PATHCONV=1 ONLY=tile-no-percent-badge,tile-heart-visible-desktop,tile-heart-visible-mobile,tile-no-seller-row node scripts/ui-contract.mjs`
Expected: all four PASS. Also screenshot `/browse` at 1440 and hover a multi-image tile (Playwright `hover()`), save PNGs to `C:/Users/User/AppData/Local/Temp/flagship-review/task2-*.png`, list paths in the report.

---

### Task 3: Uniform 3:4 results grid

**Files:**
- Modify: `web/src/components/feed/masonry/MasonryTypes.ts`, `web/src/components/feed/MasonryGrid.tsx`, `web/src/components/search/RefinedResults.tsx`

**Interfaces:**
- Produces: `MasonryGridProps.uniformRatio?: number` — when set, listings render in a CSS grid at that aspect ratio instead of masonry.

- [ ] **Step 1:** Add to `MasonryGridProps`:
  ```ts
  /** Commerce results: render a uniform grid at this media aspect ratio
   *  (browse/search/category) instead of masonry. */
  uniformRatio?: number;
  ```
- [ ] **Step 2:** In `MasonryGrid`, accept `uniformRatio`; after the loading/error/empty early returns and before the band render, add:
  ```tsx
  if (uniformRatio) {
    return (
      <ul
        className="grid gap-x-2 gap-y-5 sm:gap-x-4 sm:gap-y-6"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {units.map((unit, i) => (
          <li key={UNIT_KEY(unit)} className="min-w-0">
            {unit.type === 'listing' ? (
              <ProductTile
                item={unit.listing}
                aspectRatio={uniformRatio}
                priority={prioritizeFirst === true && i < columns}
              />
            ) : (
              <RenderUnit unit={unit} />
            )}
          </li>
        ))}
      </ul>
    );
  }
  ```
  Replace `UNIT_KEY(unit)` with the key expression `Band` in `masonry/MasonryBand.tsx` already uses for units (read it; do not invent a new key). Apply the same horizontal padding classes `Band` uses on its outer wrapper to the `<ul>` so the grid aligns with the toolbar. Import `ProductTile` from `@/components/cards/ProductTile`.
- [ ] **Step 3:** In `RefinedResults.tsx` pass `uniformRatio={0.75}` to `<MasonryGrid>`.
- [ ] **Step 3b (Amendment A1 — Depop density, user-approved):** In `components/filters/useResultColumns.ts` update `columnsForWidth`: `width < 768 → 2, < 1024 → 3, < 1280 → 4, < 1440 → 5, else 6`. In `RefinedResults.tsx` change the dense cap `Math.min(6, baseColumns + 1)` → `Math.min(7, baseColumns + 1)` and update the comment (cap now 6/7, not 5/6).
- [ ] **Step 4: Verify** — tsc, eslint on the three files, `ONLY=grid-uniform-3x4` → PASS. Screenshot `/browse`, `/search?q=jacket`, `/category/men` at 1440 and 390 to the temp folder; confirm Home `/` still renders masonry (screenshot).

---

### Task 4: SectionHeader + rail upgrade + cut-off root cause

**Files:**
- Create: `web/src/components/ui/SectionHeader.tsx`
- Modify: `web/src/components/home/modules/Rail.tsx`, `EntryBand.tsx`, every file with a `snap-mandatory` horizontal rail (find with grep for `snap-mandatory` in `web/src`), Home module headers in `web/src/components/home/modules/*`, Explore headers in `web/src/app/explore/page.tsx` and `web/src/components/explore/*`.

**Interfaces:**
- Produces: `SectionHeader({ title: string, href?: string, actionLabel?: string, id?: string, className?: string })`.
- `Rail` keeps its props `{ label, children, className }`.

- [ ] **Step 1: Reproduce first.** At 1440×900 on `/` and `/explore`, log for each `[role=list]` rail: `scrollLeft`, first child left offset, computed `scroll-padding-inline`, `scroll-snap-type`. Hypothesis to confirm or refute: `snap-mandatory` + `snap-start` with `px-4/sm:px-6` padding and no `scroll-padding` snaps the first card flush to the scrollport edge (`scrollLeft` = gutter), and the leading fade mask (which engages when `scrollLeft > 8`) then fades it. Write the measured values in the report before changing code.
- [ ] **Step 2: SectionHeader**
  ```tsx
  import Link from 'next/link';
  import { Icon } from './Icon';

  interface SectionHeaderProps {
    title: string;
    href?: string;
    actionLabel?: string;
    id?: string;
    className?: string;
  }

  /** One section header for discovery surfaces — sentence-case title,
   *  optional trailing "See all" link, aligned to the page gutter. */
  export function SectionHeader({ title, href, actionLabel = 'See all', id, className = '' }: SectionHeaderProps) {
    return (
      <div className={`flex items-baseline justify-between gap-4 px-4 sm:px-6 ${className}`}>
        <h2 id={id} className="text-section-title font-semibold text-text-primary">
          {title}
        </h2>
        {href ? (
          <Link
            href={href}
            className="pressable -my-2 inline-flex shrink-0 items-center gap-0.5 py-2 text-body font-medium text-text-secondary hover:text-text-primary"
          >
            {actionLabel}
            <Icon name="chevronForward" size={16} />
          </Link>
        ) : null}
      </div>
    );
  }
  ```
  Use the chevron-right name that exists in `components/ui/Icon.tsx` (read the registry; `chevronForward`/`forward` — pick the one already used for "see all"/row chevrons elsewhere).
- [ ] **Step 3: Rail upgrade** — replace the mask with scroll-padding + desktop arrows:
  ```tsx
  export function Rail({ label, children, className = '' }: RailProps) {
    const ref = useRef<HTMLDivElement>(null);
    const listId = useId();
    const [edges, setEdges] = useState({ left: false, right: false });
    // keep the existing useEffect that tracks edges (scroll + ResizeObserver)

    const page = (dir: 1 | -1) => {
      const el = ref.current;
      if (!el) return;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: reduce ? 'auto' : 'smooth' });
    };

    return (
      <div className="group/rail relative">
        <div
          ref={ref}
          id={listId}
          role="list"
          aria-label={label}
          className={`no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 sm:scroll-px-6 sm:px-6 ${className}`}
        >
          {children}
        </div>
        {(['left', 'right'] as const).map((side) => (
          <IconButton
            key={side}
            name={side === 'left' ? CHEVRON_BACK : CHEVRON_FORWARD}
            aria-label={side === 'left' ? `Scroll ${label} back` : `Scroll ${label} forward`}
            aria-controls={listId}
            disabled={side === 'left' ? !edges.left : !edges.right}
            onClick={() => page(side === 'left' ? -1 : 1)}
            className={`absolute top-1/2 -translate-y-1/2 opacity-0 pointer-events-none transition-opacity disabled:opacity-0 [@media(hover:none)]:hidden [@media(hover:hover)]:group-hover/rail:opacity-100 [@media(hover:hover)]:group-hover/rail:pointer-events-auto [@media(hover:hover)]:group-focus-within/rail:opacity-100 [@media(hover:hover)]:group-focus-within/rail:pointer-events-auto ${
              side === 'left' ? 'left-2' : 'right-2'
            }`}
            /** Tailwind v4 emits `flex`/`inline-flex` after `hidden`, so
             * display-gating breaks — the arrows must be opacity +
             * pointer-events gated. `[@media(hover:none)]:hidden` is safe
             * (variant sorts after unconditionals). */
          />
        ))}
      </div>
    );
  }
  ```
  Read `components/ui/IconButton.tsx` for its exact prop names; use its contained/raised variant (the one with a visible surface — arrows over content need a boundary). Replace `CHEVRON_BACK`/`CHEVRON_FORWARD` with the registry names. Delete the `FADE` constant and mask code.
- [ ] **Step 4:** For every other `snap-mandatory` horizontal rail with `px-4`/`sm:px-6` padding (e.g. `explore/TrendingTopics.tsx`, `explore/LooksMoodboards.tsx`), add matching `scroll-px-4 sm:scroll-px-6`. Do not change rails that become grids at `sm+` beyond that.
- [ ] **Step 5:** Replace hand-rolled module headers (h2 + optional "See all" link, and any uppercase `text-label` eyebrow directly above a heading) in Home modules and Explore with `SectionHeader`. Keep on-media `text-label` scrim labels inside cards.
- [ ] **Step 6: Verify** — tsc, eslint, `ONLY=rail-first-card-at-gutter` → PASS. Screenshots of `/` and `/explore` at 1440 (also with a rail hovered) and 390 to the temp folder.

---

### Task 5: Primitive sweep (MediaBadge + Chip/Button bypasses)

**Files (batch — same-shape edits):**
- MediaBadge: replace hand-rolled `rounded-md bg-overlay px-2 py-1 text-meta font-semibold` (and `px-1.5` variants) on-media pills in: `auctions/AuctionCard.tsx`, `auctions/AuctionCountdown.tsx`, `live/LiveViewerOverlay.tsx`, `live/LiveNowCard.tsx`, `outfits/OutfitCard.tsx`, `collections/CollectionHeader.tsx`, `moodboard/MoodboardCoverHeader.tsx`, `livehost/HostLiveRoom.tsx`, `livehost/HostBroadcastRoom.tsx` (all under `web/src/components/`; grep `bg-overlay px-` to catch the rest). Live indicators use `tone="live"`. Keep positioning classes via `className`.
- Chip (filter/toggle pills): `sell/details/SustainabilityField.tsx:47`, `media/photoEdit/EnhanceControls.tsx:118,143,168`, `support/CsatPrompt.tsx:60`, `orders/ReturnRequestSheet.tsx:175`, `convsearch/ChatTurns.tsx:214,244`, `auctions/hub/AuctionsFilterSortBar.tsx:46,80`, `app/auctions/my-bids/page.tsx:154`, `visualsearch/VisualSearchRefinementBar.tsx:71`. Map selected state → `selected` prop; keep `onClick`, `aria-*`, `disabled`.
- Link-chips (navigation pills that must stay `<Link>`): `search/RefinedResults.tsx:334`, `bag/BagSellerGroup.tsx:254` — leave as links but make classes match Chip exactly: `pressable relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-surface-alt px-4 text-body font-medium text-text-primary hover:bg-surface-raised`.
- Button: `app/help/page.tsx:177`, `look/RelatedLooks.tsx:159`, `review/ReviewPublishedView.tsx:63`, `app/profile/page.tsx:216,236`, `app/auctions/page.tsx:58,64` → `<Button variant="secondary|quiet|outline" size="sm|md">` matching current emphasis (filled grey → `secondary`; bordered → `outline`; text-only → `quiet`). If the element is a `<Link>`, keep `<Link>` and copy Button's classes for that variant/size instead of nesting.
- Out of scope: status badges, count badges, reaction chips, on-media controls, seller table action buttons.

- [ ] **Step 1:** Re-grep each listed line to confirm it still matches (line numbers may drift); skip any that are status badges.
- [ ] **Step 2:** Apply the edits.
- [ ] **Step 3: Verify** — tsc, eslint on touched files, full `node scripts/ui-contract.mjs` (no regressions vs. previous tasks). Screenshot `/auctions`, `/live`, `/help` at 1440 to the temp folder.

---

### Task 6: Header tidy + refinement rail + search heading

**Files:**
- Modify: `web/src/components/layout/header/HeaderSearchForm.tsx`, `HeaderUtilities.tsx`, `web/src/components/search/RefinementRail.tsx`, the component that renders the `/search` results `heading` prop (grep `heading=` under `web/src/components/search` and `web/src/app/search`).

- [ ] **Step 1: Search placeholder.** Remove the `RotatingSearchHint` render and `useRotatingSearchHint` usage from `HeaderSearchForm`; set `placeholder` to the canonical placeholder string and make its English value exactly `Search for anything` (if it comes from i18n, change the `en` value; leave other locales). Keep suggestions/combobox behaviour. Change the form's `max-w-xl` → `max-w-2xl`. If `RotatingSearchHint` becomes unused across `src`, leave the file (other surfaces may use it — grep first; delete only if zero imports remain).
- [ ] **Step 2: Create button.** Add `md:hidden` to the `create` IconButton in `HeaderUtilities`. Remove `rounded-full` from the Sell `Button` and the second `Button` (line ~98) `className`s; replace `size="sm" className="ml-2 h-11 ..."` with `size="md"` and `className="ml-2 max-md:hidden"` (keep whichever visibility class each already had).
- [ ] **Step 3: RefinementRail.** Delete the `<h2>Refine</h2>`; keep the row with "Clear all" only when `activeCount > 0` (render nothing otherwise). Group titles: `text-label text-text-primary` → `text-body-emphasis font-semibold text-text-primary` (titles already sentence case — verify). Move the `size` group to immediately after `category` (before `brand`).
- [ ] **Step 4: Search heading.** Render:
  ```tsx
  <h1 className="flex flex-wrap items-baseline gap-x-2">
    <span className="text-screen-title font-semibold text-text-primary">“{query}”</span>
    {count != null ? (
      <span className="tnum text-body text-text-muted">
        ({count} {count === 1 ? 'result' : 'results'})
      </span>
    ) : null}
  </h1>
  ```
  using the existing count source passed to `heading(count)`. Remove any uppercase eyebrow above it.
- [ ] **Step 5: Verify** — tsc, eslint, `ONLY=header-search-placeholder,header-no-create-desktop,rail-no-refine-heading,search-heading` → PASS. Screenshots `/search?q=jacket` and `/browse` at 1440 and 390.

---

### Task 7: PDP price block + Profile consolidation

**Files:**
- Modify: `web/src/components/pdp/PdpPriceBlock.tsx`, `web/src/components/pdp/PdpSellerCard.tsx`, `web/src/components/closet/ClosetListingsSection.tsx`, the profile hero component rendering `profileViewModel` trust badges (grep `Trusted Seller`/badge rendering under `web/src/components/profile/hero`).

- [ ] **Step 1: PDP price.** In `PdpPriceBlock`, replace `<Badge variant="success">-{discountPercent}%</Badge>` with `<span className="text-body font-semibold text-commerce-trust">{discountPercent}% off</span>`; prefix the struck price with `<span className="sr-only">Was </span>`. Brand line: `text-label text-text-secondary` → `text-body-emphasis font-semibold text-text-secondary` (sentence case, matches tiles). Remove the `Badge` import if unused.
- [ ] **Step 2: Follow.** In `PdpSellerCard`, render `FollowButton` with its outline idle variant (read `profile/FollowButton.tsx`: it computes `idleVariant` — expose/pass it so idle = `outline`, following = `secondary`). Do not change FollowButton defaults for other callers.
- [ ] **Step 3: Profile closet controls.** In `ClosetListingsSection`, lay out closet search, sort control and filters button in one row (`flex items-center gap-2`, search `flex-1 min-w-0`). Move the "Price drops" toggle into the brand chip rail as its first `Chip` (selected when active), removing its separate row/chip at ~line 201/248 so it appears once.
- [ ] **Step 4: Trust pills.** Where the hero renders trust badges as pills, render them as one inline meta line: each `Icon` (14px, its existing tone colour) + label, joined with `·`, `text-meta text-text-secondary`. Keep the same data source and max count.
- [ ] **Step 5: Verify** — tsc, eslint, `ONLY=pdp-discount-text` → PASS; screenshots `/item/l3` and `/u/mariefullery` at 1440 and 390.

---

### Task 8: Theme — System / Light / Dark

**Files:**
- Modify: `web/src/components/settings/SettingsView.tsx`, `SettingsExperienceSection.tsx`, `web/src/app/layout.tsx`, and the client theme resolver (grep `thryftverse.theme` / `THEME_KEY` under `web/src`; `SettingsView` notes `providers.tsx resolves stored/system theme`).

**Interfaces:**
- Produces: `type ThemeMode = 'system' | 'light' | 'dark'` (define next to `THEME_KEY`, export it).

- [ ] **Step 1: Resolver.** In the client theme resolver, when `localStorage[THEME_KEY]` is absent, apply `prefers-color-scheme` and subscribe to `matchMedia('(prefers-color-scheme: light)')` `change` events to update `document.documentElement.dataset.theme`; when a key is present, apply it and do not follow the OS. Expose a `window` event (`thryftverse:theme-mode`) or re-run the resolver when Settings changes the mode so the subscription toggles without reload.
- [ ] **Step 2: SettingsView.** State `mode: ThemeMode` initialised after mount from `localStorage[THEME_KEY]` (`'light'|'dark'` → that, otherwise `'system'`). `setThemeMode(mode)`: `'system'` → `localStorage.removeItem(THEME_KEY)` and set dataset from `matchMedia`; otherwise set key + dataset. Dispatch the resolver update from Step 1. The search-destination `theme` toggle sets the explicit opposite of the currently resolved theme.
- [ ] **Step 3: Experience section.** Replace the "Dark theme" Switch row with a row labelled "Appearance" whose trailing slot is a `role="group" aria-label="Appearance"` containing three `Chip`s — `System`, `Light`, `Dark` — `selected={mode === ...}`. Props become `themeMode: ThemeMode; setThemeMode: (m: ThemeMode) => void`.
- [ ] **Step 4: theme-color.** In `layout.tsx` `viewport.themeColor` becomes `[{ media: '(prefers-color-scheme: light)', color: LIGHT_BG }, { media: '(prefers-color-scheme: dark)', color: '#0A0A0A' }]` where `LIGHT_BG` is the `--background` (or canvas) value under `[data-theme="light"]` in `globals.css` (read it; use the literal hex).
- [ ] **Step 5: Verify** — tsc, eslint, `ONLY=settings-theme-three-way` → PASS. Manually (Playwright) confirm: select Light → `data-theme=light` and key `light`; select System with `colorScheme:'light'` context → `data-theme=light`, key absent. Screenshot `/settings` both themes.

---

### Task 9: Final verification gate (lead-owned review)

- [ ] **Step 1:** Full `node scripts/ui-contract.mjs` against dev → all PASS.
- [ ] **Step 2:** `npx tsc --noEmit`; `npx eslint . --quiet`.
- [ ] **Step 3:** Stop the dev server. Production build: `BUILD_DIST_DIR=.next-verify npx next build`. Then tell the lead the build is ready — the lead restarts :3010 and runs route smoke, journeys, the contract against :3010, and before/after screenshots in both themes.
- [ ] **Step 4:** Report: files changed, contract output, screenshot paths, anything deferred.
