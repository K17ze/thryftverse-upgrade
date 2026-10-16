import { fetchJson } from '../lib/apiClient';

/**
 * The app's side of the retention schedule.
 *
 * `GET /users/me/data-retention` returns the same rows the backend's daily retention sweep enforces:
 * a data class, how many days it is kept, what happens at the end of that period, and the legal basis
 * recorded for it. Nothing here is a fallback for a number the server did not give, and no retention
 * period is written in this file — that is what made the old privacy screen wrong.
 *
 * Data-class names are the registry's own, and they are keys rather than display text: the words a person
 * reads for their messages or their session history live in the catalogues, and a class the app has no
 * label for must be reported rather than quietly dropped.
 */

export type DataRetentionAction = 'anonymise' | 'delete';

export interface DataRetentionItem {
  dataClass: string;
  ttlDays: number;
  action: DataRetentionAction;
  legalBasis: string | null;
}

export interface DataRetentionWarning {
  dataClass: string;
  reason: 'ttl_not_a_positive_integer' | 'action_not_supported';
  reportedValue: unknown;
}

export interface DataRetentionSchedule {
  items: DataRetentionItem[];
  warnings: DataRetentionWarning[];
  backupRetentionDays: number;
  /** Verbatim from the server. A screen should only present the schedule when this says what it expects. */
  source: string;
}

interface DataRetentionResponse extends DataRetentionSchedule {
  ok: true;
}

export async function fetchDataRetentionSchedule(): Promise<DataRetentionSchedule> {
  const response = await fetchJson<DataRetentionResponse>('/users/me/data-retention');

  return {
    items: Array.isArray(response.items) ? response.items : [],
    warnings: Array.isArray(response.warnings) ? response.warnings : [],
    backupRetentionDays:
      typeof response.backupRetentionDays === 'number' && Number.isSafeInteger(response.backupRetentionDays)
        ? response.backupRetentionDays
        : 0,
    source: typeof response.source === 'string' ? response.source : 'unknown',
  };
}
