import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchAnalyticsSummary,
  fetchAnalyticsTimeline,
  type AnalyticsSummary,
  type AnalyticsTimeline,
  type ContentRankingItem,
} from '../../services/creatorAnalyticsApi';
import type { PeriodKey } from '../../components/creatoranalytics/creatorAnalyticsTypes';

/**
 * Per-content analytics for the dashboard's drill-down sheet: the tapped
 * content's timeline and metric deltas over the selected period.
 *
 * Both reads carry the content filter — `GET /creator/analytics/summary`
 * and `GET /creator/analytics/timeline` accept `content_type` + `content_id`
 * natively; the dashboard's unfiltered reads never pass them. The sheet is
 * the only surface that reads a single content's series.
 *
 * Lifecycle: `item` null closes the sheet (state resets, no read is in
 * flight); a non-null item reads once per (content, period) and re-reads on
 * retry. Request sequencing mirrors the dashboard hook — a response that
 * lost the race (sheet closed, item or period changed) is dropped, never
 * rendered.
 */
export type ContentAnalyticsStatus = 'closed' | 'loading' | 'ready' | 'error';

export interface CreatorContentAnalytics {
  status: ContentAnalyticsStatus;
  /** Metric values + comparison deltas for the tapped content. */
  summary: AnalyticsSummary | null;
  /** Daily points for the tapped content over the selected period. */
  timeline: AnalyticsTimeline | null;
  /** True when the read came back 404 — the content is gone, not unreachable. */
  isNotFound: boolean;
  errorMessage: string | null;
  /** The period resolved with no events recorded for this content. */
  isEmpty: boolean;
  retry: () => void;
}

export function useCreatorContentAnalytics(
  item: ContentRankingItem | null,
  period: PeriodKey,
): CreatorContentAnalytics {
  const [status, setStatus] = useState<ContentAnalyticsStatus>('closed');
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [timeline, setTimeline] = useState<AnalyticsTimeline | null>(null);
  const [isNotFound, setIsNotFound] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // Bumped by retry() so the effect re-runs for the same content + period.
  const [attempt, setAttempt] = useState(0);
  const requestSeq = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const contentId = item?.contentId ?? null;
  const contentType = item?.contentType ?? null;

  useEffect(() => {
    if (!contentId || !contentType) {
      // The sheet closed: invalidate any in-flight read and reset, so a
      // reopen reads fresh rows instead of showing the last session's.
      requestSeq.current += 1;
      setStatus('closed');
      setSummary(null);
      setTimeline(null);
      setIsNotFound(false);
      setErrorMessage(null);
      return;
    }

    const seq = ++requestSeq.current;
    const isCurrent = () => seq === requestSeq.current && mountedRef.current;
    setStatus('loading');
    setErrorMessage(null);
    setIsNotFound(false);

    (async () => {
      try {
        const [summaryResult, timelineResult] = await Promise.all([
          fetchAnalyticsSummary({ period, contentType, contentId }),
          fetchAnalyticsTimeline({ period, contentType, contentId }),
        ]);
        if (!isCurrent()) return;
        setSummary(summaryResult);
        setTimeline(timelineResult);
        setStatus('ready');
      } catch (err) {
        if (!isCurrent()) return;
        // Honest failure: no rows stand in for the read that failed. A 404
        // is the deleted-content path — stated as such, never as zeros.
        setSummary(null);
        setTimeline(null);
        setIsNotFound((err as { status?: number })?.status === 404);
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load analytics');
        setStatus('error');
      }
    })();
  }, [contentId, contentType, period, attempt]);

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  // Empty: the period resolved with no events recorded for this content.
  // The events table is the record — zeros here are the table's own answer
  // for this content. (The dashboard hook additionally refuses
  // 'unavailable'-completeness zeros because its empty state is a
  // creator-level "publish something" claim; this copy is scoped to the
  // content and states the record, not a pipeline verdict.)
  const isEmpty = useMemo(() => {
    if (status !== 'ready' || !summary) return false;
    const s = summary.summary;
    return s.views.value === 0 &&
      s.likes.value === 0 &&
      s.saves.value === 0 &&
      s.comments.value === 0 &&
      s.shares.value === 0 &&
      s.productClicks.value === 0;
  }, [status, summary]);

  return { status, summary, timeline, isNotFound, errorMessage, isEmpty, retry };
}