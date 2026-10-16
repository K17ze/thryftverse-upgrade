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
    expect(SCREEN).toContain("ts(category.titleKey)");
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
    expect(mapped.length, 'the export category mapping disappeared').toBeGreaterThanOrEqual(13);
    const missing = mapped.filter(({ leaf }) => english[`settings.dataExport.categories.${leaf}`] === undefined);
    expect(missing.map((m) => m.field), `fields with no label: ${missing.map((m) => m.field).join(', ')}`).toEqual([]);
    const mismatched = mapped.filter(({ field, leaf }) => field !== leaf);
    expect(mismatched.map((m) => `${m.field} -> ${m.leaf}`), `field and label names drifted apart: ${mismatched.map((m) => `${m.field} -> ${m.leaf}`).join(', ')}`).toEqual([]);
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
