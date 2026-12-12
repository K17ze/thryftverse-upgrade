import { useCallback, useEffect, useRef, useState } from 'react';
import type { CreatorDocument } from '../projectStore/composition';
import { CreatorDraftService } from '../projectStore/drafts';
import { CreatorAnalytics } from '../../shared/creatorAnalytics';
import { createStableId } from '../../../utils/createStableId';
import { getTemplateById } from '../templates';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope } from '../../../lib/accountScope';
import type { AccountScope } from '../../../lib/accountScope';
import type { CreatorDraftStorageOrigin } from '../projectStore/draftStorage';

export interface UseDocumentBootstrapOptions {
  initialType: 'look' | 'poster';
  draftId?: string;
  draftOrigin?: CreatorDraftStorageOrigin;
  templateId?: string;
  sourceDocumentId?: string;
  setDocument: (doc: CreatorDocument) => void;
}

export interface UseDocumentBootstrap {
  isLoadingDraft: boolean;
  /** Set when a draft load failed on mount (corrupt/missing). null otherwise. */
  draftError: string | null;
  /** Clear the draft error and retry loading the given draft id. */
  retryDraftLoad: (id: string) => void;
  loadDraft: (id: string) => Promise<boolean>;
}

/**
 * Resume-verdict → user-facing error text. `resumeDraft` returns a typed
 * verdict instead of conflating missing/corrupt behind null: pending
 * deletion and quarantine are different sentences than "not found".
 */
function draftOpenError(result: { status: string; reason: string }, t: (key: string) => string): string {
  if (result.reason === 'pending-deletion') {
    return t('bootstrap.pendingDeletion');
  }
  if (result.status === 'quarantined') {
    return t('bootstrap.quarantined');
  }
  return t('bootstrap.openFailed');
}

async function resumeRouteDraft(id: string, scope: AccountScope, origin?: CreatorDraftStorageOrigin) {
  if (!origin) return CreatorDraftService.resumeDraft(id);
  const { createCreatorDraftStorage } = await import('../projectStore/draftStorage');
  return createCreatorDraftStorage(scope, origin).resumeDraft(id);
}

/**
 * Mount-time document bootstrap: analytics session start plus the
 * draft / template / remix-source loading chain (priority:
 * draftId > templateId > sourceDocumentId).
 */
export function useDocumentBootstrap({
  initialType,
  draftId,
  draftOrigin,
  templateId,
  sourceDocumentId,
  setDocument,
}: UseDocumentBootstrapOptions): UseDocumentBootstrap {
  const { t } = useAppTranslation('creator');
  const [isLoadingDraft, setIsLoadingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const requestEpochRef = useRef(0);
  const mountedRef = useRef(false);
  const loadingRef = useRef(false);

  const setLoading = useCallback((loading: boolean) => {
    loadingRef.current = loading;
    setIsLoadingDraft(loading);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestEpochRef.current += 1;
    };
  }, []);

  useEffect(() => {
    CreatorAnalytics.sessionStart(initialType);
  }, [initialType]);

  // A read from the previous identity is fenced below; also release its
  // loading/error presentation immediately so an account switch cannot
  // leave the editor stuck behind a stale resume spinner.
  useEffect(() => subscribeAccountScope(() => {
    const openingWasInterrupted = loadingRef.current;
    requestEpochRef.current += 1;
    setLoading(false);
    if (openingWasInterrupted) setDraftError(t('bootstrap.openFailed'));
  }), [setLoading, t]);

  // Load draft on mount if draftId is provided
  useEffect(() => {
    if (!draftId) return;
    let cancelled = false;
    const requestEpoch = ++requestEpochRef.current;
    const accountScope = getAccountScope();
    const isCurrent = () => mountedRef.current && !cancelled
      && requestEpochRef.current === requestEpoch && isAccountScopeCurrent(accountScope);
    setLoading(true);
    setDraftError(null);
    // resumeDraft — not loadDraft — is the open path: it refuses drafts
    // pending deletion, flags unrecoverable payloads in the index, and
    // stamps lastOpenedAt so listDrafts recency ordering actually moves.
    resumeRouteDraft(draftId, accountScope, draftOrigin).then((result) => {
      if (!isCurrent()) return;
      if (!result.resumable || !result.document) {
        setDraftError(draftOpenError(result, t));
        return;
      }
      setDocument(result.document);
      CreatorAnalytics.draftLoad(result.document.type);
    }).catch(() => {
      // Corrupt or missing draft — stay with empty document
      if (isCurrent()) setDraftError(t('bootstrap.loadFailed'));
    }).finally(() => {
      if (isCurrent()) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [draftId, draftOrigin, setDocument, setLoading]);

  // Load template on mount if templateId is provided (and no draftId takes priority)
  useEffect(() => {
    if (!templateId || draftId) return;
    const template = getTemplateById(templateId);
    if (template) {
      const doc = template.build();
      setDocument(doc);
    }
  }, [templateId, draftId, setDocument]);

  // Load source document for remix if sourceDocumentId is provided
  useEffect(() => {
    if (!sourceDocumentId || draftId || templateId) return;
    let cancelled = false;
    const requestEpoch = ++requestEpochRef.current;
    const accountScope = getAccountScope();
    const isCurrent = () => mountedRef.current && !cancelled
      && requestEpochRef.current === requestEpoch && isAccountScopeCurrent(accountScope);
    setLoading(true);
    setDraftError(null);
    CreatorDraftService.loadDraft(sourceDocumentId).then((sourceDoc) => {
      // Published sources are loaded by the Look API owner. A missing local
      // source is not evidence that the published look is unavailable.
      if (!isCurrent() || !sourceDoc) return;
      if (!sourceDoc.metadata.allowRemix) return;
      const remixedDoc: CreatorDocument = {
        ...sourceDoc,
        id: createStableId('doc'),
        metadata: {
          ...sourceDoc.metadata,
          sourceDocumentId: sourceDoc.id,
          sourceCreatorId: sourceDoc.metadata.sourceCreatorId,
          allowRemix: false,
          title: t('bootstrap.recreatedTitle', { title: sourceDoc.metadata.title || t('bootstrap.untitled') }),
        },
        updatedAt: new Date().toISOString(),
      };
      setDocument(remixedDoc);
    }).catch(() => {
      // Source not found — stay with empty document
      if (isCurrent()) setDraftError(t('bootstrap.loadFailed'));
    }).finally(() => {
      if (isCurrent()) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [sourceDocumentId, draftId, templateId, setDocument, setLoading]);

  // Retry a failed draft load: clears the error, sets loading, and re-attempts.
  const retryDraftLoad = useCallback((id: string) => {
    const accountScope = getAccountScope();
    const requestEpoch = ++requestEpochRef.current;
    const isCurrent = () => mountedRef.current && requestEpochRef.current === requestEpoch
      && isAccountScopeCurrent(accountScope);
    setDraftError(null);
    setLoading(true);
    if (id === sourceDocumentId && !draftId && !templateId) {
      CreatorDraftService.loadDraft(id).then((sourceDoc) => {
        if (!isCurrent()) return;
        if (!sourceDoc?.metadata.allowRemix) {
          setDraftError(t('bootstrap.openFailed'));
          return;
        }
        setDocument({
          ...sourceDoc,
          id: createStableId('doc'),
          metadata: {
            ...sourceDoc.metadata,
            sourceDocumentId: sourceDoc.id,
            sourceCreatorId: sourceDoc.metadata.sourceCreatorId,
            allowRemix: false,
            title: t('bootstrap.recreatedTitle', { title: sourceDoc.metadata.title || t('bootstrap.untitled') }),
          },
          updatedAt: new Date().toISOString(),
        });
      }).catch(() => {
        if (isCurrent()) setDraftError(t('bootstrap.loadFailed'));
      }).finally(() => {
        if (isCurrent()) setLoading(false);
      });
      return;
    }
    resumeRouteDraft(id, accountScope, id === draftId ? draftOrigin : undefined).then((result) => {
      if (!isCurrent()) return;
      if (result.resumable && result.document) {
        setDocument(result.document);
        CreatorAnalytics.draftLoad(result.document.type);
      } else {
        setDraftError(draftOpenError(result, t));
      }
    }).catch(() => {
      if (isCurrent()) setDraftError(t('bootstrap.loadFailed'));
    }).finally(() => {
      if (isCurrent()) setLoading(false);
    });
  }, [draftId, draftOrigin, setDocument, setLoading, sourceDocumentId, t, templateId]);

  const loadDraft = useCallback(async (id: string): Promise<boolean> => {
    const accountScope = getAccountScope();
    const requestEpoch = ++requestEpochRef.current;
    const isCurrent = () => mountedRef.current && requestEpochRef.current === requestEpoch
      && isAccountScopeCurrent(accountScope);
    setDraftError(null);
    setLoading(true);
    try {
      const result = await CreatorDraftService.resumeDraft(id);
      if (!isCurrent()) return false;
      if (result.resumable && result.document) {
        setDocument(result.document);
        return true;
      }
      setDraftError(draftOpenError(result, t));
      return false;
    } catch {
      if (isCurrent()) setDraftError(t('bootstrap.loadFailed'));
      return false;
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [setDocument, setLoading, t]);

  return {
    isLoadingDraft,
    draftError,
    retryDraftLoad,
    loadDraft,
  };
}
