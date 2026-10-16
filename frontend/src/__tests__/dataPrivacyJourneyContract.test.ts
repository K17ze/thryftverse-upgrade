import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The privacy journey's entry screen.
 *
 * Two kinds of failure are tested here, and they are different kinds.
 *
 * The first is the one every screen has: copy the app asks for and cannot resolve. That is checked by
 * resolving every key the screen names against the English catalogue.
 *
 * The second is the one this screen actually had: copy that resolved fine and was still false. Its
 * retention paragraph said data is "removed within 30 days" and that tax records are kept "for 7 years",
 * while backend/api/src/db/migrations/175_retention_policy.sql seeds rules from 1 day to 730 days with a
 * legal basis for each, and backend/api/src/lib/countryCapabilities.ts gives different commerce-retention
 * windows per jurisdiction. A gate that only checks whether a string exists cannot see that. These
 * assertions exist because a privacy screen is read as a statement of fact.
 */

const read = (...segments: string[]) => readFileSync(path.resolve(__dirname, ...segments), 'utf8');

const SCREEN = read('../screens/DataPrivacyScreen.tsx');
/**
 * The screen without its comments. What a screen *says* lives in its strings; what it *explains about
 * itself* lives in its comments, and a comment that names an old claim it replaced is good writing, not a
 * regression. Assertions about invented copy and literal strings run against this view.
 */
const SCREEN_CODE = SCREEN.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const RETENTION_SERVICE = read('../services/retentionApi.ts');
const MIGRATION = read('../../../backend/api/src/db/migrations/175_retention_policy.sql');
const CONSENTS_MIGRATION = read('../../../backend/api/src/db/migrations/232_user_privacy_consents.sql');
const ANALYTICS_MIGRATION = read('../../../backend/api/src/db/migrations/140_analytics_events.sql');
const english = JSON.parse(read('../i18n/locales/en.json'));

const flat = (node: unknown, prefix = ''): Record<string, string> =>
  Object.entries(node as Record<string, unknown>).reduce<Record<string, string>>((acc, [key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') acc[full] = value;
    else if (value && typeof value === 'object') Object.assign(acc, flat(value, full));
    return acc;
  }, {});

const catalog = flat(english);

describe('the privacy entry screen asks only for copy that exists', () => {
  const calls = [...SCREEN_CODE.matchAll(/\bts\(\s*([`'"])([a-zA-Z0-9_.:{}$`]+)\1/g)].map((match) => match[2]);

  it('names enough copy for the screen it renders', () => {
    expect(calls.length, 'the screen has stopped asking the catalogues for its wording').toBeGreaterThanOrEqual(30);
  });

  it('every key it asks for resolves', () => {
    const resolvesToCopy = (candidate: string) =>
      catalog[candidate] !== undefined || Object.keys(catalog).some((key) => key.startsWith(`${candidate}_`));

    const missing = calls.filter((key) => {
      if (key.includes('${')) return false;
      const candidates = key.startsWith('common:') ? [key.replace(':', '.'), `settings.${key}`] : [`settings.${key}`];
      return !candidates.some(resolvesToCopy);
    });
    expect(missing, `keys with no copy: ${missing.join(', ')}`).toEqual([]);
  });

  it('keeps its wording out of the component', () => {
    expect(SCREEN_CODE).not.toMatch(/title\s*=\s*["']/);
    expect(SCREEN_CODE).not.toMatch(/subtitle\s*=\s*["'][^"']/);
    expect(SCREEN_CODE).not.toMatch(/description\s*=\s*["'][^"']/);
  });

  it('explains what each control does instead of naming it', () => {
    const controls = ['ads', 'analytics', 'recommendations', 'sharing'];
    for (const control of controls) {
      const detail = catalog[`settings.dataPrivacy.${control}Detail`];
      expect(typeof detail, `${control} has no explanation of what it does`).toBe('string');
      expect(detail.trim().length, `${control} has an empty explanation`).toBeGreaterThan(30);
    }
  });

  it('describes the controls the backend actually stores, and only those', () => {
    const stored = [...CONSENTS_MIGRATION.matchAll(/^  (personalised_ads|recommendation_personalisation|partner_sharing|analytics_opt_out) BOOLEAN/gm)]
      .map((match) => match[1]);
    expect(stored.length, 'the consent table no longer reads as the four controls the screen offers').toBe(4);

    const offered = [...SCREEN.matchAll(/set(PersonalizedAds|AnalyticsOptOut|RecommendationPersonalization|ThirdPartySharing)/g)]
      .map((match) => match[1]);
    expect([...new Set(offered)].sort(), 'the screen offers a control the backend does not store').toEqual([
      'AnalyticsOptOut',
      'PersonalizedAds',
      'RecommendationPersonalization',
      'ThirdPartySharing',
    ]);
  });

  it('does not claim usage data is anonymous when the schema attributes it to an account', () => {
    expect(ANALYTICS_MIGRATION).toMatch(/actor_user_id\s+TEXT/);
    expect(SCREEN_CODE).not.toMatch(/anonymous/i);
    const analyticsDetail = catalog['settings.dataPrivacy.analyticsDetail'];
    expect(analyticsDetail, 'the analytics control must say what the records are attributed to').toMatch(/attributed to your account/);
  });
});

/**
 * The part that was wrong before, kept wrong-proof.
 */
describe('retention is stated as the schedule, not as prose the screen wrote', () => {
  it('the invented retention numbers are gone from the screen', () => {
    expect(SCREEN_CODE).not.toMatch(/7 years|30 days|90 days|within 30 days/i);
    expect(SCREEN_CODE).not.toMatch(/removed within/i);
    expect(SCREEN_CODE).not.toMatch(/open dispute plus/i);
  });

  it('the schedule is read from the server, in one place, by name', () => {
    expect(RETENTION_SERVICE).toContain("'/users/me/data-retention'");
    expect(SCREEN).toContain('fetchDataRetentionSchedule');
    expect(SCREEN).not.toMatch(/ttlDays:\s*\d/);
    expect(SCREEN).not.toMatch(/days\s*:\s*\d/);
  });

  it('says when it could not read the schedule instead of falling back to a paragraph', () => {
    expect(catalog['settings.dataRetention.errorTitle']).toBeDefined();
    expect(catalog['settings.dataRetention.errorBody']).toBeDefined();
    expect(SCREEN).toContain("ts('dataRetention.errorTitle')");
    expect(SCREEN).toContain("ts('dataRetention.errorBody')");
    expect(SCREEN).toContain("ts('common:buttons.retry')");
    expect(SCREEN).toContain('dataRetention.loadingTitle');
  });

  it('labels every data class the backend seeds, and invents none', () => {
    const seeded = [...MIGRATION.matchAll(/^\s*\('[a-z_]+', '([a-z_]+)'/gm)].map((match) => match[1]);
    expect(seeded.length, 'the retention registry no longer reads as a seeded policy set').toBeGreaterThanOrEqual(9);

    const unlabelled = seeded.filter(
      (dataClass) =>
        catalog[`settings.dataRetention.classes.${dataClass}.title`] === undefined ||
        catalog[`settings.dataRetention.classes.${dataClass}.detail`] === undefined,
    );
    expect(unlabelled, `rules the app enforces and cannot name: ${unlabelled.join(', ')}`).toEqual([]);

    const labelled = Object.keys(english.settings?.dataRetention?.classes ?? {});
    const invented = labelled.filter((dataClass) => !seeded.includes(dataClass));
    expect(invented, `the app describes retention for data the registry has no rule for: ${invented.join(', ')}`).toEqual([]);
  });

  it('shows a rule it has no name for rather than hiding it', () => {
    expect(typeof catalog['settings.dataRetention.unnamedTitle']).toBe('string');
    expect(catalog['settings.dataRetention.unnamedDetail']).toContain('{{name}}');
    expect(SCREEN).toContain("ts('dataRetention.unnamedTitle')");
    expect(SCREEN).toContain('defaultValue');
  });

  it('reports a rule whose period the app cannot act on', () => {
    expect(typeof catalog['settings.dataRetention.invalidTitle']).toBe('string');
    expect(SCREEN).toContain("ts('dataRetention.invalidTitle')");
  });

  it('states each period in words the app did not assemble itself', () => {
    const anonymise = catalog['settings.dataRetention.keptThenAnonymised_other'];
    const del = catalog['settings.dataRetention.keptThenDeleted_other'];
    expect(anonymise).toContain('{{count}} days');
    expect(del).toContain('{{count}} days');
    expect(anonymise).toContain('anonymised');
    expect(del).toContain('deleted');
    expect(catalog['settings.dataRetention.keptThenAnonymised_one']).toContain('{{count}} day,');
    expect(anonymise).not.toContain('730');
    expect(del).not.toContain('365');
  });

  it('does not hide the backup clock, which the sweep does not cover', () => {
    expect(typeof catalog['settings.dataRetention.backupTitle']).toBe('string');
    expect(catalog['settings.dataRetention.backupDetail_other']).toContain('{{count}} days');
    expect(catalog['settings.dataRetention.backupDetail_other']).toMatch(/until that copy expires/);
    expect(SCREEN).toContain('dataRetention.backupDetail');
  });

  it('says plainly when nothing is configured to expire', () => {
    expect(typeof catalog['settings.dataRetention.emptyTitle']).toBe('string');
    expect(SCREEN).toContain("ts('dataRetention.emptyTitle')");
  });
});

describe('the privacy journey describes a person’s data once', () => {
  it('the screen no longer keeps its own shorter list of categories', () => {
    expect(SCREEN).not.toMatch(/DATA_CATEGORIES/);
    expect(SCREEN).toContain('DATA_EXPORT_GROUPS');
    expect(SCREEN).toContain("from '../lib/dataExportGroups'");
  });

  it('reuses the words the rest of settings already uses instead of writing new ones', () => {
    expect(SCREEN).toContain("ts('rows.deleteAccount')");
    expect(SCREEN).toContain("ts('rows.privacyPolicy')");
    expect(SCREEN).toContain("ts('rows.termsOfService')");
    expect(SCREEN).toContain("ts('toast.unableOpenLink')");
    expect(SCREEN).not.toMatch(/show\(\s*'Unable to open link'/);
  });

  it('points at the real flows rather than describing them here', () => {
    expect(SCREEN).toContain("navigation.navigate('DataExport')");
    expect(SCREEN).toContain("navigation.navigate('DeleteAccount')");
  });
});
