import { File, Paths } from 'expo-file-system';

/** Write binary PNG bytes using the current Expo API and verify persistence. */
export async function writeImageArtifact(bytes: Uint8Array, filename: string): Promise<string> {
  if (bytes.length === 0) throw new Error('The export encoder returned an empty image.');
  if (!/^[A-Za-z0-9_-]+\.png$/.test(filename)) throw new Error('Invalid image export filename.');
  const file = new File(Paths.cache, filename);
  try {
    file.create({ overwrite: true });
    file.write(bytes);
    if (!file.exists || file.size !== bytes.length) throw new Error('The exported image could not be saved completely.');
    return file.uri;
  } catch (error) {
    if (file.exists) {
      try { file.delete(); } catch { /* An incomplete cache artifact is never returned. */ }
    }
    throw error;
  }
}
