/**
 * lutFileImport — device file pick + read for `.cube` LUT import.
 *
 * Kept separate from lutCube.ts so the pure parser stays dependency-free:
 * expo modules are loaded dynamically only when the user actually taps
 * Import, which also keeps them out of test bundles and web fallbacks.
 */

export type CubeLutFileResult =
  | { kind: 'cancelled' }
  | { kind: 'too-large' }
  /** Picker or file-system failure — surface generic error copy. */
  | { kind: 'error' }
  | { kind: 'ok'; text: string; name: string };

/** `.cube` files are text; cap the read so a wrong huge file can't stall
 *  the importer. A 65³ LUT is ~6 MB of text, so 32 MB is generous headroom. */
const MAX_CUBE_FILE_BYTES = 32 * 1024 * 1024;

export async function pickCubeLutFile(): Promise<CubeLutFileResult> {
  try {
    const DocumentPicker = await import('expo-document-picker');
    const result = await DocumentPicker.getDocumentAsync({
      // `.cube` has no registered MIME type on most platforms — let the
      // picker show every file rather than silently filtering to nothing.
      type: '*/*',
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled || !result.assets?.length) return { kind: 'cancelled' };
    const asset = result.assets[0]!;
    if (typeof asset.size === 'number' && asset.size > MAX_CUBE_FILE_BYTES) {
      return { kind: 'too-large' };
    }
    const FileSystem = await import('expo-file-system/legacy');
    const text = await FileSystem.readAsStringAsync(asset.uri, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    return { kind: 'ok', text, name: asset.name };
  } catch {
    return { kind: 'error' };
  }
}
