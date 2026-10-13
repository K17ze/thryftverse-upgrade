// _visual-surfaces.mjs — the surface list the visual harness measures.
//
// The list is shared on purpose: capture and gate must describe the same
// surfaces, or the gate quietly compares a different page than the one that was
// baselined. Adding a surface here is the only way to widen coverage, and every
// entry needs a reason — a screenshot of a page nobody cares about is a cost
// with no owner.
//
// viewport: CSS pixels at deviceScaleFactor 1. theme: colour scheme forced on
// the browser context (the app's own System/Light/Dark setting is a user
// preference; the harness pins it so a baseline means one thing).
export const SURFACES = [
  { id: 'home-1440', route: '/', width: 1440, height: 900, why: 'chrome + rails + feed composition — the surface a first visit judges us by' },
  { id: 'home-390', route: '/', width: 390, height: 844, why: 'mobile chrome and first feed' },
  { id: 'browse-1440', route: '/browse', width: 1440, height: 900, why: 'grid grammar, tile hierarchy, rail affordances' },
  { id: 'browse-390', route: '/browse', width: 390, height: 844, why: 'mobile grid and sticky chrome' },
  { id: 'search-1440', route: '/search?q=denim', width: 1440, height: 900, why: 'results heading grammar and result grid' },
  { id: 'item-1440', route: '/item/l1', width: 1440, height: 900, why: 'product detail: media column, price block, action band' },
  { id: 'item-390', route: '/item/l1', width: 390, height: 844, why: 'product detail on touch: action band and media zoom entry' },
  { id: 'creator-1440', route: '/u/mariefullery', width: 1440, height: 900, why: 'creator shelf: header, identity, owned grid' },
  { id: 'auctions-1440', route: '/auctions', width: 1440, height: 900, why: 'auction hub tiles and live-state grammar' },
  { id: 'collections-1440', route: '/collections', width: 1440, height: 900, why: 'collection surfaces and cover tiles' },
  { id: 'saved-1440', route: '/saved', width: 1440, height: 900, why: 'saved grid: no discount badges rule, empty-state grammar' },
  { id: 'sell-1440', route: '/sell', width: 1440, height: 900, why: 'listing composer: form rhythm and guidance' },
  { id: 'wallet-1440', route: '/wallet', width: 1440, height: 900, why: 'money surface: figures, ledger rows, action weighting' },
  { id: 'inbox-1440', route: '/inbox', width: 1440, height: 900, why: 'conversation list and thread pane' },
  { id: 'settings-1440', route: '/settings', width: 1440, height: 900, why: 'settings index: row grammar, theme control' },
  // Discovery and media surfaces — public to guests, populated in fixture mode.
  { id: 'explore-1440', route: '/explore', width: 1440, height: 900, why: 'desktop discovery: rail + masonry canvas, merchandising interleave' },
  { id: 'explore-390', route: '/explore', width: 390, height: 844, why: 'mobile discovery: search header, department pills, continuous masonry' },
  { id: 'pulse-1440', route: '/pulse', width: 1440, height: 900, why: 'story stage: bounded media + details rail, subject uncropped' },
  { id: 'pulse-1920', route: '/pulse', width: 1920, height: 1080, why: 'story stage on a large canvas: the subject and composition must scale with the viewport, not stay a fixed box in the margin' },
  { id: 'live-1440', route: '/live', width: 1440, height: 900, why: 'live shopping hub: show tiles and scheduled rail' },
  { id: 'categories-1440', route: '/categories', width: 1440, height: 900, why: 'department directory: media-first tiles + subcategory index' },
  { id: 'help-1440', route: '/help', width: 1440, height: 900, why: 'help centre: search-first FAQ rows and guide index' },
  // Member-scoped surfaces — the harness runs the fixture demo user
  // (SessionProvider defaults to CURRENT_USER in fixture mode), so these
  // capture the populated member view, same class as wallet/inbox above.
  { id: 'moodboards-1440', route: '/moodboards', width: 1440, height: 900, why: 'boards hub: owned rail + public discovery masonry' },
  { id: 'moodboards-390', route: '/moodboards', width: 390, height: 844, why: 'mobile boards rail and discovery masonry' },
  { id: 'moodboard-1440', route: '/moodboard/mb1', width: 1440, height: 900, why: 'board detail: pinned-item canvas, member chrome (fixture board mb1)' },
  { id: 'outfits-1440', route: '/outfits', width: 1440, height: 900, why: 'outfits grid: collage covers, empty-state grammar' },
  { id: 'orders-1440', route: '/orders', width: 1440, height: 900, why: 'order list: tab rail, search, grouped rows' },
  { id: 'offers-1440', route: '/offers', width: 1440, height: 900, why: 'offer lifecycle: received/sent tabs, actionable rows' },
  { id: 'notifications-1440', route: '/notifications', width: 1440, height: 900, why: 'notification stream: filter rail + grouped feed' },
  { id: 'seller-hub-1440', route: '/seller-hub', width: 1440, height: 900, why: 'seller command surface: earnings header, ops radar, revenue section' },
  // The two departments the owner named as the weakest-looking surfaces in the
  // product (2026-10-12: "the Galleria still looks AI-made", "co-own needs an
  // in-depth upgrade, unnecessary hairline dividers") — plus the analytics
  // surface whose charts and iconography were named alongside them. None of
  // these were in the harness: 43 waves of visual coverage never captured the
  // editorial hub or the co-own department at all, which is how both drifted
  // while every gate stayed green. Heights are content depth + headroom
  // because shoot() pins fullPage:false.
  { id: 'galleria-1440', route: '/galleria', width: 1440, height: 1400, why: 'editorial hub: cover story, the edit band, issue contents, archive' },
  { id: 'galleria-story-1440', route: '/galleria/editorial/ed-04-archive-rail', width: 1440, height: 1400, why: 'a story at reading depth: headline, byline, prose measure, shoppable pieces' },
  { id: 'galleria-collection-1440', route: '/galleria/collection/gc-1', width: 1440, height: 1200, why: 'the destination of a hub edit card: collection header and its pieces (the ids the hub actually links to are gc-*)' },
  { id: 'galleria-desk-1440', route: '/galleria/desk', width: 1440, height: 1400, why: 'the authoring surface: composer at the reading measure, a member’s own contents rows, derived read time' },
  { id: 'co-own-1440', route: '/co-own', width: 1440, height: 1200, why: 'co-own department index as the member first sees it: positions rail, featured market, the tabular market list (2026-10-12: the four-slide tour used to cover this entire surface)' },
  { id: 'co-own-asset-1440', route: '/co-own/co1', width: 1440, height: 1600, why: 'fractional ownership detail: price block, order book, position, actions' },
  { id: 'co-own-guide-1440', route: '/co-own/guide', width: 1440, height: 1400, why: 'the explainer as a page rather than a modal: numbered mechanism list and the three entry points' },
  { id: 'creator-analytics-1440', route: '/creator-analytics', width: 1440, height: 1400, why: 'analytics surface: KPI tiles, charts, icon grammar' },
  // /onboarding is deliberately absent: the harness seeds
  // hasSeenOnboarding + ageConfirmedAt (_chrome.mjs), and OnboardingView
  // answers both-flags-set with router.replace('/') — it renders null in
  // flight, so the capture would be a blank frame or a second home shot.
  // Document surface. Every other entry is an app surface; a statement page is
  // the class where prose contrast and inline link targets are the whole
  // design, and it is the page a WCAG-EM audit reads first.
  { id: 'statement-1440', route: '/accessibility', width: 1440, height: 900, why: 'public accessibility statement: prose measure, inline link targets, disclosure contrast' },
];

/**
 * Component tier — the per-primitive equivalent of the page list above
 * (the repo has no storybook; /dev/component-catalogue is the fixture-mode
 * sheet that renders each ui/ primitive in its meaningful states). One
 * surface per primitive, not per state: the sheet pins every variant in a
 * single deterministic frame, so a diff names the family that moved and
 * the 4×4 cell hotspots point at the state.
 *
 * Kept as a separate set (`--set=components`) on purpose: the page tier
 * guards whole-surface composition while this tier guards the design
 * system's atoms — a chrome change must never flag a component baseline,
 * and a Button restyle must never fail a page gate on an unrelated
 * surface. Same harness, same manifest/opt-out conventions, own manifest
 * file (manifestFileName below) so the two tiers never overwrite each
 * other's record of what a baseline means.
 *
 * Heights are fitted, not generous, for two reasons: shoot() pins
 * fullPage:false, so the declared height must cover the sheet's rendered
 * depth or the bottom of the specimen grid silently drops out of
 * coverage; and diffRatio divides by total pixels, so a mostly-blank
 * canvas dilutes a real change toward the pass threshold. Heights below
 * are measured content depth + ~40px of raster headroom — when a sheet
 * grows, raise its height rather than letting the bottom row fall out of
 * coverage (the gate catches a clipped sheet as a size-change FAIL, but
 * the failure names the symptom, not the cause).
 */
export const COMPONENT_SURFACES = [
  { id: 'cmp-button-1280', route: '/dev/component-catalogue?section=button', width: 1280, height: 810, why: 'Button: 5 variants × 3 sizes + disabled, icon/iconFilled, fullWidth' },
  { id: 'cmp-icon-button-1280', route: '/dev/component-catalogue?section=icon-button', width: 1280, height: 530, why: 'IconButton: all 7 chrome flags + default, filled/size/disabled/href, iconClassName tints, on-media stage' },
  { id: 'cmp-chip-1280', route: '/dev/component-catalogue?section=chip', width: 1280, height: 300, why: 'Chip: toggle rest/selected, icon, removable token, href navigation, disabled' },
  { id: 'cmp-segmented-1280', route: '/dev/component-catalogue?section=segmented', width: 1280, height: 310, why: 'SegmentedControl: 2-option and 3-option with counts' },
  { id: 'cmp-notice-1280', route: '/dev/component-catalogue?section=notice', width: 1280, height: 720, why: 'Notice: 5 tones card edge + icon, band edge, quiet action slot' },
  { id: 'cmp-section-1280', route: '/dev/component-catalogue?section=section', width: 1280, height: 500, why: 'Section: bordered/unbordered, href + quiet action chrome' },
  { id: 'cmp-data-table-1280', route: '/dev/component-catalogue?section=data-table', width: 1280, height: 550, why: 'DataTable: populated tri-state sort, row-header, numeric columns, isLoading skeleton' },
  { id: 'cmp-range-slider-1280', route: '/dev/component-catalogue?section=range-slider', width: 1280, height: 410, why: 'RangeSlider: spread thumbs, histogram, coincident thumbs, disabled' },
];

/**
 * Named surface sets. `pages` is the default everywhere so existing
 * scripts, manifests and muscle memory keep working unchanged; the
 * component tier opts in via --set=components.
 */
export const SURFACE_SETS = {
  pages: SURFACES,
  components: COMPONENT_SURFACES,
};

export function resolveSurfaceSet(name) {
  const set = SURFACE_SETS[name];
  if (!set) {
    throw new Error(`unknown surface set "${name}" — expected one of: ${Object.keys(SURFACE_SETS).join(', ')}`);
  }
  return set;
}

/**
 * opt-out.json is shared by both tiers, so id validation must accept the
 * union — a cmp-* entry is legitimate coverage debt even when the pages
 * gate is the one reading the file.
 */
export function allDeclaredSurfaceIds() {
  return Object.values(SURFACE_SETS).flat().map((s) => s.id);
}

/**
 * One manifest per set+theme — pages keep the historical manifest-<theme>.json
 * names; other sets claim manifest-<set>-<theme>.json so a tier run never
 * rewrites another tier's record.
 */
export function manifestFileName(setName, theme) {
  return setName === 'pages' ? `manifest-${theme}.json` : `manifest-${setName}-${theme}.json`;
}

export const THEMES = ['dark', 'light'];

// Bump when the pinned rendering conditions change (viewport math, frozen
// clock, harness flags) so old manifests are visibly from another era.
export const HARNESS_VERSION = '1';

export function surfaceIds() {
  return SURFACES.map((s) => s.id);
}

export function parseSurfaceArg(value, surfaces = SURFACES) {
  if (!value) return surfaces;
  const wanted = value.split(',').map((v) => v.trim()).filter(Boolean);
  const unknown = wanted.filter((w) => !surfaces.some((s) => s.id === w));
  if (unknown.length) throw new Error(`unknown surface id(s): ${unknown.join(', ')}`);
  return surfaces.filter((s) => wanted.includes(s.id));
}

export function baselinePath(id, theme) {
  return `${id}__${theme}.png`;
}
