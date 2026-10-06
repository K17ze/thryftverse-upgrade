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

export const THEMES = ['dark', 'light'];

// Bump when the pinned rendering conditions change (viewport math, frozen
// clock, harness flags) so old manifests are visibly from another era.
export const HARNESS_VERSION = '1';

export function surfaceIds() {
  return SURFACES.map((s) => s.id);
}

export function parseSurfaceArg(value) {
  if (!value) return SURFACES;
  const wanted = value.split(',').map((v) => v.trim()).filter(Boolean);
  const unknown = wanted.filter((w) => !SURFACES.some((s) => s.id === w));
  if (unknown.length) throw new Error(`unknown surface id(s): ${unknown.join(', ')}`);
  return SURFACES.filter((s) => wanted.includes(s.id));
}

export function baselinePath(id, theme) {
  return `${id}__${theme}.png`;
}
