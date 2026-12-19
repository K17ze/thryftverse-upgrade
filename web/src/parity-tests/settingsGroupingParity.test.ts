/**
 * settingsGroupingParity.test.ts — the settings grouping lock (wave 86).
 *
 * The native settings restyle (438ef1472, "group settings sections") settled
 * the section grouping: six consumer sections in a fixed order, each a titled
 * container of rows, the destructive actions separated at the bottom, and the
 * two search indexes (native settingsRouteMetadata, web settingsDestinations)
 * filing every destination under the same section names as the browsable
 * hierarchy. Before this lock nothing pinned that structure on the web — a
 * row could move sections, a section could be dropped or reordered, or a
 * search index could invent a section name, with no test failing.
 *
 * Pinned here — the native grouping, rule for rule:
 *   1. Section order: Your account → Buying & selling → Notifications →
 *      Experience → Connected services → Help & legal, composed in that
 *      order on both clients, with the destructive account actions last.
 *   2. Section titles: the native sections resolve through their i18n keys
 *      to exactly the titles the web renders.
 *   3. The native post-restyle container contract: rows sit inside a titled
 *      grouped card (surface panel, rounded, clipped) — if the restyle is
 *      ever reverted, this lock fails and the divergence is caught.
 *   4. The web container grammar: every row lives inside a titled <section>
 *      with a divided row container — rows never float outside a group.
 *   5. Shared-concept membership: destinations that exist on both clients
 *      (privacy, data, messaging, personalisation, recommendations, …) are
 *      filed under the SAME section on both.
 *   6. The search indexes never invent a section outside the grouping.
 *
 * Deliberately NOT pinned: row-level membership (the platforms compose
 * different rows — native carries biometric/auto-translate toggles, web
 * carries Personal info/Recovery codes; the section is the shared contract,
 * not the row list) and the container idiom (native groups rows on a rounded
 * surface card, web on a bordered divided container — each client's grammar
 * is pinned so neither regresses, but the treatment stays platform-native).
 * The native-only conditional sections (Sync — offline writes pending;
 * Advanced — developer mode) are pinned in position but are not part of the
 * six-section consumer parity.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { ROUTE_METADATA } from '../../../frontend/src/hooks/settings/settingsRouteMetadata';
import { SETTINGS_DESTINATIONS } from '@/components/settings/settingsDestinations';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const NATIVE_SCREEN = read('../../../frontend/src/screens/SettingsScreen.tsx');
const NATIVE_SECTION = read('../../../frontend/src/components/settings/SettingsSection.tsx');
const NATIVE_ACCOUNT = read('../../../frontend/src/components/settings/SettingsAccountSection.tsx');
const NATIVE_BUYING = read('../../../frontend/src/components/settings/SettingsBuyingSellingSection.tsx');
const NATIVE_NOTIFICATIONS = read('../../../frontend/src/components/settings/SettingsNotificationsSection.tsx');
const NATIVE_EXPERIENCE = read('../../../frontend/src/components/settings/SettingsExperienceSection.tsx');
const NATIVE_CONNECTED = read('../../../frontend/src/components/settings/SettingsConnectedServicesSection.tsx');
const NATIVE_HELP_LEGAL = read('../../../frontend/src/components/settings/SettingsHelpLegalSection.tsx');
const NATIVE_SYNC = read('../../../frontend/src/components/settings/SettingsSyncSection.tsx');
const NATIVE_ADVANCED = read('../../../frontend/src/components/settings/SettingsAdvancedSection.tsx');
const NATIVE_ACCOUNT_ACTIONS = read('../../../frontend/src/components/settings/SettingsAccountActionsSection.tsx');
const WEB_VIEW = read('../components/settings/SettingsView.tsx');
const WEB_SECTION = read('../components/settings/SettingsSection.tsx');
const EN = JSON.parse(read('../../../frontend/src/i18n/locales/en.json')) as {
  settings: { sections: Record<string, string> };
};

/** The six consumer sections, in order, with the titles the native i18n
 *  keys resolve to. This is the grouping the restyle settled. */
const CONSUMER_SECTIONS = [
  { key: 'yourAccount', title: 'Your account', component: 'SettingsAccountSection', file: NATIVE_ACCOUNT },
  { key: 'buyingSelling', title: 'Buying & selling', component: 'SettingsBuyingSellingSection', file: NATIVE_BUYING },
  { key: 'notifications', title: 'Notifications', component: 'SettingsNotificationsSection', file: NATIVE_NOTIFICATIONS },
  { key: 'experience', title: 'Experience', component: 'SettingsExperienceSection', file: NATIVE_EXPERIENCE },
  { key: 'connectedServices', title: 'Connected services', component: 'SettingsConnectedServicesSection', file: NATIVE_CONNECTED },
  { key: 'helpLegal', title: 'Help & legal', component: 'SettingsHelpLegalSection', file: NATIVE_HELP_LEGAL },
] as const;

/** Destinations that exist on both clients, mapped native-route-key → web
 *  destination id. Each pair must be filed under the same section. */
const SHARED_CONCEPTS: Array<[string, string]> = [
  ['EditProfile', 'edit-profile'],
  ['ConnectedAccounts', 'connected-accounts'],
  ['PrivacySettings', 'privacy'],
  ['ChatSettings', 'messaging'],
  ['DataExport', 'data'],
  ['SavedAddresses', 'addresses'],
  ['Payments', 'payments'],
  ['Postage', 'postage'],
  ['Wallet', 'balance'],
  ['NotificationPreferences', 'notifications'],
  ['Personalisation', 'personalisation'],
  ['AIPreferences', 'recommendations'],
  ['YourAlgorithm', 'feed'],
  ['AccessibilitySettings', 'accessibility'],
  ['SustainabilityPreferences', 'sustainability'],
  ['HelpSupport', 'help'],
  ['About', 'about'],
];

describe('the section grouping is the one the restyle settled', () => {
  it('the native screen composes the six consumer sections in order, destructive actions last', () => {
    // The full composition order, conditionals in their real positions:
    // Sync sits between Experience and Connected services (it renders only
    // while offline writes are pending), Advanced and the destructive tail
    // close the list.
    const order = [
      'SettingsAccountSection',
      'SettingsBuyingSellingSection',
      'SettingsNotificationsSection',
      'SettingsExperienceSection',
      'SettingsSyncSection',
      'SettingsConnectedServicesSection',
      'SettingsHelpLegalSection',
      'SettingsAdvancedSection',
      'SettingsAccountActionsSection',
    ];
    const positions = order.map((component) => {
      const index = NATIVE_SCREEN.indexOf(`<${component}`);
      expect(index, `${component} is no longer composed by SettingsScreen`).toBeGreaterThan(-1);
      return index;
    });
    for (let i = 1; i < positions.length; i += 1) {
      expect(positions[i]!, `${order[i]} moved ahead of ${order[i - 1]}`).toBeGreaterThan(positions[i - 1]!);
    }
  });

  it('each native section title resolves through its i18n key to the pinned name', () => {
    for (const section of CONSUMER_SECTIONS) {
      const match = section.file.match(/ts\('sections\.(\w+)'\)/);
      expect(match, `${section.component} no longer titles itself through sections.*`).not.toBeNull();
      const key = match![1]!;
      expect(key, `${section.component} titles itself as sections.${key}, not sections.${section.key}`).toBe(section.key);
      expect(
        EN.settings.sections[key],
        `settings.sections.${key} is missing from the catalogue`,
      ).toBe(section.title);
    }
    // The conditional and tail sections keep their own titles.
    expect(NATIVE_SYNC).toContain("ts('sections.sync')");
    expect(EN.settings.sections.sync).toBe('Sync');
    expect(NATIVE_ADVANCED).toContain("ts('sections.advanced')");
    expect(EN.settings.sections.advanced).toBe('Advanced');
    expect(NATIVE_ACCOUNT_ACTIONS).toContain("ts('sections.account')");
    expect(EN.settings.sections.account).toBe('Account');
  });

  it('the web view composes the same six sections in the same order', () => {
    const order = [
      'title="Your account"',
      'title="Buying & selling"',
      'title="Notifications"',
      '<SettingsExperienceSection',
      'title="Connected services"',
      'title="Help & legal"',
    ];
    const positions = order.map((needle) => {
      const index = WEB_VIEW.indexOf(needle);
      expect(index, `${needle} is no longer composed by SettingsView`).toBeGreaterThan(-1);
      return index;
    });
    for (let i = 1; i < positions.length; i += 1) {
      expect(positions[i]!, `${order[i]} moved ahead of ${order[i - 1]}`).toBeGreaterThan(positions[i - 1]!);
    }
  });

  it('the web section titles are exactly the native-resolved names', () => {
    for (const section of CONSUMER_SECTIONS) {
      // Experience is composed through its own component; the rest are
      // inline SettingsSection titles on the view.
      const source = section.component === 'SettingsExperienceSection'
        ? read('../components/settings/SettingsExperienceSection.tsx')
        : WEB_VIEW;
      expect(
        source,
        `the web no longer renders the "${section.title}" section title`,
      ).toContain(`title="${section.title}"`);
    }
  });
});

describe('the container contract holds on both clients', () => {
  it('native groups every section on the restyle\'s surface card', () => {
    // 438ef1472's contract: the rows sit on a rounded surface panel — the
    // container the grouping reads as. A revert to a bare flat canvas drops
    // the grouping's boundary and fails here.
    expect(NATIVE_SECTION).toContain('backgroundColor: colors.surface');
    expect(NATIVE_SECTION).toContain('borderRadius: Radius.lg');
    expect(NATIVE_SECTION).toContain("overflow: 'hidden'");
    // The title sits above the card as the group's landmark.
    expect(NATIVE_SECTION).toContain('accessibilityRole="header"');
  });

  it('the web keeps every row inside a titled section container', () => {
    expect(WEB_SECTION).toContain('<section');
    expect(WEB_SECTION).toContain('<h2');
    // Rows are divided inside the container — a row rendered outside a
    // titled section would float on the page ungrouped.
    expect(WEB_SECTION).toContain('divide-y');
  });
});

describe('the destructive actions sit last on both clients', () => {
  it('native composes the account-actions group after every consumer section', () => {
    const helpLegal = NATIVE_SCREEN.indexOf('<SettingsHelpLegalSection');
    const accountActions = NATIVE_SCREEN.indexOf('<SettingsAccountActionsSection');
    expect(accountActions).toBeGreaterThan(helpLegal);
  });

  it('the web renders sign-out and delete after the last section', () => {
    const helpLegal = WEB_VIEW.indexOf('title="Help & legal"');
    const signOut = WEB_VIEW.indexOf('label="Sign out"');
    const deleteAccount = WEB_VIEW.indexOf('<DeleteAccountRow');
    expect(helpLegal).toBeGreaterThan(-1);
    expect(signOut).toBeGreaterThan(helpLegal);
    expect(deleteAccount).toBeGreaterThan(signOut);
  });
});

describe('search grouping mirrors the browsable grouping', () => {
  it('the web search index files every destination under a pinned section', () => {
    const allowed = new Set<string>(CONSUMER_SECTIONS.map((s) => s.title));
    for (const destination of SETTINGS_DESTINATIONS) {
      expect(
        allowed.has(destination.section),
        `web destination "${destination.id}" files under "${destination.section}", outside the grouping`,
      ).toBe(true);
    }
  });

  it('the native search index files every destination under a pinned section', () => {
    // Advanced is the developer-gated section — a real section of the
    // native hierarchy, so its destinations stay filed under it.
    const allowed = new Set([...CONSUMER_SECTIONS.map((s) => s.title), 'Advanced']);
    for (const meta of ROUTE_METADATA) {
      expect(
        allowed.has(meta.section),
        `native route "${meta.key}" files under "${meta.section}", outside the grouping`,
      ).toBe(true);
    }
  });

  it('destinations that exist on both clients file under the same section', () => {
    const nativeByRoute = new Map<string, string>(ROUTE_METADATA.map((meta) => [meta.key, meta.section]));
    const webById = new Map<string, string>(SETTINGS_DESTINATIONS.map((d) => [d.id, d.section]));
    for (const [nativeKey, webId] of SHARED_CONCEPTS) {
      const nativeSection = nativeByRoute.get(nativeKey);
      const webSection = webById.get(webId);
      expect(nativeSection, `native settings index lost ${nativeKey}`).toBeDefined();
      expect(webSection, `web settings index lost ${webId}`).toBeDefined();
      expect(
        webSection,
        `${nativeKey} (${nativeSection}) and ${webId} (${webSection}) file under different sections`,
      ).toBe(nativeSection);
    }
  });
});