/**
 * Crash journal for project edits.
 *
 * The journal lives at `{baseDir}/crash_journal.json` as a single JSON file
 * (not append-only NDJSON — the new API's synchronous write makes a full
 * rewrite simpler and equally durable when combined with the ProjectStore's
 * atomic checkpointing).
 *
 * Protocol:
 * - Before a risky operation (e.g. saveProject), call `begin()` to record
 *   the intent.
 * - After successful completion, call `commit()` to clear the journal.
 * - On startup, call `hasPending()` to detect whether the previous session
 *   crashed mid-operation. If so, `read()` returns the incomplete entry so
 *   the caller can attempt recovery (e.g. restore from `.bak`).
 */

import { Directory, File } from 'expo-file-system';

import type { JournalEntry } from './projectTypes';

/**
 * Recovery data older than this is never offered or restored.
 * Snapchat's `snap_editor_recovery` semantics: "Recovery data is
 * >24 hours old" — a stale model describes a session the user has
 * long abandoned.
 */
export const RECOVERY_EXPIRY_MS = 24 * 60 * 60 * 1000;

/**
 * Maximum restore attempts per recovery model before it is abandoned.
 * Snapchat: "Max recovery attempts reached" — a model that keeps
 * crashing the restore is dropped rather than retried forever.
 */
export const MAX_RECOVERY_ATTEMPTS = 3;

export class RecoveryJournalChangedError extends Error {
  constructor() {
    super('The recovery journal changed before this operation completed.');
    this.name = 'RecoveryJournalChangedError';
  }
}

export class CrashJournal {
  private journalPath: string;
  private assertCurrent: () => void;

  constructor(baseDir: string, assertCurrent: () => void = () => {}) {
    // Ensure a trailing slash so the journal file resolves as a sibling.
    const dir = baseDir.endsWith('/') ? baseDir : `${baseDir}/`;
    this.journalPath = `${dir}crash_journal.json`;
    this.assertCurrent = assertCurrent;
  }

  /**
   * Record the beginning of a risky operation. This should be called BEFORE
   * the operation starts. If the app crashes before `commit()` is called,
   * this entry will be visible on next startup via `hasPending()`.
   */
  async begin(entry: JournalEntry): Promise<void> {
    this.assertCurrent();
    this.ensureBaseDir();
    // Temp + rename, mirroring ProjectStore: a crash mid-write leaves a
    // torn temp file that `read()` ignores, never a torn journal.
    const tmpPath = `${this.journalPath}.tmp`;
    const tmpFile = new File(tmpPath);
    if (tmpFile.exists) tmpFile.delete();
    tmpFile.create({ overwrite: true });
    const payload = JSON.stringify(entry);
    tmpFile.write(payload);
    // Promote only a verified temp — a torn write must never become the
    // journal, same contract as ProjectStore.verifyTempFile.
    try {
      JSON.parse(tmpFile.textSync());
    } catch {
      tmpFile.delete();
      throw new Error('[CrashJournal] journal temp write failed verification');
    }
    tmpFile.moveSync(new File(this.journalPath), { overwrite: true });
    this.assertCurrent();
  }

  /**
   * Alias for `begin()` — records a journal entry before a risky operation.
   * Kept for backward compatibility with callers that use `append()`.
   */
  async append(entry: JournalEntry): Promise<void> {
    await this.begin(entry);
  }

  /**
   * Read the current journal entry (if any). Returns the entry from the
   * last `begin()` that was not followed by `commit()`.
   */
  async read(): Promise<JournalEntry | null> {
    this.assertCurrent();
    const file = new File(this.journalPath);
    if (!file.exists) return null;
    let raw: string;
    try {
      raw = await file.text();
    } catch {
      // Malformed journal — treat as no pending entry.
      return null;
    }
    // Keep scope-fence failures outside the malformed-file catch above.
    this.assertCurrent();
    try {
      const trimmed = raw.trim();
      if (trimmed.length === 0) return null;
      return JSON.parse(trimmed) as JournalEntry;
    } catch {
      return null;
    }
  }

  /**
   * Clear the journal after a successful operation. This is the
   * "checkpoint" — once called, the previous `begin()` is considered
   * complete and will not trigger recovery on next startup.
   */
  async commit(): Promise<void> {
    this.assertCurrent();
    const file = new File(this.journalPath);
    if (!file.exists) return;
    file.write('');
  }

  /** Clear only the snapshot the caller inspected; a newer write belongs to
   * another operation and must survive an old recovery action. */
  async commitIfCurrent(expected: JournalEntry): Promise<boolean> {
    this.assertCurrent();
    const file = new File(this.journalPath);
    if (!this.matchesCurrent(file, expected)) return false;
    file.write('');
    return true;
  }

  /** Check synchronously so callers can apply a verified snapshot without
   * yielding to another journal write between the check and the update. */
  isCurrent(expected: JournalEntry): boolean {
    this.assertCurrent();
    return this.matchesCurrent(new File(this.journalPath), expected);
  }

  private matchesCurrent(file: File, expected: JournalEntry): boolean {
    if (!file.exists) return false;
    const raw = file.textSync();
    try {
      return JSON.stringify(JSON.parse(raw)) === JSON.stringify(expected);
    } catch {
      return false;
    }
  }

  /**
   * Alias for `commit()` — kept for backward compatibility.
   */
  async checkpoint(): Promise<void> {
    await this.commit();
  }

  /**
   * Check if there is a pending (incomplete) operation from a previous
   * session. Call this on startup to detect crashes.
   *
   * This is the raw operation-journal read: it reports any incomplete
   * entry, including ones that are not eligible for recovery (pristine
   * sessions, expired or attempt-exhausted models). Callers that want
   * the recovery offer should use {@link readRecoverable} instead.
   */
  async hasPending(): Promise<boolean> {
    const entry = await this.read();
    return entry !== null;
  }

  /**
   * Read the pending entry only when it is still eligible for recovery.
   *
   * Three `snap_editor_recovery` gates are enforced here:
   *  - `hasUserEdit` — a journaled pristine session has no user work to
   *    restore, so it is never offered.
   *  - 24h expiry — `lastEditTime`/`timestamp` older than
   *    `RECOVERY_EXPIRY_MS` discards the model.
   *  - attempt cap — `recoveryAttempts >= MAX_RECOVERY_ATTEMPTS`
   *    discards it.
   *
   * An ineligible entry is cleared so it can never resurface; `null` is
   * returned either way, so callers can treat this as a gated `read()`.
   */
  async readRecoverable(now = Date.now()): Promise<JournalEntry | null> {
    this.assertCurrent();
    const entry = await this.read();
    if (!entry) return null;
    if (entry.hasUserEdit === false) {
      // Pristine session — operation marker only, nothing to restore.
      await this.commitIfCurrent(entry);
      return null;
    }
    const lastEdit = entry.lastEditTime ?? entry.timestamp;
    if (typeof lastEdit === 'number' && now - lastEdit > RECOVERY_EXPIRY_MS) {
      console.warn('[CrashJournal] Recovery data is >24 hours old; discarding.');
      await this.commitIfCurrent(entry);
      return null;
    }
    if ((entry.recoveryAttempts ?? 0) >= MAX_RECOVERY_ATTEMPTS) {
      console.warn('[CrashJournal] Max recovery attempts reached; discarding.');
      await this.commitIfCurrent(entry);
      return null;
    }
    return entry;
  }

  /**
   * Persist that a restore is about to be attempted. Called BEFORE the
   * recovered document is applied so a crash mid-restore still advances
   * `recoveryAttempts` toward the cap — which is exactly why the count
   * lives in the model rather than in memory.
   */
  async recordRecoveryAttempt(entry: JournalEntry): Promise<JournalEntry> {
    this.assertCurrent();
    const file = new File(this.journalPath);
    if (!this.matchesCurrent(file, entry)) {
      throw new RecoveryJournalChangedError();
    }
    const stamped: JournalEntry = {
      ...entry,
      recoveryAttempts: (entry.recoveryAttempts ?? 0) + 1,
    };
    await this.begin(stamped);
    return stamped;
  }

  /**
   * Attempt recovery for a pending journal entry. This reads the entry
   * through the recovery gates, stamps the attempt counter, invokes the
   * provided recovery function, and clears the journal on success.
   *
   * @returns The recovered entry if recovery was attempted, or `null` if
   *          there was no eligible pending entry.
   */
  async attemptRecovery(
    recover: (entry: JournalEntry) => Promise<boolean>,
  ): Promise<JournalEntry | null> {
    const entry = await this.readRecoverable();
    if (!entry) return null;
    try {
      const stamped = await this.recordRecoveryAttempt(entry);
      const success = await recover(stamped);
      if (success) {
        await this.commitIfCurrent(stamped);
      }
      return stamped;
    } catch (err) {
      console.warn('[CrashJournal] Recovery attempt failed:', err);
      return entry;
    }
  }

  /** Ensure the base directory for the journal exists. */
  private ensureBaseDir(): void {
    const dir = new Directory(
      this.journalPath.slice(0, this.journalPath.lastIndexOf('/') + 1),
    );
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }
  }
}
