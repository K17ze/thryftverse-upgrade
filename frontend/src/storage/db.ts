/**
 * op-sqlite database provider for the Thryftverse local store.
 *
 * Opens an owner-specific database via the JSI-direct op-sqlite binding
 * and runs migrations on first open. Handles are cached per owner;
 * `getDb()` returns the current owner's instance and throws if the native
 * binding is unavailable (web / Expo Go without a custom dev client). Callers
 * that cannot guarantee a native build should guard with `isDbAvailable()`.
 *
 * The store is intentionally separate from the MMKV layer (`mmkv.ts`), which
 * remains the home for small, synchronous key-value preferences. SQLite is
 * the source of truth for structured, queryable, offline-first data.
 */

import { Platform } from 'react-native';
import {
  openDB,
  type OPSQLiteDatabase,
  type OpenDBOptions,
} from '@op-engineering/op-sqlite';
import { CURRENT_SCHEMA_VERSION, DB_PRAGMAS } from './schema';
import { runMigrations } from './migrations';
import { getAccountScope, isAccountScopeCurrent } from '../lib/accountScope';
type AccountScope = ReturnType<typeof getAccountScope>;

// The historical `thryftverse.db` is intentionally not opened here. It has no
// trustworthy owner metadata, so treating it as the current user's database
// could expose one account's offline cache or queued writes to another.
export function getAccountDatabaseName(scope: AccountScope): string {
  if (scope.ownerId === null) return 'thryftverse.guest.db';
  // URI encoding is deterministic and collision-free for arbitrary account
  // identifiers, while keeping path separators out of the SQLite filename.
  return `thryftverse.user.${encodeURIComponent(scope.ownerId)}.db`;
}

const dbInstances = new Map<string, OPSQLiteDatabase>();
const dbOpenPromises = new Map<string, Promise<OPSQLiteDatabase>>();
let dbUnavailable = false;

function assertCurrentScope(scope: AccountScope): void {
  if (!isAccountScopeCurrent(scope)) {
    throw new Error('[thryftverse.db] Account changed while opening or using the local store.');
  }
}

/**
 * Whether the op-sqlite native binding is linked and a local SQLite store
 * can be opened. Returns `false` on web and on any platform where the JSI
 * module failed to load. Call this before `getDb()` in cross-platform code.
 */
export function isDbAvailable(): boolean {
  if (Platform.OS === 'web') return false;
  if (dbUnavailable) return false;
  // If the DB is already open or opening, it's available.
  if (dbInstances.size > 0 || dbOpenPromises.size > 0) return true;
  // On native platforms, op-sqlite's openDB is a JSI function that exists
  // only when the native module is linked. If the import resolved but the
  // function is undefined, the native binding is not linked (e.g. Expo Go).
  return typeof openDB === 'function';
}

/**
 * Open (or return the already-open) database instance. On first open this
 * applies connection pragmas and runs pending migrations. The result is
 * cached — subsequent calls return the same instance without re-migrating.
 *
 * @throws if op-sqlite is not linked (web / Expo Go). Guard with
 *         `isDbAvailable()` first when the caller cannot tolerate a throw.
 */
export async function getDb(scope: AccountScope = getAccountScope()): Promise<OPSQLiteDatabase> {
  assertCurrentScope(scope);
  const dbName = getAccountDatabaseName(scope);
  const cached = dbInstances.get(dbName);
  if (cached) return cached;
  const opening = dbOpenPromises.get(dbName);
  if (opening) {
    const db = await opening;
    assertCurrentScope(scope);
    return db;
  }
  if (Platform.OS === 'web') {
    dbUnavailable = true;
    throw new Error('[thryftverse.db] op-sqlite is not available on web.');
  }

  // Guard: if the op-sqlite native binding is not linked (e.g. Expo Go
  // without a custom dev client), openDB is undefined. Throw a clean error
  // instead of a confusing "undefined is not a function" TypeError.
  if (typeof openDB !== 'function') {
    dbUnavailable = true;
    throw new Error('[thryftverse.db] op-sqlite native binding is not linked.');
  }

  const dbOpenPromise = openDbInternal(dbName, scope);
  dbOpenPromises.set(dbName, dbOpenPromise);
  try {
    const db = await dbOpenPromise;
    dbInstances.set(dbName, db);
    assertCurrentScope(scope);
    return db;
  } catch (error) {
    const accountChanged = error instanceof Error && error.message.includes('Account changed');
    dbOpenPromises.delete(dbName);
    // A completed handle belongs to this owner-specific file and remains
    // safe to cache even if this particular caller became stale while the
    // migration promise was pending. A newer same-owner caller may already
    // be awaiting the shared open promise.
    if (!accountChanged) dbUnavailable = true;
    throw error;
  } finally {
    dbOpenPromises.delete(dbName);
  }
}

async function openDbInternal(dbName: string, scope: AccountScope): Promise<OPSQLiteDatabase> {
  assertCurrentScope(scope);
  const options: OpenDBOptions = {
    name: dbName,
    journalMode: 'WAL',
    enableChangeListener: false,
  };

  const db = openDB(options);

  // Apply connection pragmas. op-sqlite executes these synchronously via JSI.
  for (const statement of DB_PRAGMAS.trim().split(';')) {
    const trimmed = statement.trim();
    if (trimmed.length > 0) {
      db.execute(trimmed);
    }
  }

  // Run migrations (idempotent — no-ops when already at CURRENT_SCHEMA_VERSION).
  await runMigrations(db);

  return db;
}

/**
 * Close the database and reset the cached instance. Intended for tests and
 * explicit teardown — production code keeps the DB open for the app lifetime.
 */
export function closeDb(): void {
  for (const db of dbInstances.values()) {
    try {
      db.close();
    } catch {
      // Best-effort close.
    }
  }
  dbInstances.clear();
  dbOpenPromises.clear();
  dbUnavailable = false;
}

/**
 * The current schema version this provider targets. Exposed for diagnostics.
 */
export const TARGET_SCHEMA_VERSION = CURRENT_SCHEMA_VERSION;
