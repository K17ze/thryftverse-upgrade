import * as FileSystem from 'expo-file-system/legacy';
import Share from 'react-native-share';

/**
 * Two-factor backup-code export — the one-time display's escape hatch from
 * the clipboard, sharing the file grammar the Co-Own statements export
 * established (services/coOwnStatements.ts) and the wallet ledger export
 * copied (services/walletLedgerExport.ts): cache directory → UTF-8 write →
 * share sheet with `failOnCancel: false`.
 *
 * Honesty boundary: this exports the codes the caller holds — the set the
 * server just returned and will never show again. The file content states
 * that in its header, so an artifact re-opened months later still carries
 * the truth about what it is (each code works once; the server cannot
 * re-display this list).
 */

/** The export file's name. Fixed — the codes carry no dates to scope by,
 *  and the header inside states what the file is. */
export function twoFactorRecoveryFilename(): string {
  return 'thryftverse-recovery-codes.txt';
}

/**
 * Write the recovery codes as a plain-text file and open the share sheet.
 * Resolves when the sheet has been handed off (a cancelled share is not an
 * error — `failOnCancel: false`); rejects when the file could not be written
 * or shared, which the caller surfaces through its own error channel.
 */
export async function shareTwoFactorRecoveryCodes(codes: string[]): Promise<void> {
  if (codes.length === 0) {
    // Nothing to export — the caller hides the action on an empty set; this
    // is the second gate, not the first.
    throw new Error('There are no recovery codes to export');
  }
  const directory = FileSystem.cacheDirectory;
  if (!directory) throw new Error('Device file storage is unavailable');
  const filename = twoFactorRecoveryFilename();
  // Plain text, one code per line, header line states the one-use truth.
  const content = [
    'Thryftverse recovery codes',
    'Each code works once. These codes cannot be shown again after you leave this screen.',
    '',
    ...codes,
    '',
  ].join('\n');
  const path = `${directory}${filename}`;
  await FileSystem.writeAsStringAsync(path, content, { encoding: FileSystem.EncodingType.UTF8 });
  await Share.open({ url: path, type: 'text/plain', filename, failOnCancel: false });
}