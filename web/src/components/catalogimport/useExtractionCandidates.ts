'use client';

/**
 * useExtractionCandidates — extraction run lifecycle for one import item
 * (web port of mobile's hook, same contract):
 *
 * - Fetches the latest run on mount; the seller explicitly triggers a new
 *   run — extraction is advisory, never auto-fired.
 * - Polls while job_state is queued/running/retry_wait (3s, ~2min cap).
 * - Candidates are grouped by field, top-ranked first; abstained rows are
 *   dropped. Decisions are revision-checked against the item's
 *   field_revision — a conflict resyncs rather than guessing.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyFieldDecision,
  CatalogImportError,
  fetchLatestExtractionRun,
  triggerExtractionRun,
  type ExtractionRunDTO,
  type FieldCandidateDTO,
  type FieldDecisionKind,
} from '@/lib/api/services/catalogImport';

const POLL_INTERVAL_MS = 3000;
const MAX_POLL_ATTEMPTS = 40;

export interface UseExtractionCandidatesResult {
  run: ExtractionRunDTO | null;
  loading: boolean;
  triggering: boolean;
  deciding: boolean;
  error: string | null;
  isAvailable: boolean;
  isRunning: boolean;
  isEmpty: boolean;
  topCandidateFor: (fieldName: string) => FieldCandidateDTO | null;
  triggerExtraction: () => Promise<void>;
  decide: (
    fieldName: string,
    decision: FieldDecisionKind,
    baseFieldRevision: string,
    finalValue?: unknown,
    candidateId?: string,
  ) => Promise<void>;
  refresh: () => Promise<void>;
}

const POLLABLE = new Set(['queued', 'running', 'retry_wait']);

export function useExtractionCandidates(
  itemId: string | null | undefined,
): UseExtractionCandidatesResult {
  const [run, setRun] = useState<ExtractionRunDTO | null>(null);
  const [loading, setLoading] = useState(Boolean(itemId));
  const [triggering, setTriggering] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const itemIdRef = useRef(itemId);
  itemIdRef.current = itemId;
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollAttemptsRef = useRef(0);

  const clearPoll = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadRun = useCallback(async (): Promise<ExtractionRunDTO | null> => {
    const id = itemIdRef.current;
    if (!id) return null;
    try {
      return await fetchLatestExtractionRun(id);
    } catch (cause) {
      if (mountedRef.current) {
        setError(
          cause instanceof CatalogImportError
            ? cause.message
            : 'Failed to load extraction.',
        );
      }
      return null;
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!itemIdRef.current) {
      setRun(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await loadRun();
      if (!mountedRef.current) return;
      setRun(result);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [loadRun]);

  const pollUntilTerminal = useCallback(async () => {
    clearPoll();
    if (!itemIdRef.current) return;
    pollAttemptsRef.current += 1;
    if (pollAttemptsRef.current > MAX_POLL_ATTEMPTS) {
      if (mountedRef.current) {
        setError(
          'Extraction is taking longer than expected — you can keep reviewing manually.',
        );
      }
      return;
    }
    const result = await loadRun();
    if (!mountedRef.current) return;
    setRun(result);
    if (result && POLLABLE.has(result.jobState)) {
      pollTimerRef.current = setTimeout(() => void pollUntilTerminal(), POLL_INTERVAL_MS);
    }
  }, [clearPoll, loadRun]);

  useEffect(() => {
    mountedRef.current = true;
    pollAttemptsRef.current = 0;
    clearPoll();
    setRun(null);
    void refresh();
    return () => {
      mountedRef.current = false;
      clearPoll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  useEffect(() => {
    if (run && POLLABLE.has(run.jobState)) {
      pollAttemptsRef.current = 0;
      void pollUntilTerminal();
    }
    return clearPoll;
  }, [run?.jobState, pollUntilTerminal, clearPoll]); // eslint-disable-line react-hooks/exhaustive-deps

  const triggerExtraction = useCallback(async () => {
    const id = itemIdRef.current;
    if (!id || triggering) return;
    setTriggering(true);
    setError(null);
    try {
      await triggerExtractionRun(id);
      pollAttemptsRef.current = 0;
      const result = await loadRun();
      if (!mountedRef.current) return;
      setRun(result);
    } catch (cause) {
      if (!mountedRef.current) return;
      setError(
        cause instanceof CatalogImportError
          ? cause.message
          : 'Couldn’t start extraction.',
      );
    } finally {
      if (mountedRef.current) setTriggering(false);
    }
  }, [triggering, loadRun]);

  const decide = useCallback(
    async (
      fieldName: string,
      decision: FieldDecisionKind,
      baseFieldRevision: string,
      finalValue?: unknown,
      candidateId?: string,
    ) => {
      const id = itemIdRef.current;
      if (!id || !run || deciding) return;
      setDeciding(true);
      setError(null);
      try {
        await applyFieldDecision(id, {
          runId: run.id,
          candidateId,
          fieldName,
          decision,
          finalValue,
          baseFieldRevision,
        });
        if (!mountedRef.current) return;
        await refresh();
      } catch (cause) {
        if (!mountedRef.current) return;
        setError(
          cause instanceof CatalogImportError
            ? cause.message
            : 'Couldn’t save your decision.',
        );
      } finally {
        if (mountedRef.current) setDeciding(false);
      }
    },
    [run, deciding, refresh],
  );

  const candidatesByField = (run?.candidates ?? []).reduce<
    Record<string, FieldCandidateDTO[]>
  >((acc, c) => {
    if (c.abstained) return acc;
    (acc[c.fieldName] ??= []).push(c);
    return acc;
  }, {});

  const topCandidateFor = useCallback(
    (fieldName: string): FieldCandidateDTO | null =>
      candidatesByField[fieldName]?.[0] ?? null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run],
  );

  return {
    run,
    loading,
    triggering,
    deciding,
    error,
    isAvailable: run?.outcome !== 'unavailable_no_model',
    isRunning: POLLABLE.has(run?.jobState ?? ''),
    isEmpty: run?.isEmpty ?? false,
    topCandidateFor,
    triggerExtraction,
    decide,
    refresh,
  };
}
