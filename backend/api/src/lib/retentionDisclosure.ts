import type { RetentionPolicy } from './retentionEngine.js';
import { BACKUP_EXPIRY_POLICY } from './backupExpiry.js';

/**
 * The retention schedule, told to the person it applies to.
 *
 * The application already has a real retention regime. `retention_policy` holds declarative rows — a data
 * class, how many days it is kept, whether it is deleted or anonymised at the end, and the legal basis it
 * is kept under — and the daily sweep in retentionEngine.ts enforces them and logs every batch for
 * Art. 30. What the application did not have was any way to *show* that to a person. The only retention
 * statements a user could read were paragraphs written into screens by whoever built them, and those
 * paragraphs disagreed with the enforced policy: one said personal data is removed within 30 days when
 * the seeded rules run from 1 day to 730 days depending on what the data is; another said tax records
 * are kept for 7 years when the jurisdiction table in lib/countryCapabilities.ts holds 2555 days for the
 * US and UK, 2190 for the EU and 1825 for India, China, the Middle East and the global default.
 *
 * This module is the boundary where the schedule becomes something a person can read. It does not
 * paraphrase, round, summarise or invent. A TTL is reported as the number the policy actually holds. A
 * legal basis is passed through in the words the compliance team wrote, because paraphrasing legal text in
 * code is how a policy quietly changes without anyone approving it. If a row is unusable it is reported
 * in `warnings` rather than dropped, because an omitted rule is a smaller lie than a fabricated one but a
 * lie nonetheless.
 *
 * The user-facing names for each data class live in the app's catalogues, not here. This file describes
 * the schedule; it does not decide what to call a person's messages.
 */

export type DataRetentionAction = 'anonymise' | 'delete';

export interface DataRetentionItem {
  /** The registry's own class name, which is also the key the app uses to label it. */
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

export interface DataRetentionDisclosure {
  /** In the order the registry returns them. A schedule is not a marketing list. */
  items: DataRetentionItem[];
  warnings: DataRetentionWarning[];
  /**
   * Encrypted database backups are retained on their own clock, which is not a per-data-class policy and
   * is not enforced by the sweep. It is stated here because a person erasing their account is entitled to
   * know that a backup holding their data has its own expiry, and `backupExpiryHandler.ts` refuses to
   * claim a purge it has not observed.
   */
  backupRetentionDays: number;
  /** Where the numbers came from, so a screen can say it and a reader can follow it. */
  source: 'retention_policy';
}

function isUsableTtl(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isUsableAction(value: unknown): value is DataRetentionAction {
  return value === 'anonymise' || value === 'delete';
}

/**
 * Builds the disclosure from the policies the sweep will enforce. Order is preserved deliberately: a
 * schedule that was re-sorted to look better is a schedule someone decided about, and no decision was
 * made here.
 */
export function buildDataRetentionDisclosure(
  policies: readonly RetentionPolicy[] | null | undefined,
  backupRetentionDays: number = BACKUP_EXPIRY_POLICY.retentionDays,
): DataRetentionDisclosure {
  const items: DataRetentionItem[] = [];
  const warnings: DataRetentionWarning[] = [];

  for (const policy of policies ?? []) {
    if (!isUsableTtl(policy.ttlDays)) {
      warnings.push({
        dataClass: policy.dataClass,
        reason: 'ttl_not_a_positive_integer',
        reportedValue: policy.ttlDays,
      });
      continue;
    }

    if (!isUsableAction(policy.action)) {
      warnings.push({
        dataClass: policy.dataClass,
        reason: 'action_not_supported',
        reportedValue: policy.action,
      });
      continue;
    }

    items.push({
      dataClass: policy.dataClass,
      ttlDays: policy.ttlDays,
      action: policy.action,
      legalBasis: typeof policy.legalBasis === 'string' && policy.legalBasis.trim().length > 0
        ? policy.legalBasis.trim()
        : null,
    });
  }

  return {
    items,
    warnings,
    backupRetentionDays: isUsableTtl(backupRetentionDays)
      ? backupRetentionDays
      : BACKUP_EXPIRY_POLICY.retentionDays,
    source: 'retention_policy',
  };
}
