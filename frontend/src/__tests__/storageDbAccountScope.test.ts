import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { openDbMock, runMigrationsMock } = vi.hoisted(() => ({
  openDbMock: vi.fn(),
  runMigrationsMock: vi.fn(),
}));

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('@op-engineering/op-sqlite', () => ({ openDB: (...args: unknown[]) => openDbMock(...args) }));
vi.mock('../storage/migrations', () => ({ runMigrations: (...args: unknown[]) => runMigrationsMock(...args) }));

import { getAccountScope, setAccountScope } from '../lib/accountScope';
import { closeDb, getAccountDatabaseName, getDb } from '../storage/db';

describe('account scoped SQLite provider', () => {
  beforeEach(() => {
    closeDb();
    setAccountScope(null);
    vi.clearAllMocks();
    openDbMock.mockImplementation((options: { name: string }) => ({
      name: options.name,
      execute: vi.fn(),
      transaction: vi.fn(),
      close: vi.fn(),
    }));
    runMigrationsMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    closeDb();
    setAccountScope(null);
  });

  it('keeps legacy data quarantined and assigns separate files to guest and each owner', () => {
    expect(getAccountDatabaseName({ ownerId: null, generation: 0 })).toBe('thryftverse.guest.db');
    expect(getAccountDatabaseName({ ownerId: 'account/a', generation: 1 })).toBe('thryftverse.user.account%2Fa.db');
    expect(getAccountDatabaseName({ ownerId: 'account-b', generation: 1 })).toBe('thryftverse.user.account-b.db');
    expect(openDbMock).not.toHaveBeenCalled();
  });

  it('rejects an open started for the prior account after a switch during migrations', async () => {
    let finishMigrations!: () => void;
    runMigrationsMock.mockImplementationOnce(() => new Promise<void>((resolve) => { finishMigrations = resolve; }));

    setAccountScope('account-a');
    const openingA = getDb();
    await Promise.resolve();
    expect(openDbMock).toHaveBeenCalledWith(expect.objectContaining({ name: 'thryftverse.user.account-a.db' }));

    setAccountScope('account-b');
    finishMigrations();
    await expect(openingA).rejects.toThrow('Account changed');

    const dbB = await getDb();
    expect(dbB).toBeTruthy();
    expect(openDbMock).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'thryftverse.user.account-b.db' }));
    expect(getAccountScope().ownerId).toBe('account-b');
  });
});
