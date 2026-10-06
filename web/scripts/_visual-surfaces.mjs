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
