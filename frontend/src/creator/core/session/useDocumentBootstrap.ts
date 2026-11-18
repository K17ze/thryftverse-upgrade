import { useCallback, useEffect, useState } from 'react';
import type { CreatorDocument } from '../projectStore/composition';
import { CreatorDraftService } from '../projectStore/drafts';
import { CreatorAnalytics } from '../../shared/creatorAnalytics';
import { createStableId } from '../../../utils/createStableId';
import { getTemplateById } from '../templates';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export interface UseDocumentBootstrapOptions {
  initialType: 'look' | 'poster';
  draftId?: string;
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

/**
 * Mount-time document bootstrap: analytics session start plus the
 * draft / template / remix-source loading chain (priority:
 * draftId > templateId > sourceDocumentId).
 */
export function useDocumentBootstrap({
  initialType,
  draftId,
  templateId,
  sourceDocumentId,
  setDocument,
}: UseDocumentBootstrapOptions): UseDocumentBootstrap {
  const { t } = useAppTranslation('creator');
  const [isLoadingDraft, setIsLoadingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);

  useEffect(() => {
    CreatorAnalytics.sessionStart(initialType);
  }, [initialType]);

  // Load draft on mount if draftId is provided
  useEffect(() => {
    if (!draftId) return;
    let cancelled = false;
    setIsLoadingDraft(true);
    setDraftError(null);
    // resumeDraft — not loadDraft — is the open path: it refuses drafts
    // pending deletion, flags unrecoverable payloads in the index, and
    // stamps lastOpenedAt so listDrafts recency ordering actually moves.
    CreatorDraftService.resumeDraft(draftId).then((result) => {
      if (cancelled) return;
      if (!result.resumable || !result.document) {
        setDraftError(draftOpenError(result, t));
        return;
      }
      setDocument(result.document);
      CreatorAnalytics.draftLoad(result.document.type);
    }).catch(() => {
      // Corrupt or missing draft — stay with empty document
      if (!cancelled) setDraftError(t('bootstrap.loadFailed'));
    }).finally(() => {
      if (!cancelled) setIsLoadingDraft(false);
    });
    return () => { cancelled = true; };
  }, [draftId, setDocument]);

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
    setIsLoadingDraft(true);
    setDraftError(null);
    CreatorDraftService.loadDraft(sourceDocumentId).then((sourceDoc) => {
      // Published sources are loaded by the Look API owner. A missing local
      // source is not evidence that the published look is unavailable.
      if (cancelled || !sourceDoc) return;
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
      if (!cancelled) setDraftError(t('bootstrap.loadFailed'));
    }).finally(() => {
      if (!cancelled) setIsLoadingDraft(false);
    });
    return () => { cancelled = true; };
  }, [sourceDocumentId, draftId, templateId, setDocument]);

  // Retry a failed draft load: clears the error, sets loading, and re-attempts.
  const retryDraftLoad = useCallback((id: string) => {
    setDraftError(null);
    setIsLoadingDraft(true);
    CreatorDraftService.resumeDraft(id).then((result) => {
      if (result.resumable && result.document) {
        setDocument(result.document);
        CreatorAnalytics.draftLoad(result.document.type);
      } else {
        setDraftError(draftOpenError(result, t));
      }
    }).catch(() => {
      setDraftError(t('bootstrap.loadFailed'));
    }).finally(() => {
      setIsLoadingDraft(false);
    });
  }, [setDocument]);

  const loadDraft = useCallback(async (id: string): Promise<boolean> => {
    const result = await CreatorDraftService.resumeDraft(id);
    if (result.resumable && result.document) {
      setDocument(result.document);
      return true;
    }
    return false;
  }, [setDocument]);

  return {
    isLoadingDraft,
    draftError,
    retryDraftLoad,
    loadDraft,
  };
}
