import { AUTH_SESSION_STORAGE_KEY, fetchJson } from '../http';
import type { UploadedMedia, UploadFolder } from './uploads';

const PART_BYTES = 8 * 1024 * 1024;
const STORE_KEY = 'thryftverse.upload.multipart.v1';
type SavedJob = { ownerId: string; folder: UploadFolder; fingerprint: string; sessionId: string; fileName: string; contentType: string; sizeBytes: number; lastModified: number; partSize: number; partCount: number; expiresAt: string; completed: Record<string, string> };
type PartUrl = { url: string; partNumber: number; expiresInSeconds: number };
type Init = { ok: boolean; sessionId: string; partSize: number; partCount: number; expiresAt: string; presignedParts: PartUrl[] };

export function mediaKindFromContentType(contentType: string): 'image' | 'video' | 'audio' | 'document' {
  if (contentType.startsWith('video/')) return 'video';
  if (contentType.startsWith('audio/')) return 'audio';
  if (contentType.startsWith('image/')) return 'image';
  return 'document';
}

function readJobs(): SavedJob[] {
  const parsed = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as unknown;
  if (!Array.isArray(parsed)) throw new Error('Saved upload recovery data is invalid. Clear the stale upload and start again.');
  return parsed as SavedJob[];
}
function writeJobs(jobs: SavedJob[]) { const serialized = JSON.stringify(jobs); localStorage.setItem(STORE_KEY, serialized); if (localStorage.getItem(STORE_KEY) !== serialized) throw new Error('Upload recovery could not be saved in this browser.'); }
function ownerId(): string {
  try { const session = JSON.parse(localStorage.getItem(AUTH_SESSION_STORAGE_KEY) ?? 'null') as { userId?: unknown } | null; return typeof session?.userId === 'string' ? session.userId : 'guest'; }
  catch { return 'guest'; }
}
async function fileFingerprint(file: File): Promise<string> {
  const sampleBytes = 1024 * 1024;
  const head = new Uint8Array(await file.slice(0, sampleBytes).arrayBuffer());
  const tail = new Uint8Array(await file.slice(Math.max(0, file.size - sampleBytes)).arrayBuffer());
  const material = new Uint8Array(head.length + tail.length + 8);
  material.set(head, 0); material.set(tail, head.length);
  new DataView(material.buffer).setUint32(material.length - 8, file.lastModified >>> 0);
  new DataView(material.buffer).setUint32(material.length - 4, file.size >>> 0);
  const digest = await crypto.subtle.digest('SHA-256', material);
  return `${file.name}:${file.type}:${file.size}:${file.lastModified}:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}
function ensureRecoveryStorage() { const current = localStorage.getItem(STORE_KEY); localStorage.setItem(STORE_KEY, current ?? '[]'); if (localStorage.getItem(STORE_KEY) !== (current ?? '[]')) throw new Error('Enable browser storage before starting a resumable upload.'); }
function putPart(url: string, blob: Blob, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest(); xhr.open('PUT', url); xhr.timeout = 120000;
    xhr.onload = () => { if (xhr.status < 200 || xhr.status >= 300) return reject(new Error(`Upload part failed (${xhr.status})`)); const etag = xhr.getResponseHeader('ETag'); if (!etag) return reject(new Error('Upload storage did not return an ETag; resume is unavailable for this storage configuration.')); resolve(etag); };
    xhr.onerror = () => reject(new Error('Upload part failed')); xhr.ontimeout = () => reject(new Error('Upload part timed out'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    const abort = () => xhr.abort(); signal?.addEventListener('abort', abort, { once: true });
    xhr.onloadend = () => signal?.removeEventListener('abort', abort); xhr.send(blob);
  });
}
async function partUrls(sessionId: string, partNumbers: number[], signal?: AbortSignal): Promise<PartUrl[]> {
  const result = await fetchJson<{ presignedParts: PartUrl[] }>(`/uploads/multipart/${encodeURIComponent(sessionId)}/parts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ partNumbers }) }, { signal });
  return result.presignedParts ?? [];
}

/** Upload and persist confirmed ETags. If interrupted, call resumeMultipartMediaFile
 * with the same reselected File; completed parts are skipped. */
export async function uploadMultipartMediaFile(file: File, folder: UploadFolder, onProgress?: (ratio: number | null) => void, signal?: AbortSignal): Promise<UploadedMedia> {
  ensureRecoveryStorage();
  const currentOwner = ownerId();
  const fingerprint = `${folder}:${await fileFingerprint(file)}`;
  const existing = readJobs();
  const expired = existing.filter((job) => job.ownerId === currentOwner && Date.parse(job.expiresAt) <= Date.now());
  if (expired.length) {
    writeJobs(existing.filter((job) => !expired.some((row) => row.sessionId === job.sessionId)));
    await Promise.all(expired.map((job) => fetchJson(`/uploads/multipart/${encodeURIComponent(job.sessionId)}/abort`, { method: 'POST' }).catch(() => undefined)));
  }
  const resumable = readJobs().find((job) => job.ownerId === currentOwner && job.fingerprint === fingerprint && Date.parse(job.expiresAt) > Date.now());
  if (resumable) {
    try { return await resumeMultipartMediaFile(file, resumable.sessionId, onProgress, signal); }
    catch (error) { if (signal?.aborted) await abortMultipartMediaUpload(resumable.sessionId).catch(() => {}); throw error; }
  }
  const init = await fetchJson<Init>('/uploads/multipart/initiate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fileName: file.name, contentType: file.type || 'application/octet-stream', sizeBytes: file.size, partSize: PART_BYTES, folder }) }, { signal });
  const job: SavedJob = { ownerId: currentOwner, folder, fingerprint, sessionId: init.sessionId, fileName: file.name, contentType: file.type || 'application/octet-stream', sizeBytes: file.size, lastModified: file.lastModified, partSize: init.partSize, partCount: init.partCount, expiresAt: init.expiresAt, completed: {} };
  const jobs = readJobs(); jobs.push(job);
  try { writeJobs(jobs); }
  catch (error) { await fetchJson(`/uploads/multipart/${encodeURIComponent(job.sessionId)}/abort`, { method: 'POST' }).catch(() => {}); throw error; }
  try { return await resumeMultipartMediaFile(file, job.sessionId, onProgress, signal); }
  catch (error) { if (signal?.aborted) await abortMultipartMediaUpload(job.sessionId).catch(() => {}); throw error; }
}

export async function resumeMultipartMediaFile(file: File, sessionId: string, onProgress?: (ratio: number | null) => void, signal?: AbortSignal): Promise<UploadedMedia> {
  const jobs = readJobs();
  const job = jobs.find((entry) => entry.sessionId === sessionId);
  if (!job) throw new Error('Upload session details are unavailable in this browser. Select the original file and restart the upload.');
  if (job.ownerId !== ownerId() || `${job.folder}:${await fileFingerprint(file)}` !== job.fingerprint || file.lastModified !== job.lastModified) throw new Error('Select the same file from the same account to resume this upload.');
  if (Date.parse(job.expiresAt) <= Date.now()) throw new Error('Upload session expired. Start a new upload.');
  const pending = Array.from({ length: job.partCount }, (_, i) => i + 1).filter((number) => !job.completed[String(number)]);
  for (let offset = 0; offset < pending.length; offset += 100) {
    const batch = pending.slice(offset, offset + 100);
    const urls = await partUrls(sessionId, batch, signal);
    for (const part of urls) {
      if (signal?.aborted) throw new DOMException('Upload cancelled', 'AbortError');
      const start = (part.partNumber - 1) * job.partSize;
      const etag = await putPart(part.url, file.slice(start, Math.min(file.size, start + job.partSize)), signal);
      job.completed[String(part.partNumber)] = etag;
      const current = readJobs().map((row) => row.sessionId === sessionId ? job : row);
      try { writeJobs(current); }
      catch (error) { await abortMultipartMediaUpload(sessionId).catch(() => {}); throw error; }
      onProgress?.(Object.keys(job.completed).length / job.partCount);
    }
  }
  const parts = Object.entries(job.completed).map(([partNumber, etag]) => ({ partNumber: Number(partNumber), etag })).sort((a, b) => a.partNumber - b.partNumber);
  const result = await fetchJson<{ finalizationId: string; objectKey: string; publicUrl: string; sizeBytes: number; contentType: string; mediaAsset?: { id?: string } | null }>(`/uploads/multipart/${encodeURIComponent(sessionId)}/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parts }) }, { signal });
  writeJobs(readJobs().filter((row) => row.sessionId !== sessionId));
  return { publicUrl: result.publicUrl, objectKey: result.objectKey, finalizationId: result.finalizationId, mediaAssetId: result.mediaAsset?.id ?? null, mediaKind: mediaKindFromContentType(result.contentType), width: null, height: null, blurhash: null, contentType: result.contentType, sizeBytes: result.sizeBytes };
}

export async function listResumableMultipartUploads(): Promise<Array<Pick<SavedJob, 'sessionId' | 'fileName' | 'sizeBytes' | 'expiresAt' | 'completed'>>> {
  return readJobs().filter((job) => Date.parse(job.expiresAt) > Date.now()).map(({ sessionId, fileName, sizeBytes, expiresAt, completed }) => ({ sessionId, fileName, sizeBytes, expiresAt, completed }));
}

export async function abortMultipartMediaUpload(sessionId: string): Promise<void> {
  await fetchJson(`/uploads/multipart/${encodeURIComponent(sessionId)}/abort`, { method: 'POST' });
  writeJobs(readJobs().filter((job) => job.sessionId !== sessionId));
}
