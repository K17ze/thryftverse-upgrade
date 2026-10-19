/**
 * moodboardCreationSession — persisted authoring-session creation identity.
 *
 * The moodboard editor creates its board eagerly when no route board id
 * exists (useMoodboardBoard → createMoodboard). Without a stable identity a
 * dropped create response — timeout, app kill, offline-queue replay —
 * retries as a brand-new request and each retry mints a new board
 * ("Untitled" duplicates plus duplicate owner memberships; R4).
 *
 * This module owns the per-authoring-session creation key:
 *
 *   beginMoodboardCreation()         — reuse the persisted unresolved key
 *                                      for this identity (or mint and
 *                                      persist a fresh one), so every
 *                                      retry and every relaunch lands in
 *                                      the same server-side dedupe slot.
 *   markMoodboardCreationResolved()  — called once the creation outcome is
 *                                      confirmed: the record keeps the key
 *                                      but stamps the resolved board id,
 *                                      so the NEXT authoring session
 *                                      rotates to a fresh key instead of
 *                                      replaying an old board. The record
 *                                      is stamped rather than deleted so a
 *                                      failed remove can never resurrect a
 *                                      resolved key.
 *
 * Keys are scoped per identity (`:userId` or `:guest`) — switching accounts
 * can never inherit another user's pending creation.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { createStableId } from '../utils/createStableId';

const STORAGE_KEY = (userId: string) => `@thryftverse_moodboard_creation:${userId}`;

interface CreationSessionRecord {
  /** The authoring-session dedupe key sent on POST /moodboards. */
  key: string;
  /** Board id the key resolved to — null while creation is unresolved. */
  boardId: string | null;
}

/**
 * Keys resolved during this JS session. A remount racing the resolved-stamp
 * write (or a failed write) can still observe the pre-resolution record —
 * the in-memory set is authoritative for "already spent this run" so a
 * remount rotates instead of replaying the board it just created.
 */
const spentKeys = new Set<string>();

function parseRecord(raw: string | null): CreationSessionRecord | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    // Tolerate a bare-key string written by an earlier revision.
    if (typeof parsed === 'string') {
      return parsed ? { key: parsed, boardId: null } : null;
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (typeof obj.key === 'string' && obj.key.length > 0) {
        return {
          key: obj.key,
          boardId: typeof obj.boardId === 'string' ? obj.boardId : null,
        };
      }
    }
  } catch {
    // Corrupt payload — rotate rather than trusting it.
  }
  return null;
}

/**
 * Resolve the creation key for the current authoring session. An
 * unresolved persisted key is reused — that is the recovery path after a
 * dropped response or a relaunch. A resolved or spent record rotates to a
 * fresh key so each authoring session maps to exactly one board.
 */
export async function beginMoodboardCreation(userId?: string): Promise<string> {
  const storageKey = STORAGE_KEY(userId ?? 'guest');
  try {
    const record = parseRecord(await AsyncStorage.getItem(storageKey));
    if (record && record.boardId === null && !spentKeys.has(record.key)) {
      return record.key;
    }
  } catch {
    // Read failure — fall through and mint a fresh key; the server-side
    // dedupe index still protects retries that DO carry a key.
  }

  const key = createStableId('mbcreate');
  try {
    await AsyncStorage.setItem(
      storageKey,
      JSON.stringify({ key, boardId: null } satisfies CreationSessionRecord),
    );
  } catch {
    // Persistence failure narrows recovery to this process lifetime only —
    // the in-memory retry still carries the same key, which is the common
    // dropped-response window.
  }
  return key;
}

/**
 * Mark a creation key resolved once its board is confirmed. Stamping
 * (rather than deleting) means a failed write cannot leave a resolved key
 * looking unresolved for the next session — and `spentKeys` covers the
 * same-session remount case regardless of storage state.
 */
export async function markMoodboardCreationResolved(
  userId: string | undefined,
  key: string,
  boardId: string,
): Promise<void> {
  spentKeys.add(key);
  try {
    await AsyncStorage.setItem(
      STORAGE_KEY(userId ?? 'guest'),
      JSON.stringify({ key, boardId } satisfies CreationSessionRecord),
    );
  } catch {
    // Best-effort stamp — a missed write leaves the key unresolved in
    // storage, so a later session would replay to the same board (the safe
    // failure direction: recover, never duplicate).
  }
}
