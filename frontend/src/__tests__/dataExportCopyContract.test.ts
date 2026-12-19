/**
 * The "Download my data" journey is Settings → Data & Privacy → Download my data. It calls
 * POST /users/me/export/async, polls GET /users/me/export/:id, and shows ready / expired / failed /
 * still-processing states honestly. The engineering was real; the copy was not. Every string on the
 * screen was reached as ts('dataExport.…') while no catalogue contained a single dataExport key, so
 * i18next returned the key itself — a person waiting for their GDPR export was reading
 * "dataExport.processingStaleSubtitle" on screen. The service behind it carried the category names as
 * hard-coded English strings, and one count-bearing sentence was a template literal.
 *
 * This test keeps the fix in place:
 *   - every translation key this screen asks for is one the app can actually resolve;
 *   - the export categories are named by the service and worded by the catalogues, never the reverse;
 *   - every field the export summary can report has a label the app can render;
 *   - the record count is a plural sentence, so "1 records" cannot come back.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { DATA_EXPORT_GROUPS } from '../lib/dataExportGroups';
import { summarizeExportCategories, cappedExportCategories } from '../services/accountApi';

const SRC = path.resolve(__dirname, '..');
const SCREEN = readFileSync(path.join(SRC, 'screens/DataExportScreen.tsx'), 'utf8');
const API = readFileSync(path.join(SRC, 'services/accountApi.ts'), 'utf8');

const localeDoc = (locale: string) => JSON.parse(readFileSync(path.join(SRC, `i18n/locales/${locale}.json`), 'utf8')) as Record<string, unknown>;

const flatten = (node: unknown, prefix = ''): Record<string, string> => {
  if (typeof node === 'string') return { [prefix]: node };
  if (!node || typeof node !== 'object') return {};
  return Object.entries(node as Record<string, unknown>).reduce<Record<string, string>>((all, [key, value]) => ({
    ...all,
    ...flatten(value, prefix ? `${prefix}.${key}` : key),
  }), {});
};

const english = flatten(localeDoc('en'));

/** Every translation call in the screen file, with the namespace prefix it asked for. */
const callsIn = (source: string) =>
  [...source.matchAll(/\bts\(\s*'([a-zA-Z0-9_.]+)'/g)].map((match) => match[1]);

describe('the data export screen asks only for copy that exists', () => {
  const calls = callsIn(SCREEN);

  it('asks for a substantial amount of copy, which is what a flow with six states needs', () => {
    expect(calls.length).toBeGreaterThanOrEqual(35);
  });

  it('has no call that resolves to nothing', () => {
    const unresolvable = calls.filter((key) => {
      const namespaced = key.includes(':');
      if (namespaced) {
        const [namespace, leaf] = key.split(':');
        return english[`${namespace}.${leaf}`] === undefined;
      }
      // The screen opens its translation hook on the settings namespace, so bare keys live there.
      if (english[`settings.${key}`] !== undefined) return false;
      // A count-bearing sentence is written as _one / _other; asking for the base is correct.
      return !Object.keys(english).some((existing) => existing.startsWith(`settings.${key}_`));
    });
    expect([...new Set(unresolvable)], `keys with no copy: ${unresolvable.join(', ')}`).toEqual([]);
  });

  it('no longer keeps its own copy for the categories it lists', () => {
    expect(SCREEN, 'the category list should carry catalogue keys, not English strings').not.toMatch(/label:\s*'/);
    expect(SCREEN, 'the category list should carry catalogue keys, not English strings').not.toMatch(/description:\s*'/);
    expect(SCREEN).toContain('titleKey');
    expect(SCREEN).toContain("ts(group.titleKey)");
  });

  it('reuses the shared words for Done and Retry instead of inventing its own', () => {
    expect(SCREEN).toContain("ts('common:buttons.done')");
    expect(SCREEN).toContain("ts('common:buttons.retry')");
    expect(SCREEN).not.toMatch(/ts\('dataExport\.done'\)/);
    expect(SCREEN).not.toMatch(/ts\('dataExport\.tryAgain'\)/);
  });
});

describe('the export service names fields and leaves the wording to the catalogues', () => {
  it('carries no display strings for the categories it reports', () => {
    expect(API, 'a data-access module should not own copy').not.toMatch(/label:\s*'/);
    expect(API).toContain('labelKey');
  });

  it('has a renderable label for every category field it can report', () => {
    const mapped = [...API.matchAll(/\{ key: '([a-zA-Z]+)', labelKey: 'dataExport\.categories\.([a-zA-Z]+)' \}/g)]
      .map((match) => ({ field: match[1], leaf: match[2] }));
    expect(mapped.length, 'the export category mapping disappeared').toBeGreaterThanOrEqual(27);
    const missing = mapped.filter(({ leaf }) => english[`settings.dataExport.categories.${leaf}`] === undefined);
    expect(missing.map((m) => m.field), `fields with no label: ${missing.map((m) => m.field).join(', ')}`).toEqual([]);
    const mismatched = mapped.filter(({ field, leaf }) => field !== leaf);
    expect(mismatched.map((m) => `${m.field} -> ${m.leaf}`), `field and label names drifted apart: ${mismatched.map((m) => `${m.field} -> ${m.leaf}`).join(', ')}`).toEqual([]);
  });

  it('names exactly the categories the export worker actually gathers', () => {
    // Read across the boundary on purpose: there is no shared contract package between backend/api and
    // frontend, so the only instrument that can catch the two lists drifting apart is one that reads
    // both. The worker's ExportRow is its declaration of what an export contains.
    const worker = readFileSync(
      path.resolve(__dirname, '../../../backend/api/src/workers/handlers/dsarExportHandler.ts'),
      'utf8',
    );
    const rowBlock = worker.match(/interface ExportRow \{([\s\S]*?)\n\}/);
    expect(rowBlock, 'the export worker no longer declares a readable row shape').not.toBeNull();
    const gathered = [...rowBlock![1].matchAll(/^\s{2}([a-zA-Z]+):/gm)].map((match) => match[1]);
    expect(gathered.length).toBeGreaterThanOrEqual(27);

    const clientFields = new Set([...API.matchAll(/\{ key: '([a-zA-Z]+)', labelKey:/g)].map((match) => match[1]));
    const unlabelled = gathered.filter((field) => !clientFields.has(field));
    expect(
      unlabelled,
      `the export contains these categories and the app has no label for them: ${unlabelled.join(', ')}`,
    ).toEqual([]);

    const invented = [...clientFields].filter((field) => !gathered.includes(field));
    expect(
      invented,
      `the app describes categories this export does not gather: ${invented.join(', ')}`,
    ).toEqual([]);
  });

  it('summarises with a copy key rather than a sentence built in code', () => {
    expect(API).not.toMatch(/records across/);
    expect(SCREEN).not.toMatch(/records across \$\{/);
  });
});

describe('the record count is a plural sentence', () => {
  it('the screen asks for it with a count', () => {
    expect(SCREEN).toContain("ts('dataExport.instantSummaryRecords', { count:");
  });

  it('English has the form for one and the form for everything else', () => {
    const one = english['settings.dataExport.instantSummaryRecords_one'];
    const other = english['settings.dataExport.instantSummaryRecords_other'];
    expect(typeof one).toBe('string');
    expect(typeof other).toBe('string');
    expect(one).not.toBe(other);
    expect(one).toContain('{{count}} record ');
    expect(other).toContain('{{count}} records');
  });
});

/**
 * The export is a bounded slice: most categories carry a LIMIT the server
 * applies and discloses in the payload's `rowLimits`. A summary that printed
 * "1,000 interactions" without the bound let a capped copy read as the whole
 * picture (Art. 15(3)) — the user was told an export existed without being
 * told it was capped. The caps are the server's to state; this side reads
 * them off the response and says so exactly when a category sits at one.
 */
describe('the export summary states the bound when a category sits at it', () => {
  const disclosedCaps = {
    note: 'Each category listed here includes at most this many of its most recent rows.',
    interactions: 1000,
    orders: 1000,
  };

  it('lists a category whose count reached the disclosed cap', () => {
    const capped = cappedExportCategories(
      [
        { key: 'interactions', labelKey: 'dataExport.categories.interactions', count: 1000 },
        { key: 'orders', labelKey: 'dataExport.categories.orders', count: 250 },
      ],
      disclosedCaps,
    );
    expect(capped.map((category) => category.key)).toEqual(['interactions']);
  });

  it('lists nothing when no category reached its cap', () => {
    const categories = [
      { key: 'orders', labelKey: 'dataExport.categories.orders', count: 3 },
      { key: 'addresses', labelKey: 'dataExport.categories.addresses', count: 2 },
    ];
    expect(cappedExportCategories(categories, disclosedCaps)).toEqual([]);
  });

  it('lists nothing when the server disclosed no caps — no claim without a row', () => {
    const categories = [{ key: 'orders', labelKey: 'dataExport.categories.orders', count: 5000 }];
    expect(cappedExportCategories(categories, null)).toEqual([]);
    expect(cappedExportCategories(categories, undefined)).toEqual([]);
  });

  it('treats a category the caps do not name as complete, and never reads the note as a cap', () => {
    // sessions is uncapped; `note` is prose, not a category. Neither may be
    // reported as bounded, however large the count.
    const capped = cappedExportCategories(
      [
        { key: 'sessions', labelKey: 'dataExport.categories.sessions', count: 99999 },
        { key: 'note', labelKey: 'dataExport.categories.sessions', count: 99999 },
      ],
      disclosedCaps,
    );
    expect(capped).toEqual([]);
  });

  it('the service carries the server disclosure instead of dropping it', () => {
    expect(API, 'the response type or mapping no longer carries rowLimits').toContain('rowLimits');
    expect(API).toContain('cappedExportCategories');
  });

  it('the screen states the bound against the response, not against a number it owns', () => {
    expect(SCREEN).toContain('cappedExportCategories');
    expect(SCREEN).toContain('instantResult?.rowLimits');
    expect(SCREEN).toContain("ts('dataExport.rowLimitsNote')");
  });

  it('the caps copy is a real sentence, not a key standing in for one', () => {
    const value = english['settings.dataExport.rowLimitsNote'];
    expect(typeof value, 'settings.dataExport.rowLimitsNote is missing from the catalogues').toBe('string');
    expect(value.trim().length, 'the caps note is empty').toBeGreaterThan(20);
    expect(value, 'the caps note renders the key name itself').not.toBe('rowLimitsNote');
  });
});

describe('the copy is present in the primary language with the states the flow can reach', () => {
  const required = [
    'settings.dataExport.title',
    'settings.dataExport.includedTitle',
    'settings.dataExport.includedDescription',
    'settings.dataExport.requestExport',
    'settings.dataExport.processingTitle',
    'settings.dataExport.processingSubtitle',
    'settings.dataExport.processingStaleSubtitle',
    'settings.dataExport.stillProcessingTitle',
    'settings.dataExport.stillProcessingBody',
    'settings.dataExport.checkStatus',
    'settings.dataExport.requestSummaryTitle',
    'settings.dataExport.requestIdLabel',
    'settings.dataExport.readyTitle',
    'settings.dataExport.readyBody',
    'settings.dataExport.readyExpires',
    'settings.dataExport.expiredTitle',
    'settings.dataExport.expiredBody',
    'settings.dataExport.failedTitle',
    'settings.dataExport.failedBody',
    'settings.dataExport.requestFailed',
    'settings.dataExport.statusCheckFailed',
    'settings.dataExport.linkUnavailable',
    'settings.dataExport.saveFailed',
    'settings.dataExport.signInRequired',
    'settings.dataExport.shareTitle',
    'settings.dataExport.openLink',
    'settings.dataExport.openingLink',
    'settings.dataExport.openLinkA11y',
    'settings.dataExport.requestNew',
    'settings.dataExport.downloadJson',
    'settings.dataExport.instantExport',
    'settings.dataExport.instantExportA11y',
    'settings.dataExport.instantGenerating',
    'settings.dataExport.instantSummaryTitle',
  ];

  it.each(required)('%s is real copy, not a key standing in for a sentence', (key) => {
    const value = english[key];
    expect(typeof value, `${key} is missing from the catalogues`).toBe('string');
    expect(value.trim().length, `${key} is empty`).toBeGreaterThan(3);
    expect(value, `${key} renders the key name itself`).not.toBe(key.split('.').pop());
  });

  it('never offers the expired link as though it still worked', () => {
    // The screen's own contract: an expired or missing URL is never shown as ready.
    expect(SCREEN).toContain("ts('dataExport.expiredTitle')");
    expect(SCREEN).toContain("ts('dataExport.expiredBody')");
    expect(SCREEN).not.toMatch(/downloadUrl[\s\S]{0,120}flow === 'expired'[\s\S]{0,80}readyTitle/);
  });
});

/**
 * The screen tells a person their data falls into eight groups. The server produces twenty-seven
 * categories. This is the test that keeps those two statements compatible: every category belongs to
 * exactly one group, every group says something with real copy, and nothing is left in the old list.
 */
describe('the client counts records the way the server counts them', () => {
  it('an array counts by length, a present record counts as one, metadata is not data', () => {
    const rows = summarizeExportCategories({
      addresses: [{ id: 'a' }, { id: 'b' }],
      orders: [],
      listings: [{ id: 'l1' }, { id: 'l2' }, { id: 'l3' }],
      user: { id: 'u1', username: 'thryft' },
      complianceProfile: { kycStatus: 'verified' },
      notificationPreferences: null,
      emailPreferences: undefined,
      exportedAt: '2026-10-16T17:00:00.000Z',
    });

    const byKey = new Map(rows.map((row) => [row.key, row.count]));
    expect(byKey.get('addresses')).toBe(2);
    expect(byKey.get('orders')).toBe(0);
    expect(byKey.get('listings')).toBe(3);
    expect(byKey.get('user')).toBe(1);
    expect(byKey.get('complianceProfile')).toBe(1);
    expect(byKey.get('notificationPreferences')).toBe(0);
    expect(byKey.get('emailPreferences')).toBe(0);

    const total = rows.reduce((sum, row) => sum + row.count, 0);
    expect(total).toBe(7);
  });

  it('the total the screen prints is the sum of the rows it prints', () => {
    const normalised = API.replace(/\s+/g, ' ');
    expect(
      normalised.includes('return summarizeExportCategories(payload).reduce((total, category) => total + category.count, 0);'),
      'estimatedRecords is calculated by a different walk of the payload than the rows under it',
    ).toBe(true);
  });

  it('every row it can draw has a label it can render', () => {
    const rows = summarizeExportCategories({ addresses: [{ id: 'a' }] });
    const unlabelled = rows.filter((row) => english[`settings.${row.labelKey}`] === undefined);
    expect(unlabelled.map((row) => row.key), `rows with no label: ${unlabelled.map((row) => row.key).join(', ')}`).toEqual([]);
  });
});

describe('the eight groups the export screen describes cover the whole export', () => {
  const clientCategories = [...API.matchAll(/\{ key: '([a-zA-Z]+)', labelKey:/g)].map((match) => match[1]);

  it('groups are a small enough number to read on a phone', () => {
    expect(DATA_EXPORT_GROUPS.length).toBeGreaterThanOrEqual(8);
    expect(DATA_EXPORT_GROUPS.length).toBeLessThanOrEqual(10);
  });

  it('every category the app can report is in exactly one group', () => {
    const claimed = DATA_EXPORT_GROUPS.flatMap((group) => group.categories);
    const duplicates = claimed.filter((category, index) => claimed.indexOf(category) !== index);
    expect(duplicates, `categories claimed by more than one group: ${[...new Set(duplicates)].join(', ')}`).toEqual([]);

    const ungroupped = clientCategories.filter((category) => !claimed.includes(category));
    expect(ungroupped, `categories the export can report that no group mentions: ${ungroupped.join(', ')}`).toEqual([]);

    const invented = claimed.filter((category) => !clientCategories.includes(category));
    expect(invented, `groups describe categories this app does not export: ${invented.join(', ')}`).toEqual([]);
  });

  it.each(DATA_EXPORT_GROUPS.map((group) => [group.key, group] as const))('%s is described in words, not just named', (_key, group) => {
    const title = english[`settings.${group.titleKey}`];
    const detail = english[`settings.${group.detailKey}`];
    expect(typeof title, `${group.titleKey} has no copy`).toBe('string');
    expect(typeof detail, `${group.detailKey} has no copy`).toBe('string');
    expect(detail.trim().length, `${group.detailKey} does not explain what is in the group`).toBeGreaterThan(20);
    expect(typeof group.icon, `${group.key} has no icon`).toBe('string');
  });

  it('the screen renders the groups and not the older shorter list', () => {
    expect(SCREEN).toContain('DATA_EXPORT_GROUPS');
    expect(SCREEN).not.toMatch(/dataExport\.includes\./);
    expect(SCREEN).not.toMatch(/DATA_CATEGORIES/);
    expect(Object.keys(english).some((key) => key.startsWith('settings.dataExport.includes.'))).toBe(false);
  });

  it('says so plainly when an export genuinely found nothing', () => {
    expect(typeof english['settings.dataExport.emptyTitle']).toBe('string');
    expect(typeof english['settings.dataExport.emptyBody']).toBe('string');
    expect(SCREEN).toContain("ts('dataExport.emptyTitle')");
    expect(SCREEN).toContain("ts('dataExport.emptyBody')");
  });
});
