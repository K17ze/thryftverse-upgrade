import { vi } from 'vitest';

/**
 * Test harness surface for `expo-file-system/legacy`.
 *
 * Why it exists: the real package's FileSystem module reaches React Native
 * through Node's loader and cannot be parsed there, so every suite that
 * renders a component importing the wallet ledger CSV export
 * (services/walletLedgerExport.ts) failed to collect with
 * `SyntaxError: Unexpected token 'typeof'` before a single assertion ran.
 *
 * What it is: the honest answer for a test environment — there is no device
 * file storage here. `cacheDirectory` is null, which is the state the
 * export's own guard turns into a named failure ("Device file storage is
 * unavailable"); `writeAsStringAsync` exists so the module's shape is
 * complete and a test that needs real write behaviour mocks the module
 * itself (as the wallet export's tests do). Nothing here pretends to write
 * to a disk, and no filesystem behaviour is verified by it.
 */
export const cacheDirectory: string | null = null;

export const EncodingType = {
  UTF8: 'utf8',
} as const;

export const writeAsStringAsync = vi.fn(async () => undefined);

export default {
  cacheDirectory,
  EncodingType,
  writeAsStringAsync,
};