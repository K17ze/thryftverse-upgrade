/**
 * The one place that answers: "how many records does this export contain, and of what?"
 *
 * This app had three different answers to that question. The export builders in the HTTP route and in
 * the DSAR worker both gather 26 categories of a person's data, and both then wrote out a map of 13
 * record counts by hand next to the payload they had just built. Those two lists could not fail when a
 * category was added, because nothing tied them to the payload — and in fact they did not fail: the
 * exported JSON contains listings, chat messages, the wallet ledger, wallet operations, payout requests,
 * reviews, saved listings, saved searches, follows, blocks, the compliance profile and notification and
 * email preferences, and none of them appear in the stored counts. The client kept its own third list,
 * also 13 long, and its TypeScript type declared only those 13 fields — which is how an under-count
 * looked like a fact for as long as anyone has been reading this screen.
 *
 * So the counts are no longer written out. They are derived from the payload, and a category cannot be
 * exported without being counted, because it is the payload that is counted.
 *
 * The counting rule, stated because it decides what a person is told about their own data:
 *   - an array of rows counts as its length;
 *   - a single present record — the account row, the compliance profile, the notification and email
 *     preference rows — counts as one. They are records, and reporting them as zero would be a smaller
 *     lie than reporting them truthfully;
 *   - metadata is not data about the person: a timestamp, a request id, a null placeholder. Those are
 *     excluded rather than counted, so "N records" means N things about you.
 */

export type ExportRecordCounts = Record<string, number>;

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Counts every category in an export payload. Insertion order of the payload is preserved so that the
 * record map reads in the same order the bundle was assembled in, which is the order a person sees when
 * they open the JSON.
 *
 * The parameter is `object`, not `Record<string, unknown>`: the export is assembled from declared
 * interfaces (ExportRow in the DSAR worker, the response shape in the HTTP route), and an interface is
 * not assignable to an index-signature record. Accepting any object is what lets the payload the code
 * already built be the thing that is counted, which is the whole point of this module.
 */
export function summariseExportRecords(payload: object | null | undefined): ExportRecordCounts {
  const counts: ExportRecordCounts = {};
  if (!payload) {
    return counts;
  }

  for (const [category, value] of Object.entries(payload as Record<string, unknown>)) {
    if (Array.isArray(value)) {
      counts[category] = value.length;
      continue;
    }
    if (isPlainRecord(value)) {
      counts[category] = 1;
      continue;
    }
    // Strings, numbers, booleans, null and undefined are metadata about the request or an absent
    // record, not a record of the person's data.
  }

  return counts;
}

/** The total is asked for separately so the number a screen shows is the sum of the named parts. */
export function totalExportRecords(counts: ExportRecordCounts): number {
  return Object.values(counts).reduce((total, value) => total + value, 0);
}
