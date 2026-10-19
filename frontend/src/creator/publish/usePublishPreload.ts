// ── Send-surface preload ────────────────────────────────────────────
// `send_to_preload` parity (research §B.3): the send surface preloads
// the data it needs *before* the user taps Share, instead of fetching
// lazily inside the send.
//
// Today the only lazy fetch on the publish path is the server document
// row's save metadata (lock_version / document_hash / head_revision),
// which saveWorkingDocumentToServer discovers mid-publish via the
// create → 428 → fetch → update dance. Priming it on sheet open turns
// the common case (document already saved server-side) into a single
// conditional update, and discovers a deleted row before send, not
// during it.
//
// Honesty constraints:
//   - A 404 primes nothing — the send's create path already handles a
//     missing row; the ref is left null (and cleared if a previous
//     session value is now stale).
//   - Only primes when no save metadata exists this session. Once a
//     save has landed, the stored lock_version IS the concurrency
//     contract — overwriting it with a later fetch would mask a real
//     concurrent-edit conflict that the 409 → conflict UI is supposed
//     to surface.
import { useEffect, type MutableRefObject } from 'react';
import { fetchCreatorDocument } from '../../services/creatorDocumentsApi';
import type { CreatorDocumentSaveResult } from '../../services/creatorDocumentsApi';
import { ApiRequestError } from '../../lib/apiClient';

export interface PublishPreloadParams {
  /** Whether the publish sheet is currently open. */
  visible: boolean;
  documentId: string;
  serverDocMetaRef: MutableRefObject<CreatorDocumentSaveResult | null>;
}

export function usePublishPreload({
  visible,
  documentId,
  serverDocMetaRef }: PublishPreloadParams) {
  useEffect(() => {
    if (!visible) return;
    if (serverDocMetaRef.current !== null) return;
    let cancelled = false;
    void (async () => {
      try {
        const fresh = await fetchCreatorDocument(documentId);
        // Never overwrite metadata a save wrote while this fetch was
        // in flight — that value is newer than ours by definition.
        if (cancelled || serverDocMetaRef.current !== null) return;
        serverDocMetaRef.current = {
          documentId: fresh.documentId,
          lockVersion: fresh.lockVersion,
          documentHash: fresh.documentHash,
          headRevision: fresh.headRevision,
          updatedAt: fresh.updatedAt,
        };
      } catch (err) {
        if (cancelled) return;
        // The server row was deleted since the last save — clear stale
        // metadata so the send takes the create path rather than a
        // guaranteed-404 update.
        if (err instanceof ApiRequestError && err.status === 404) {
          serverDocMetaRef.current = null;
        }
        // Any other failure leaves the ref untouched — the send's own
        // save path stays authoritative.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, documentId, serverDocMetaRef]);
}
