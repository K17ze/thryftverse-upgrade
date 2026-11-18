import React, { useEffect, useRef } from 'react';
import { useUploadManager } from '../core/upload/useUploadManager';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Upload Failure Notifier ────────────────────────────────────────
// Always-mounted upload observer — the failure-notification half of the
// former GlobalUploadIndicator. The ambient progress bar was consolidated
// into PostingIndicator (the IG feed-row grammar): every UploadManager
// job is publish-bound — the only queueUpload call site is the creator
// publish pipeline (publishExecution.ts, folders 'looks'/'posters') — so
// a global bar had zero non-creator work to surface and double-rendered
// next to the feed row on every post.
//
// What remains here is the job the feed row cannot do: it only exists on
// HomeScreen. A job reaching 'failed' while the user is off the feed —
// publish sheet dismissed, browsing elsewhere — still surfaces a toast
// so a backgrounded upload never dies silently.
//
// A batch of simultaneous failures (e.g. connectivity drop across N
// jobs) produces a single toast — the message is about the upload, not
// the individual job.

export function UploadFailureNotifier() {
  const { jobs } = useUploadManager();
  const { show: showToast } = useToast();
  const { t } = useAppTranslation('creator');
  const seenFailuresRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let newFailure = false;
    for (const job of jobs) {
      if (job.status === 'failed' && !seenFailuresRef.current.has(job.id)) {
        seenFailuresRef.current.add(job.id);
        newFailure = true;
      }
    }
    if (newFailure) {
      showToast(t('publish.uploadFailedToast'), 'error');
    }
  }, [jobs, showToast, t]);

  return null;
}
