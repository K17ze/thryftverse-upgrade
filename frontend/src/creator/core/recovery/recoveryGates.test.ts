import { beforeEach, describe, expect, it, vi } from 'vitest';

// Recovery-model gates (snap_editor_recovery): a journaled session is
// offered for restore only while it is fresh (<24h), under the attempt
// cap, and carrying user work. The journal file is faked — no device.

const disk = vi.hoisted(() => ({
  files: new Map<string, string>(),
  directories: new Set<string>(),
  failWrites: false,
}));

vi.mock('expo-file-system', () => {
  const join = (parts: Array<string | { uri: string }>) =>
    parts
      .map((part, index) => {
        const uri = typeof part === 'string' ? part : part.uri;
        return index < parts.length - 1 ? uri.replace(/\/+$/, '') : uri;
      })
      .join('/');
  class Directory {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = join(parts);
    }
    get exists() {
      return disk.directories.has(this.uri);
    }
    create() {
      disk.directories.add(this.uri);
    }
  }
  class File {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = join(parts);
    }
    get exists() {
      return disk.files.has(this.uri);
    }
    create() {
      disk.files.set(this.uri, '');
    }
    write(value: string) {
      if (disk.failWrites) throw new Error('disk unavailable');
      disk.files.set(this.uri, value);
    }
    textSync() {
      const value = disk.files.get(this.uri);
      if (value === undefined) throw new Error('Missing file');
      return value;
    }
    async text() {
      return this.textSync();
    }
    moveSync(target: File) {
      disk.files.set(target.uri, this.textSync());
      disk.files.delete(this.uri);
      this.uri = target.uri;
    }
    delete() {
      disk.files.delete(this.uri);
    }
  }
  return { Directory, File, Paths: { document: { uri: 'file:///documents/' } } };
});

import {
  CrashJournal,
  MAX_RECOVERY_ATTEMPTS,
  RECOVERY_EXPIRY_MS,
  RecoveryJournalChangedError,
} from '../projectStore/CrashJournal';
import type { JournalEntry } from '../projectStore/projectTypes';

// Entries are stamped against the real clock so journal code that
// evaluates Date.now() internally (attemptRecovery) sees a fresh model.
const NOW = Date.now();

const makeEntry = (overrides: Partial<JournalEntry> = {}): JournalEntry => ({
  projectId: 'proj_a',
  action: 'save-draft',
  timestamp: NOW,
  lastEditTime: NOW,
  hasUserEdit: true,
  data: { id: 'doc_a' },
  ...overrides,
});

describe('CrashJournal recovery gates', () => {
  let journal: CrashJournal;
  beforeEach(() => {
    disk.files.clear();
    disk.directories.clear();
    disk.failWrites = false;
    journal = new CrashJournal('file:///documents/creator_projects/');
  });

  it('offers a fresh journaled session that carried user edits', async () => {
    const entry = makeEntry();
    await journal.begin(entry);
    await expect(journal.readRecoverable(NOW + 60_000)).resolves.toEqual(entry);
    // The offer is read-only — the model stays until a restore lands.
    await expect(journal.read()).resolves.toEqual(entry);
  });

  it('never offers a pristine session — the marker is cleared, not restored', async () => {
    await journal.begin(makeEntry({ hasUserEdit: false }));
    await expect(journal.readRecoverable(NOW + 1_000)).resolves.toBeNull();
    await expect(journal.read()).resolves.toBeNull();
  });

  it('discards a model whose last edit is older than 24 hours', async () => {
    const stale = NOW - RECOVERY_EXPIRY_MS - 1;
    await journal.begin(makeEntry({ lastEditTime: stale }));
    await expect(journal.readRecoverable(NOW)).resolves.toBeNull();
    await expect(journal.read()).resolves.toBeNull();
  });

  it('still offers a model at exactly the 24h boundary', async () => {
    const edge = NOW - RECOVERY_EXPIRY_MS;
    const entry = makeEntry({ lastEditTime: edge });
    await journal.begin(entry);
    await expect(journal.readRecoverable(NOW)).resolves.toEqual(entry);
  });

  it('falls back to the operation timestamp when lastEditTime is absent', async () => {
    const stale = NOW - RECOVERY_EXPIRY_MS - 1;
    await journal.begin(makeEntry({ timestamp: stale, lastEditTime: undefined }));
    await expect(journal.readRecoverable(NOW)).resolves.toBeNull();
  });

  it('discards a model that exhausted its restore attempts', async () => {
    await journal.begin(makeEntry({ recoveryAttempts: MAX_RECOVERY_ATTEMPTS }));
    await expect(journal.readRecoverable(NOW + 1_000)).resolves.toBeNull();
    await expect(journal.read()).resolves.toBeNull();
  });

  it('persists the attempt stamp before the restore runs', async () => {
    const entry = makeEntry();
    await journal.begin(entry);
    const stamped = await journal.recordRecoveryAttempt(entry);
    expect(stamped.recoveryAttempts).toBe(1);
    // A crash mid-restore still sees the incremented count on relaunch.
    await expect(journal.read()).resolves.toEqual(stamped);
    await expect(journal.readRecoverable(NOW + 1_000)).resolves.toEqual(stamped);
  });

  it('stops offering the model after MAX_RECOVERY_ATTEMPTS stamped restores', async () => {
    const entry = makeEntry({ recoveryAttempts: MAX_RECOVERY_ATTEMPTS - 1 });
    await journal.begin(entry);
    await journal.recordRecoveryAttempt(entry);
    // The stamp reaching the cap is exactly what retires the offer.
    await expect(journal.readRecoverable(NOW + 1_000)).resolves.toBeNull();
  });

  it('attemptRecovery clears the model on success and retains it on failure', async () => {
    const entry = makeEntry();
    await journal.begin(entry);

    const failed = await journal.attemptRecovery(async () => false);
    expect(failed?.recoveryAttempts).toBe(1);
    await expect(journal.read()).resolves.toMatchObject({ recoveryAttempts: 1 });

    const recovered = await journal.attemptRecovery(async () => true);
    expect(recovered?.recoveryAttempts).toBe(2);
    await expect(journal.read()).resolves.toBeNull();
  });

  it('retains the model when the restore function throws', async () => {
    await journal.begin(makeEntry());
    const entry = await journal.attemptRecovery(async () => {
      throw new Error('restore crashed');
    });
    expect(entry).not.toBeNull();
    await expect(journal.read()).resolves.toMatchObject({ recoveryAttempts: 1 });
  });

  it('does not clear a newer journal written while recovery is running', async () => {
    const old = makeEntry();
    const newer = makeEntry({ projectId: 'proj_b', timestamp: NOW + 1, data: { id: 'new' } });
    await journal.begin(old);
    await journal.attemptRecovery(async () => {
      await journal.begin(newer);
      return true;
    });
    await expect(journal.read()).resolves.toEqual(newer);
  });

  it('does not stamp or dismiss an entry that has been replaced', async () => {
    const old = makeEntry();
    const newer = makeEntry({ projectId: 'proj_b', timestamp: NOW + 1 });
    await journal.begin(old);
    await journal.begin(newer);
    await expect(journal.recordRecoveryAttempt(old)).rejects.toBeInstanceOf(RecoveryJournalChangedError);
    await expect(journal.commitIfCurrent(old)).resolves.toBe(false);
    await expect(journal.read()).resolves.toEqual(newer);
  });

  it('reports a failed dismissal write without losing the recovery entry', async () => {
    const entry = makeEntry();
    await journal.begin(entry);
    disk.failWrites = true;
    await expect(journal.commitIfCurrent(entry)).rejects.toThrow('disk unavailable');
    disk.failWrites = false;
    await expect(journal.read()).resolves.toEqual(entry);
  });
});
