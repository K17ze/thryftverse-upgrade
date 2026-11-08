import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * User-report reason parity contract.
 *
 * The profile "Report" sheet (components/profile/ProfileSheets.tsx — the
 * sheet layer UserProfileSheets mounts for every public profile) offers a
 * reason list that must match the vocabulary the receiving endpoint
 * validates. Before this pass the sheet hard-coded 6 reasons while
 * POST /users/:userId/report accepted 14 — reporters could not file
 * off_platform, hate_speech, prohibited, scam, misinformation, privacy,
 * impersonation or minor_safety reports at all, and those codes are the ones
 * the safety pipeline severity/SLA logic keys on (same coupling
 * chatReportReasonVocabulary.test.ts measures for chat reports).
 *
 * There is no shared contract package between frontend and backend
 * workspaces, so — like the chat vocabulary test — this file measures the
 * coupling directly across the boundary:
 *   1. every reason the sheet offers must be a reason the route accepts;
 *   2. every reason the route accepts must be offered (no silent subset);
 *   3. every reasonKey must resolve to a real `report.reasons.*` string in
 *      en.json (the sheet renders labels through those keys).
 *
 * Evidence: backend/api/src/routes/users.ts POST /users/:userId/report
 * bodySchema z.enum (the 14-code vocabulary); frontend REPORT_REASONS in
 * ProfileSheets.tsx mirrors that enum order exactly.
 */

const read = (relative: string) =>
  readFileSync(path.resolve(__dirname, '../../../', relative), 'utf8');

const SHEET_SOURCE = read('frontend/src/components/profile/ProfileSheets.tsx');
const USERS_ROUTE = read('backend/api/src/routes/users.ts');
const EN_LOCALE = JSON.parse(read('frontend/src/i18n/locales/en.json')) as {
  report?: { reasons?: Record<string, string> };
};

/** Extract `{ key, reasonKey }` pairs from the REPORT_REASONS const block. */
function sheetReasons(source: string): { key: string; reasonKey: string }[] {
  const start = source.indexOf('const REPORT_REASONS');
  expect(start, 'REPORT_REASONS const not found in ProfileSheets.tsx').toBeGreaterThan(-1);
  const end = source.indexOf('] as const', start);
  expect(end, 'REPORT_REASONS block terminator not found').toBeGreaterThan(start);
  const block = source.slice(start, end);
  const pairs: { key: string; reasonKey: string }[] = [];
  const pattern = /\{\s*key:\s*'([a-z_]+)',\s*reasonKey:\s*'([a-zA-Z]+)'\s*\}/g;
  for (const match of block.matchAll(pattern)) {
    pairs.push({ key: match[1], reasonKey: match[2] });
  }
  return pairs;
}

/**
 * Reason vocabulary of POST /users/:userId/report only. users.ts contains
 * other `reason:` fields (block reason is a free string, review reports use
 * their own schema), so scope the enum scan to the report route body.
 */
function userReportRouteVocabulary(source: string): Set<string> {
  const routeStart = source.indexOf("app.post('/users/:userId/report'");
  expect(routeStart, 'user report route not found in users.ts').toBeGreaterThan(-1);
  // The route handler ends at the next top-level route registration.
  const nextRoute = source.indexOf('\napp.', routeStart + 10);
  const routeSource = source.slice(routeStart, nextRoute > routeStart ? nextRoute : routeStart + 8000);
  const codes = new Set<string>();
  const pattern = /reason:\s*z\.enum\(\[([\s\S]{0,1200}?)\]\)/;
  const match = routeSource.match(pattern);
  expect(match, 'reason z.enum not found inside the user report route').toBeTruthy();
  for (const code of match![1].matchAll(/'([a-z_]+)'/g)) {
    codes.add(code[1]);
  }
  return codes;
}

describe('user report reason vocabulary parity', () => {
  const offered = sheetReasons(SHEET_SOURCE);
  const routeVocabulary = userReportRouteVocabulary(USERS_ROUTE);

  it('offers every reason the report route accepts', () => {
    const offeredKeys = new Set(offered.map((r) => r.key));
    for (const code of routeVocabulary) {
      expect(offeredKeys.has(code), `route accepts '${code}' but the sheet does not offer it`).toBe(true);
    }
  });

  it('offers no reason the report route rejects', () => {
    for (const { key } of offered) {
      expect(routeVocabulary.has(key), `sheet offers '${key}' which the route rejects`).toBe(true);
    }
  });

  it('keeps the full 14-code moderation vocabulary reachable', () => {
    // The pipeline severity/SLA classes key on these codes; a regression that
    // trims the picker silently downgrades reportable abuse categories.
    expect(offered.length).toBe(14);
    expect(routeVocabulary.size).toBe(14);
  });

  it('maps every offered reason to an existing report.reasons.* locale string', () => {
    const reasonStrings = EN_LOCALE.report?.reasons ?? {};
    for (const { key, reasonKey } of offered) {
      expect(
        reasonStrings[reasonKey],
        `report.reasons.${reasonKey} missing for sheet reason '${key}'`,
      ).toBeTruthy();
    }
  });
});
