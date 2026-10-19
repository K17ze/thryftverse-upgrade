/**
 * convertSubmissionSession — durable identity for the 1ZE → fiat convert
 * submission.
 *
 * POST /wallet/convert-1ze-to-fiat burns spendable 1ZE and credits fiat.
 * When the response is lost (timeout, app kill, offline-queue capture) the
 * outcome is ambiguous: the server may have committed under the sent
 * idempotency key. An in-memory ref cannot survive that window — a remount
 * or process death loses it, and an amount/currency edit after a lost
 * response could mint a second conversion for money already moved (R9).
 *
 * This module persists the submission context — the idempotency key plus a
 * fingerprint of the command it was minted for — in AsyncStorage, scoped
 * per user, mirroring services/moodboardCreationSession.ts:
 *
 *   computeConvertCommandFingerprint()  — canonical encoding of the command
 *                                         (userId, izeAmount, fiatCurrency)
 *                                         the backend hashes into
 *                                         request_hash. A persisted key
 *                                         whose fingerprint differs belongs
 *                                         to a DIFFERENT command and must
 *                                         be reconciled by key-lookup — it
 *                                         can never be reused silently.
 *   beginConvertSubmission()            — mint + persist a key for a fresh
 *                                         command, or hand back the
 *                                         persisted unresolved record so
 *                                         the caller recovers it instead of
 *                                         submitting blind.
 *   rotateConvertSubmission()           — after the old key is proven
 *                                         uncommitted (lookup 404), mint a
 *                                         fresh key for a changed command.
 *   markConvertSubmissionResolved()     — stamp (not delete) once the key's
 *                                         outcome is known, so a failed
 *                                         write can never resurrect a spent
 *                                         key into the unresolved path.
 *
 * The record is intentionally minimal: it answers "was a conversion under
 * this command left unresolved?" Everything else (the committed amounts,
 * the receipt) comes from the server's stored idempotent response via the
 * lookup endpoint — the client never reconstructs financial truth.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { createStableId } from '../utils/createStableId';

const STORAGE_KEY = (userId: string) => `@thryftverse_convert_submission:${userId}`;

export interface ConvertSubmissionRecord {
  /** Idempotency key sent on POST /wallet/convert-1ze-to-fiat. */
  key: string;
  /** Fingerprint of the command the key was minted for — see
   *  computeConvertCommandFingerprint. */
  commandFingerprint: string;
  /** 'unresolved' while the outcome under this key is unknown. */
  status: 'unresolved' | 'resolved';
}

export interface ConvertCommand {
  userId: string;
  izeAmount: number;
  fiatCurrency: string;
}

/**
 * Canonical encoding of the convert command. Mirrors the fields the backend
 * folds into `request_hash` (userId, izeAmount rounded to 6dp, uppercased
 * fiatCurrency) so a client-side fingerprint change predicts a server-side
 * IDEMPOTENCY_KEY_REUSED — and is handled explicitly instead of submitted.
 */
export function computeConvertCommandFingerprint(command: ConvertCommand): string {
  return JSON.stringify({
    v: 1,
    userId: command.userId,
    izeAmount: command.izeAmount.toFixed(6),
    fiatCurrency: command.fiatCurrency.toUpperCase(),
  });
}

/**
 * Keys resolved during this JS session. A remount racing the resolved-stamp
 * write (or a failed write) can still observe the pre-resolution record —
 * the in-memory set is authoritative for "already resolved this run" so a
 * remount mints a fresh key instead of resuming a spent one.
 */
const resolvedKeys = new Set<string>();

function parseRecord(raw: string | null): ConvertSubmissionRecord | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (
        typeof obj.key === 'string' && obj.key.length > 0
        && typeof obj.commandFingerprint === 'string'
      ) {
        return {
          key: obj.key,
          commandFingerprint: obj.commandFingerprint,
          status: obj.status === 'resolved' ? 'resolved' : 'unresolved',
        };
      }
    }
  } catch {
    // Corrupt payload — treat as no record rather than trusting it.
  }
  return null;
}

async function writeRecord(
  userId: string,
  record: ConvertSubmissionRecord,
): Promise<ConvertSubmissionRecord> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY(userId), JSON.stringify(record));
  } catch {
    // Persistence failure narrows recovery to this process lifetime — the
    // in-flight submission still carries the key in memory, which covers
    // the common lost-response window.
  }
  return record;
}

/** Read the persisted submission record for a user, or null. A key already
 *  resolved this session reports as resolved even when the stamp write
 *  raced the read. */
export async function loadConvertSubmission(
  userId: string,
): Promise<ConvertSubmissionRecord | null> {
  try {
    const record = parseRecord(await AsyncStorage.getItem(STORAGE_KEY(userId)));
    if (record && record.status === 'unresolved' && resolvedKeys.has(record.key)) {
      return { ...record, status: 'resolved' };
    }
    return record;
  } catch {
    return null;
  }
}

/**
 * Resolve the submission identity for a convert command. An unresolved
 * persisted record is returned with `resumed: true` — the caller MUST
 * reconcile it by key-lookup before submitting (same fingerprint → the key
 * is reused so a retry lands in the same server-side dedupe slot; a changed
 * fingerprint → the old attempt is resolved first, never overwritten).
 * A resolved or absent record mints and persists a fresh key.
 */
export async function beginConvertSubmission(
  userId: string,
  commandFingerprint: string,
): Promise<{ record: ConvertSubmissionRecord; resumed: boolean }> {
  const record = await loadConvertSubmission(userId);
  if (record && record.status === 'unresolved') {
    return { record, resumed: true };
  }
  const fresh = await writeRecord(userId, {
    key: createStableId('convert'),
    commandFingerprint,
    status: 'unresolved',
  });
  return { record: fresh, resumed: false };
}

/**
 * Mint and persist a fresh unresolved key. Called only after the previous
 * record was proven resolved (or proven uncommitted by key-lookup) — never
 * while an unresolved key could still hold a committed conversion.
 */
export async function rotateConvertSubmission(
  userId: string,
  commandFingerprint: string,
): Promise<ConvertSubmissionRecord> {
  return writeRecord(userId, {
    key: createStableId('convert'),
    commandFingerprint,
    status: 'unresolved',
  });
}

/**
 * Stamp a key resolved once its outcome is known (committed receipt shown,
 * or proven uncommitted). Stamping rather than deleting means a failed
 * write cannot leave a spent key looking unresolved for the next session —
 * and `resolvedKeys` covers the same-session remount case regardless.
 */
export async function markConvertSubmissionResolved(
  userId: string,
  key: string,
): Promise<void> {
  resolvedKeys.add(key);
  try {
    const record = parseRecord(await AsyncStorage.getItem(STORAGE_KEY(userId)));
    if (record && record.key === key) {
      await AsyncStorage.setItem(
        STORAGE_KEY(userId),
        JSON.stringify({ ...record, status: 'resolved' } satisfies ConvertSubmissionRecord),
      );
    }
  } catch {
    // Best-effort stamp — a missed write leaves the key unresolved in
    // storage, so a later session reconciles by key-lookup (the safe
    // failure direction: recover, never duplicate).
  }
}
