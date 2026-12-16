import { vi } from 'vitest';

/**
 * Test harness surface for `react-native-share`.
 *
 * Why it exists: the real package's entry pulls its React Native component
 * tree (Button, Overlay, ShareAsset) through Node's loader, which cannot
 * parse React Native's Flow source — every suite that renders a component
 * importing the wallet ledger CSV export (services/walletLedgerExport.ts)
 * failed to collect before a single assertion ran.
 *
 * What it is: a recorded call. A test environment has no share sheet, so
 * `open` resolves and records what the app asked to share; the wallet
 * export's own tests mock the module to assert the exact share-sheet
 * arguments. Nothing here presents a sheet, and no sharing behaviour is
 * verified by it.
 */
export const open = vi.fn(async () => undefined);

export default {
  open,
};