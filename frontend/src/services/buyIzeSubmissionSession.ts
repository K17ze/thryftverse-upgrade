/**
 * buyIzeSubmissionSession — durable identity for the fiat → 1ZE purchase
 * submission (POST /wallet/buy-1ze).
 *
 * This mirrors `convertSubmissionSession` exactly, for the buy direction. A
 * buy debits the wallet's fiat pocket and mints 1ZE. When the response is
 * lost (timeout, app kill, offline-queue capture) the outcome is ambiguous:
 * the server may have committed under the sent idempotency key. An in-memory
 * ref cannot survive that window — a remount or process death loses it, and an
 * amount/currency edit after a lost response could mint a SECOND purchase for
 * money already moved. That was the real gap: AddMoneySheet kept the key in a
 * `useRef` and cleared it whenever the typed amount changed, so a purchase
 * whose response went missing was orphaned and a retry debited twice.
 *
 * This module persists the submission context — the idempotency key plus a
 * fingerprint of the command it was minted for — in AsyncStorage, scoped per
 * user:
 *
 *   computeBuyIzeCommandFingerprint() — canonical encoding of the command
 *                                       (userId, fiatAmount, fiatCurrency).
 *                                       A persisted key whose fingerprint
 *                                       differs belongs to a DIFFERENT command
 *                                       and must be reconciled by key-lookup —
 *                                       it can never be reused silently.
 *   beginBuyIzeSubmission()           — mint + persist a key for a fresh
 *                                       command, or hand back the persisted
 *                                       unresolved record so the caller
 *                                       recovers it instead of submitting blind.
 *   rotateBuyIzeSubmission()          — after the old key is proven uncommitted
 *                                       (lookup 404), mint a fresh key for a
 *                                       changed command.
 *   markBuyIzeSubmissionResolved()    — stamp (not delete) once the key's
 *                                       outcome is known, so a failed write can
 *                                       never resurrect a spent key into the
 *                                       unresolved path.
 *
 * The record is intentionally minimal: it answers "was a purchase under this
 * command left unresolved?" Everything else (the committed amounts, the
 * receipt) comes from the server's stored idempotent response via
 * `lookupBuyIzeByIdempotencyKey` — the client never reconstructs financial
 * truth.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { createStableId } from '../utils/createStableId';

const STORAGE_KEY = (userId: string) => `@thryftverse_buy_1ze_submission:${userId}`;

export interface BuyIzeSubmissionRecord {
  /** Idempotency key sent on POST /wallet/buy-1ze. */
  key: string;
  /** Fingerprint of the command the key was minted for — see
   *  computeBuyIzeCommandFingerprint. */
  commandFingerprint: string;
  /** 'unresolved' while the outcome under this key is unknown. */
  status: 'unresolved' | 'resolved';
}

export interface BuyIzeCommand {
  userId: string;
  /** The fiat amount typed by the user, in the funding pocket's currency. */
  fiatAmount: number;
  /** The funding pocket's own currency — the exact unit the debit resolves. */
  fiatCurrency: string;
}

/**
 * Canonical encoding of the buy command. A stable identity for (user, amount,
 * currency): the same command always fingerprints the same, and any change to
 * the typed amount or the funding currency produces a different fingerprint so
 * a persisted key from the OLD command is reconciled rather than silently
 * reused for a new one.
 */
export function computeBuyIzeCommandFingerprint(command: BuyIzeCommand): string {
  return JSON.stringify({
    v: 1,
    userId: command.userId,
    fiatAmount: command.fiatAmount.toFixed(6),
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

function parseRecord(raw: string | null): BuyIzeSubmissionRecord | null {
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
  record: BuyIzeSubmissionRecord,
): Promise<BuyIzeSubmissionRecord> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY(userId), JSON.stringify(record));
  } catch {
    // Persistence failure narrows recovery to this process lifetime — the
    // in-flight submission still carries the key in memory, which covers the
    // common lost-response window.
  }
  return record;
}

/** Read the persisted submission record for a user, or null. A key already
 *  resolved this session reports as resolved even when the stamp write raced
 *  the read. */
export async function loadBuyIzeSubmission(
  userId: string,
): Promise<BuyIzeSubmissionRecord | null> {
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
 * Resolve the submission identity for a buy command. An unresolved persisted
 * record is returned with `resumed: true` — the caller MUST compare its
 * fingerprint to the current command and, when they differ, reconcile the old
 * key by lookup before reusing or rotating it. A resolved or absent record
 * mints and persists a fresh key.
 */
export async function beginBuyIzeSubmission(
  userId: string,
  commandFingerprint: string,
): Promise<{ record: BuyIzeSubmissionRecord; resumed: boolean }> {
  const record = await loadBuyIzeSubmission(userId);
  if (record && record.status === 'unresolved') {
    return { record, resumed: true };
  }
  const fresh = await writeRecord(userId, {
    key: createStableId('buy1ze'),
    commandFingerprint,
    status: 'unresolved',
  });
  return { record: fresh, resumed: false };
}

/**
 * Mint and persist a fresh unresolved key. Called only after the previous
 * record was proven resolved (or proven uncommitted by key-lookup) — never
 * while an unresolved key could still hold a committed purchase.
 */
export async function rotateBuyIzeSubmission(
  userId: string,
  commandFingerprint: string,
): Promise<BuyIzeSubmissionRecord> {
  return writeRecord(userId, {
    key: createStableId('buy1ze'),
    commandFingerprint,
    status: 'unresolved',
  });
}

/**
 * Stamp a key resolved once its outcome is known (committed receipt shown, or
 * proven uncommitted). Stamping rather than deleting means a failed write
 * cannot leave a spent key looking unresolved for the next session — and
 * `resolvedKeys` covers the same-session remount case regardless.
 */
export async function markBuyIzeSubmissionResolved(
  userId: string,
  key: string,
): Promise<void> {
  resolvedKeys.add(key);
  try {
    const record = parseRecord(await AsyncStorage.getItem(STORAGE_KEY(userId)));
    if (record && record.key === key) {
      await AsyncStorage.setItem(
        STORAGE_KEY(userId),
        JSON.stringify({ ...record, status: 'resolved' } satisfies BuyIzeSubmissionRecord),
      );
    }
  } catch {
    // Best-effort stamp — a missed write leaves the key unresolved in storage,
    // so a later session reconciles by key-lookup (the safe failure direction:
    // recover, never duplicate).
  }
}
