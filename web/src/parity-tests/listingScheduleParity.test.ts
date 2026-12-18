/**
 * listingScheduleParity.test.ts — Item D: the schedule/reschedule verbs
 * (native commit fc5124ae4 — scheduleListingOnApi + the shared
 * ScheduleListingSheet + the Reschedule verbs + scheduledAt emission +
 * 'Goes live' row labels). Before this wave the web listings service had
 * unschedule only — no POST /schedule client at all, so a queued listing
 * could not be rescheduled without unschedule-then-recreate.
 *
 * Pinned here:
 *   1. The option grammar is the native one: Tonight 8pm (only while 8pm
 *      is ahead), Tomorrow 10am, dated 10am slots to the 21-day cap —
 *      and "Immediately" is deliberately absent (the API requires a
 *      future instant; the activation sweep owns going live now).
 *   2. The cap is measured against the INSTANT, not the day index.
 *   3. The client posts { scheduledAt } and trusts the server's committed
 *      instant + activation verdict over the request's.
 *   4. scheduledAt rides the wire contract: the owner-listings endpoint
 *      emits it, both web mappers carry it, the Listing contract holds it.
 *   5. The verbs are placement-parity: scheduled rows only, on the manage
 *      surface and the inventory row; the picker preselects by INSTANT,
 *      not by label; the rows state "Goes live …" from the row's own slot.
 *   6. The acceptance: scheduling updates scheduledAt and the surface
 *      reflects it through the shelf re-read.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
  ApiRequestError: class ApiRequestError extends Error {},
}));

import { scheduleListing } from '@/lib/api/services/listings';
import {
  buildScheduleOptions,
  formatScheduleInstant,
  SCHEDULE_MAX_DAYS_AHEAD,
} from '@/lib/utils/listingSchedule';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const NATIVE_API = read('../../../frontend/src/services/listingsApi.ts');
const NATIVE_SHEET = read('../../../frontend/src/components/listing/ScheduleListingSheet.tsx');
const NATIVE_MANAGE = read('../../../frontend/src/screens/ManageListingScreen.tsx');
const NATIVE_INVENTORY = read('../../../frontend/src/hooks/inventory/useInventoryActions.ts');
const NATIVE_ROW = read('../../../frontend/src/components/inventory/InventoryRow.tsx');
const BACKEND_ROUTE = read('../../../backend/api/src/routes/listingLifecycle.ts');
const BACKEND_INDEX = read('../../../backend/api/src/index.ts');
const WEB_SERVICE = read('../lib/api/services/listings.ts');
const WEB_MODEL = read('../lib/utils/listingSchedule.ts');
const WEB_SHEET = read('../components/seller/ListingScheduleSheet.tsx');
const WEB_MANAGE_PAGE = read('../app/seller-hub/listings/[id]/page.tsx');
const WEB_MANAGE_MENU = read('../components/seller/detail/ListingManageActionMenu.tsx');
const WEB_LIST_PAGE = read('../app/seller-hub/listings/page.tsx');
const WEB_TABLE = read('../components/seller/ListingManagementTable.tsx');
const WEB_ROW = read('../components/seller/table/ListingManagementRow.tsx');
const WEB_WORKFLOW = read('../components/seller/listings/useSellerListingsWorkflow.ts');
const WEB_MAPPER = read('../lib/api/mappers.ts');
const WEB_CONTRACT = read('../lib/contracts/domain.ts');

/** A fixed "now" — 2026-12-18T09:30:00Z (a morning: Tonight exists). */
const NOW = Date.UTC(2026, 11, 18, 9, 30);

describe('the option grammar is the native grammar', () => {
  it('Tonight exists before 8pm and disappears after it', () => {
    const morning = buildScheduleOptions(
      { tonight: 'Tonight', tomorrow: 'Tomorrow' },
      NOW,
    );
    expect(morning[0]!.label).toBe('Tonight');
    // 8pm same day — constructed with the module's own local-time
    // semantics so the assertion holds in any runner timezone.
    const expectedTonight = new Date(NOW);
    expectedTonight.setHours(20, 0, 0, 0);
    expect(Date.parse(morning[0]!.iso)).toBe(expectedTonight.getTime());

    // After 8pm (the reader's own 8pm — local semantics, so the
    // assertion holds in any runner timezone) the label would promise an
    // instant already gone.
    const eveningNow = new Date(NOW);
    eveningNow.setHours(21, 0, 0, 0);
    const evening = buildScheduleOptions(
      { tonight: 'Tonight', tomorrow: 'Tomorrow' },
      eveningNow.getTime(),
    );
    expect(evening.some((o) => o.label === 'Tonight')).toBe(false);
    expect(evening[0]!.label).toBe('Tomorrow');
  });

  it('Tomorrow is 10am and the dated slots run to the 21-day cap', () => {
    const options = buildScheduleOptions(
      { tonight: 'Tonight', tomorrow: 'Tomorrow' },
      NOW,
    );
    const tomorrow = options.find((o) => o.label === 'Tomorrow')!;
    const expectedTomorrow = new Date(NOW);
    expectedTomorrow.setDate(expectedTomorrow.getDate() + 1);
    expectedTomorrow.setHours(10, 0, 0, 0);
    expect(Date.parse(tomorrow.iso)).toBe(expectedTomorrow.getTime());
    // Days 2..21 at 10am, each within the cap.
    const dated = options.filter((o) => o.label !== 'Tonight' && o.label !== 'Tomorrow');
    expect(dated.length).toBe(SCHEDULE_MAX_DAYS_AHEAD - 2);
    for (const option of dated) {
      const ts = Date.parse(option.iso);
      expect(ts).toBeGreaterThan(NOW);
      expect(ts).toBeLessThanOrEqual(NOW + SCHEDULE_MAX_DAYS_AHEAD * 86_400_000);
      // The slots are built at the reader's 10am — reading the hour back
      // in the runner's own zone returns 10 everywhere.
      expect(new Date(ts).getHours()).toBe(10);
    }
  });

  it('the cap is measured against the instant, not the day index', () => {
    // Late in the day, the 21st day's 10am slot is already past the cap.
    const lateNow = Date.UTC(2026, 11, 18, 23, 30);
    const options = buildScheduleOptions(
      { tonight: 'Tonight', tomorrow: 'Tomorrow' },
      lateNow,
    );
    const last = options[options.length - 1]!;
    expect(Date.parse(last.iso)).toBeLessThanOrEqual(
      lateNow + SCHEDULE_MAX_DAYS_AHEAD * 86_400_000,
    );
  });

  it('"Immediately" is absent — every option is a future instant', () => {
    for (const now of [NOW, Date.UTC(2026, 11, 18, 21, 0), Date.UTC(2026, 11, 18, 23, 30)]) {
      const options = buildScheduleOptions(
        { tonight: 'Tonight', tomorrow: 'Tomorrow' },
        now,
      );
      expect(options.every((o) => o.iso !== '')).toBe(true);
      expect(options.every((o) => Date.parse(o.iso) > now)).toBe(true);
    }
  });

  it('the malformed instant formats as nothing, never a guess', () => {
    expect(formatScheduleInstant('not-a-date')).toBe('');
    expect(formatScheduleInstant('')).toBe('');
  });
});

describe('the client posts the upsert and trusts the server', () => {
  it('POST /listings/:id/schedule carries { scheduledAt }', async () => {
    transport.fetchJson.mockResolvedValueOnce({
      ok: true,
      listingId: 'l1',
      status: 'scheduled',
      scheduledAt: '2026-12-19T10:00:00.000Z',
      activationReady: true,
    });
    const result = await scheduleListing('l1', '2026-12-19T10:00:00.000Z');
    const [url, init] = transport.fetchJson.mock.calls[0] as unknown as [
      string,
      { method: string; body: string },
    ];
    expect(url).toBe('/listings/l1/schedule');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ scheduledAt: '2026-12-19T10:00:00.000Z' });
    // The committed instant + activation verdict ride back.
    expect(result.scheduledAt).toBe('2026-12-19T10:00:00.000Z');
    expect(result.activationReady).toBe(true);
  });

  it('the not-publishable verdict surfaces what is missing', async () => {
    transport.fetchJson.mockResolvedValueOnce({
      ok: true,
      listingId: 'l1',
      status: 'scheduled',
      scheduledAt: '2026-12-19T10:00:00.000Z',
      activationReady: false,
      missingRequired: ['photos', 'price'],
    });
    const result = await scheduleListing('l1', '2026-12-19T10:00:00.000Z');
    expect(result.activationReady).toBe(false);
    expect(result.missingRequired).toEqual(['photos', 'price']);
  });
});

describe('scheduledAt rides the wire contract', () => {
  it('the backend owner-listings endpoint emits it; the route is the upsert', () => {
    expect(BACKEND_INDEX).toMatch(/scheduledAt: row\.scheduled_at \?\? null/);
    expect(BACKEND_ROUTE).toMatch(/'\/listings\/:listingId\/schedule'/);
    expect(BACKEND_ROUTE).toMatch(/LISTING_NOT_SCHEDULABLE/);
    expect(BACKEND_ROUTE).toMatch(/validateScheduledAt/);
    // The upsert semantics — a scheduled row moves its slot.
    expect(BACKEND_ROUTE).toMatch(/draft', 'scheduled'\]\.includes\(source\.status\)/);
  });

  it('both web mappers and the Listing contract carry the field', () => {
    expect(WEB_MAPPER).toMatch(/scheduledAt\?: string \| null/);
    // Both mapping branches carry it — the display-ready mapper (row) and
    // the draft-fallback branch of the inventory mapper (raw).
    expect(WEB_MAPPER.match(/scheduledAt: nonBlank\((row|raw)\.scheduledAt\) \?\? null/g)).toHaveLength(2);
    expect(WEB_CONTRACT).toMatch(/scheduledAt\?: string \| null/);
  });

  it('the native contract this mirrors declares the same field', () => {
    expect(NATIVE_API).toMatch(/scheduledAt\?: string \| null/);
    expect(NATIVE_API).toMatch(/export async function scheduleListingOnApi/);
    // The native row states the go-live from the row's own slot.
    expect(NATIVE_ROW).toMatch(/item\.status === 'scheduled' && item\.scheduledAt/);
    expect(NATIVE_ROW).toMatch(/row\.goesLive/);
  });

  it('the web service carries the schedule client beside unschedule', () => {
    expect(WEB_SERVICE).toMatch(/export async function scheduleListing\(/);
    expect(WEB_SERVICE).toMatch(/export async function unscheduleListing\(/);
    // The upsert semantics are documented where the client lives.
    expect(WEB_SERVICE).toMatch(/LISTING_NOT_SCHEDULABLE/);
    expect(WEB_SERVICE).toMatch(/validateScheduledAt/);
  });
});

describe('verb placement — scheduled rows, both surfaces', () => {
  it('the native offers Reschedule on scheduled rows only, both surfaces', () => {
    expect(NATIVE_MANAGE).toMatch(/isScheduledStatus\(status\)/);
    expect(NATIVE_MANAGE).toMatch(/scheduleListingOnApi\(itemId, scheduledAtIso\)/);
    expect(NATIVE_INVENTORY).toMatch(/scheduleListingOnApi\(item\.id, scheduledAtIso\)/);
    // The picker's two honesty fixes: 'Immediately' filtered, preselect
    // matches by instant, not label.
    expect(NATIVE_SHEET).toMatch(/option\.iso !== ''/);
    expect(NATIVE_SHEET).toMatch(/option\.iso === scheduledAt/);
  });

  it('the web manage surface gates the verb on the scheduled status', () => {
    expect(WEB_MANAGE_MENU).toMatch(/status === 'scheduled'/);
    expect(WEB_MANAGE_MENU).toMatch(/kind: 'reschedule'/);
    expect(WEB_MANAGE_PAGE).toMatch(/scheduleListing\(listing\.id, scheduledAtIso\)/);
    // The confirm posts the upsert; the shelf re-read reflects the slot.
    expect(WEB_MANAGE_PAGE).toMatch(/invalidateQueries\(\{ queryKey: \['my-listings'\] \}\)/);
  });

  it('the web inventory row carries the verb + the "Goes live" label', () => {
    expect(WEB_ROW).toMatch(/row\.status === 'scheduled' && onReschedule/);
    expect(WEB_ROW).toMatch(/listing\.manage\.goesLive/);
    expect(WEB_ROW).toMatch(/row\.listing\.scheduledAt/);
    // The table threads the opener; the page hosts the picker.
    expect(WEB_TABLE).toMatch(/onReschedule/);
    expect(WEB_LIST_PAGE).toMatch(/<ListingScheduleSheet/);
    expect(WEB_WORKFLOW).toMatch(/scheduleListing\(row\.listing\.id, scheduledAtIso\)/);
  });

  it('the web picker preselects by instant, not by label', () => {
    expect(WEB_SHEET).toMatch(/option\.iso === scheduledAt/);
    // A slot outside the presets preselects nothing — honest.
    expect(WEB_SHEET).toMatch(/options\.some\(\(option\) => option\.iso === scheduledAt\)/);
  });

  it('the web sheet offers no "Immediately" — the API requires a future instant', () => {
    // The option list comes from buildScheduleOptions, which never emits
    // an empty iso; the sheet renders every option as a confirm.
    expect(WEB_SHEET).toMatch(/buildScheduleOptions/);
    expect(WEB_SHEET).toMatch(/onConfirm\(option\.iso\)/);
    expect(WEB_MODEL).toMatch(/Never ''/);
  });
});