import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Private-profile gate copy parity — web ↔ native (commits 12a413e0a,
 * e4bfe08a8).
 *
 * A private profile withholds its social content (Looks, Boards, the
 * follower graph) from non-followers. The gated viewer must never be told
 * the member published nothing — "@user hasn't published any looks" is an
 * absence claim the viewer cannot verify (§11). The native grammar names
 * the boundary instead ("@user's Looks are only visible to followers"),
 * withholds the gated counts (the aggregate zeroes them — a zeroed figure
 * rendered as fact is the same lie), and renders the hero's follower
 * counts as an inert dash. The data layer gates the reads; the surfaces
 * gate the copy.
 *
 * Source-scan parity (the established technique — the native modules' RN
 * dependency graph must not enter the web bundle): the native locale keys,
 * the native gate derivation and dash precedent, and the web wiring that
 * mirrors them.
 */

const NATIVE_EN_PATH = fileURLToPath(
  new URL('../../../frontend/src/i18n/locales/en.json', import.meta.url),
);
const NATIVE_LOOKS_STATE_PATH = fileURLToPath(
  new URL('../../../frontend/src/components/userprofile/UserProfileListStates.tsx', import.meta.url),
);
const NATIVE_BOARDS_TAB_PATH = fileURLToPath(
  new URL('../../../frontend/src/components/userprofile/UserProfileBoardsTab.tsx', import.meta.url),
);
const NATIVE_HERO_PATH = fileURLToPath(
  new URL('../../../frontend/src/components/profile/ProfileHero.tsx', import.meta.url),
);
const NATIVE_SCREEN_PATH = fileURLToPath(
  new URL('../../../frontend/src/screens/UserProfileScreen.tsx', import.meta.url),
);
const NATIVE_BOARDS_ITEMS_PATH = fileURLToPath(
  new URL('../../../frontend/src/components/profile/boardItems.ts', import.meta.url),
);
const BACKEND_USERS_PATH = fileURLToPath(
  new URL('../../../backend/api/src/routes/users.ts', import.meta.url),
);
const WEB_TABS_PATH = fileURLToPath(
  new URL('../../../web/src/components/profile/ProfileTabPanels.tsx', import.meta.url),
);
const WEB_WORKFLOW_PATH = fileURLToPath(
  new URL('../../../web/src/components/profile/usePublicProfileWorkflow.ts', import.meta.url),
);
const WEB_STATS_STRIP_PATH = fileURLToPath(
  new URL('../../../web/src/components/profile/hero/ProfileStatsStrip.tsx', import.meta.url),
);
const WEB_HERO_PATH = fileURLToPath(
  new URL('../../../web/src/components/profile/ProfileHero.tsx', import.meta.url),
);
const WEB_HERO_ACTIONS_PATH = fileURLToPath(
  new URL('../../../web/src/components/profile/hero/ProfileHeroActions.tsx', import.meta.url),
);
const WEB_CLIENT_PATH = fileURLToPath(
  new URL('../../../web/src/app/u/[username]/ProfileClient.tsx', import.meta.url),
);

const read = (path: string) => readFileSync(path, 'utf-8');

describe('native gated-copy contract', () => {
  it('the locale keys name the boundary — not absence', () => {
    const en = JSON.parse(read(NATIVE_EN_PATH)) as {
      profile: { states: Record<string, string> };
    };
    expect(en.profile.states.gatedLooksTitle).toBe(
      "{{username}}'s Looks are only visible to followers",
    );
    expect(en.profile.states.gatedBoardsTitle).toBe(
      "{{username}}'s Boards are only visible to followers",
    );
  });

  it('the native looks state swaps copy on the gate and drops the body line', () => {
    const src = read(NATIVE_LOOKS_STATE_PATH);
    expect(src).toContain('socialContentGated');
    expect(src).toContain("t('states.gatedLooksTitle', emptyParams)");
    // Gated: no body copy — the boundary IS the statement.
    expect(src).toContain('socialContentGated ? null : emptyBody');
  });

  it('the native boards tab swaps copy on the gate', () => {
    const src = read(NATIVE_BOARDS_TAB_PATH);
    expect(src).toContain('socialContentGated');
    expect(src).toContain("t('states.gatedBoardsTitle', { username: handle })");
  });

  it('the native hero renders a withheld count as an inert dash — never a factual zero', () => {
    const src = read(NATIVE_HERO_PATH);
    // "A withheld count is unknown, not zero: render the muted dash … and
    // never a factual '0 followers'."
    expect(src).toContain('followersCountHidden');
    expect(src).toContain("viewer?.canViewSocialContent === false");
    // The dash is information, not a control — the gated stat stays inert.
    expect(src).toContain('>—<');
  });

  it('the native tab rail withholds the gated look count', () => {
    const src = read(NATIVE_SCREEN_PATH);
    expect(src).toContain('socialContentGated ? undefined : lookCount');
    // The gate derivation lives on the aggregate flag.
    expect(src).toContain('viewer?.canViewSocialContent === false');
  });
});

describe('web gated-copy wiring', () => {
  it('both tab empty states name the boundary when gated, absence copy only when not', () => {
    const src = read(WEB_TABS_PATH);
    expect(src).toContain('socialContentGated');
    // The gated variants mirror the native locale keys' meaning.
    expect(src).toContain("'s Looks are only visible to followers");
    expect(src).toContain("'s Boards are only visible to followers");
    // The false-absence copy survives only on the ungated branch.
    expect(src).toContain("hasn't published any looks.");
    expect(src).toContain("hasn't shared any collections.");
    // Gated renders no subtitle — the boundary is the whole statement.
    expect(src).toMatch(/socialContentGated\s*\?\s*undefined\s*\n\s*: `@/);
  });

  it('the workflow derives the gate, gates the looks read, and withholds gated tab counts', () => {
    const src = read(WEB_WORKFLOW_PATH);
    // One derivation, hoisted above the social reads.
    expect(src).toContain('aggregate?.canViewSocialContent !== false');
    // The looks read is gated like the boards query — no wasted request the
    // backend answers with the gated empty shape.
    expect(src).toContain('enabled: DATA_MODE === \'live\' && !!user?.id && canViewSocial');
    // A gated profile has no looks read to load — no permanent skeleton.
    expect(src).toContain('canViewSocial && looksQuery.isPending');
    // The gated viewer keeps the tab; the count is withheld (a gated
    // projection's zero is not a fact).
    expect(src).toContain('!canViewSocial ||');
    expect(src).toContain('!canViewSocial || looksLoading || looksError ? undefined : looks.length');
    expect(src).toContain('!canViewSocial || boardsQuery.isLoading || boardsQuery.isError || boardsQuery.hasMore');
    // The gate is exposed for the panels.
    expect(src).toContain('socialContentGated: !canViewSocial');
  });

  it('the stats strip renders the withheld counts as an inert dash — no link, no count', () => {
    const src = read(WEB_STATS_STRIP_PATH);
    expect(src).toContain('socialCountsWithheld');
    // A withheld count is unknown, not zero — the muted dash.
    expect(src).toContain("'—'");
    expect(src).toContain('value == null');
    // The gated stats are inert spans — the roster links are gated under
    // the same rule, so a link could only open a fabricated empty list.
    expect(src).toMatch(/socialCountsWithheld \? \(/);
    const gatedBranch = src.slice(src.indexOf('socialCountsWithheld ? ('));
    expect(gatedBranch.slice(0, gatedBranch.indexOf('</>'))).not.toContain('Link');
    expect(src).toContain('aria-label="Followers"');
  });

  it('the hero derives the withheld flag from the viewer gate and threads it', () => {
    const hero = read(WEB_HERO_PATH);
    expect(hero).toContain('viewer?.canViewSocialContent === false');
    expect(hero).toContain('socialCountsWithheld');
    expect(hero).toContain('socialCountsWithheld={socialCountsWithheld}');
    // The viewer state carries the aggregate's gate.
    const actions = read(WEB_HERO_ACTIONS_PATH);
    expect(actions).toContain('canViewSocialContent?: boolean');
  });

  it('the public profile client threads the gate into the panels', () => {
    const src = read(WEB_CLIENT_PATH);
    expect(src).toContain('socialContentGated');
    expect(src).toContain('socialContentGated={socialContentGated}');
  });
});

describe('commerce-obligated surfaces stay visible to gated viewers', () => {
  // The social gate scopes Looks, Boards and the follower graph. Shop
  // listings, the closet tabs and order reviews are commerce-obligated
  // (DSA traceability): the backend reports canViewShop = true
  // unconditionally, keeps identity/shop listings/basic counts visible to
  // every viewer (users.ts), and GET /sellers/:id/reviews carries no
  // privacy gate — native's Listings and Reviews tabs are ungated too.
  // Hiding them behind canViewSocial contradicted the hero's own real
  // shop counts (wave 58 finding).

  it('the shop/closet visibility reads the aggregate canViewShop flag, not the social gate', () => {
    const src = read(WEB_WORKFLOW_PATH);
    expect(src).toContain('const closetVisible = aggregate?.canViewShop !== false;');
    expect(src).not.toMatch(/closetVisible\s*=\s*canViewSocial/);
    // The native precedent — the Listings tab is unconditional.
    const native = read(NATIVE_SCREEN_PATH);
    expect(native).toContain(
      "{ key: 'Listings', label: t('tabs.listings'), count: activeCount + soldCount },",
    );
  });

  it('the reviews tab is not socially gated — it rides on review presence alone', () => {
    const src = read(WEB_WORKFLOW_PATH);
    expect(src).not.toMatch(/canViewSocial && \(\(user\?\.reviewCount/);
    expect(src).toMatch(/\.\.\.\(\(user\?\.reviewCount \?\? 0\) > 0/);
    // The native precedent — `reviewCount > 0` is the only gate.
    const native = read(NATIVE_SCREEN_PATH);
    expect(native).toContain("...(reviewCount > 0 ? [{ key: 'Reviews'");
  });

  it('the backend reports canViewShop unconditionally — commerce visibility is doctrine, not a viewer preference', () => {
    // The web's closetVisible and native's unconditional Listings tab both
    // rest on this line. A conditional flag would re-hide the commerce tabs
    // for gated viewers on web while native stayed ungated — the divergence
    // wave 58 recorded, reintroduced at the source of truth.
    const src = read(BACKEND_USERS_PATH);
    expect(src).toContain('const canViewShop = true;');
  });
});

describe('gated social tabs keep the tab and name the boundary — both sides', () => {
  // The privacy gate withholds the OWNER's social content (Looks, Boards,
  // the follower graph); it never deletes the gated viewer's wayfinding.
  // Both rails keep the social tabs with the count withheld and the panels
  // naming the boundary. Native's Boards tab once hid behind the disabled
  // query's settled-empty signal — the withheld query's zero read as
  // absence, and the tab vanished while the Looks tab beside it stayed
  // (wave 72 reconciliation of the gated-profile tab grammar).

  it('the native boards-tab grammar keeps the gated viewer and withholds the count', () => {
    const src = read(NATIVE_BOARDS_ITEMS_PATH);
    expect(src).toContain('socialContentGated');
    // The gate leg leads both projections — before the settled-empty hide.
    expect(src).toMatch(/return \(\s*signal\.socialContentGated === true \|\|/);
    expect(src).toMatch(/return signal\.socialContentGated === true \|\| signal\.isLoading/);
    // The screen threads the aggregate's gate into the boards signal.
    const screen = read(NATIVE_SCREEN_PATH);
    expect(screen).toMatch(/boardsSignal = \{[^}]*socialContentGated/);
  });

  it('the web keeps the gated leg on both social tab spreads', () => {
    const src = read(WEB_WORKFLOW_PATH);
    // Looks and Boards each open with `!canViewSocial ||` — the gated
    // viewer keeps the tab; the count-withholding legs follow the same rule
    // (locked above in the web gated-copy wiring describe).
    expect(src).toMatch(/\.\.\.\(!canViewSocial \|\|\s+looks\.length > 0/);
    expect(src).toMatch(/\.\.\.\(!canViewSocial \|\|\s+boards\.length > 0/);
  });
});