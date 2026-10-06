'use client';

/**
 * CatalogImportFlow — staged wizard mirroring the mobile import model:
 * Start → Consent → Review → Progress → Summary → Drafts. One flat state
 * machine owned here; the steps are presentational screens. The commit
 * happens on review-confirm so the summary reads a real outcome — the
 * progress step narrates the pipeline with deterministic ticks.
 */

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { useSession } from '@/lib/session/SessionProvider';
import { CURRENT_USER } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import {
  MAX_IMPORT_ROWS,
  draftFromRow,
  hasErrors,
  rowLabel,
  skipReasonFor,
  type ImportBatch,
  type ImportOutcome,
  type ImportRow,
  type SkippedRow,
} from './core';
import { useImportDraftActions, useImportDrafts } from './useImportDrafts';
import { useLiveImport } from './useLiveImport';
import type { ImportItemDTO } from '@/lib/api/services/catalogImport';
import { StartStep } from './StartStep';
import { ConsentStep } from './ConsentStep';
import { ReviewStep } from './ReviewStep';
import { ItemStep } from './ItemStep';
import { LiveReviewStep } from './LiveReviewStep';
import { LiveItemStep } from './LiveItemStep';
import { ProgressStep } from './ProgressStep';
import { SummaryStep } from './SummaryStep';
import { DraftsView } from './DraftsView';

type Step = 'start' | 'consent' | 'review' | 'item' | 'liveitem' | 'progress' | 'summary' | 'drafts';

/** The pipeline as the rail shows it — 'item' is a review sub-step and
 *  'drafts' sits outside the flow entirely. */
const PIPELINE: { key: string; label: string }[] = [
  { key: 'start', label: 'Source' },
  { key: 'consent', label: 'Consent' },
  { key: 'review', label: 'Review' },
  { key: 'progress', label: 'Import' },
  { key: 'summary', label: 'Receipt' },
];

function pipelineIndex(step: Step): number {
  switch (step) {
    case 'start':
      return 0;
    case 'consent':
      return 1;
    case 'review':
    case 'item':
      return 2;
    case 'progress':
      return 3;
    case 'summary':
      return 4;
    default:
      return -1;
  }
}

export function CatalogImportFlow() {
  const router = useRouter();
  const { user } = useSession();
  const seller = user ?? CURRENT_USER;
  const { data: drafts } = useImportDrafts();
  const { appendDrafts } = useImportDraftActions();
  const live = useLiveImport();

  const [step, setStep] = useState<Step>('start');
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  /** The uploaded payload for the live run — the file's real bytes. */
  const [livePayload, setLivePayload] = useState<{ name: string; blob: Blob } | null>(null);
  /** Index into `rows` while the per-item editor is open. */
  const [inspectIndex, setInspectIndex] = useState(0);
  /** The live item open in the per-item editor. */
  const [liveItem, setLiveItem] = useState<ImportItemDTO | null>(null);

  const restart = useCallback(() => {
    // A finished live run keeps its 'completed' stage — without resetting,
    // the stage effect would bounce straight back to summary.
    live.reset();
    setBatch(null);
    setRows([]);
    setOutcome(null);
    setLivePayload(null);
    setStep('start');
  }, [live]);

  const handleSourceReady = useCallback(
    (next: ImportBatch, parsed: ImportRow[], payload?: { name: string; blob: Blob }) => {
      setBatch(next);
      setRows(parsed);
      setOutcome(null);
      setLivePayload(payload ?? null);
      setStep('consent');
    },
    [],
  );

  /** Consent → live: the file uploads and the real batch starts. */
  const handleLiveConsent = useCallback(() => {
    if (!livePayload) return;
    void live.startRun(livePayload);
    setStep('progress');
  }, [livePayload, live]);

  // Live run → step transitions: items ready for review, receipt ready for
  // summary. 'failed' stays on progress — the error + retry live there.
  useEffect(() => {
    if (DATA_MODE !== 'live') return;
    if (live.run.stage === 'awaiting_review' && step === 'progress') {
      setStep('review');
    } else if (live.run.stage === 'completed' && live.run.receipt) {
      const receipt = live.run.receipt;
      // The receipt only covers publish attempts — every other item on the
      // batch still gets an honest skipped line (seller-skipped, not ready,
      // duplicate…). Titles come from the fetched items, reasons from the
      // receipt rows or the readiness label.
      const receiptByItem = new Map(receipt.items.map((i) => [i.itemId, i]));
      const skipped: SkippedRow[] = live.run.items
        .filter((item) => {
          const r = receiptByItem.get(item.id);
          return !r || (r.publicationStatus !== 'live' && r.publicationStatus !== 'draft_created');
        })
        .map((item) => {
          const r = receiptByItem.get(item.id);
          const title =
            (item.normalisedFields?.title as { value?: string } | undefined)?.value ??
            item.externalItemId;
          const reason = r
            ? (r.reason ??
              (r.publicationStatus === 'outcome_unknown'
                ? 'Publish outcome unclear'
                : 'Not published'))
            : item.sellerDecision === 'excluded'
              ? 'Skipped'
              : item.readiness === 'needs_input'
                ? 'Needs input'
                : item.readiness === 'probable_duplicate'
                  ? 'Possible duplicate'
                  : 'Not ready';
          return { label: title, reason };
        });
      setOutcome({
        source: 'csv',
        fileName: batch?.fileName ?? livePayload?.name ?? null,
        importedCount: receipt.draftCount + receipt.liveCount,
        skipped,
      });
      setStep('summary');
    }
  }, [live.run.stage, live.run.receipt, live.run.items, step, batch?.fileName, livePayload?.name]);

  /** Review-confirm → live: exclusions persist server-side, then the
   *  selectAll approve + publication saga runs (mobile parity). */
  const handleLiveConfirm = useCallback(
    (excludedIds: string[]) => {
      void live.confirmRun(excludedIds);
      setStep('progress');
    },
    [live],
  );

  /** Review-confirm — valid included rows become session drafts; every
   *  other row lands on the receipt with its reason. */
  const handleConfirm = useCallback(() => {
    const importable = rows.filter((r) => !r.excluded && !hasErrors(r));
    const skipped: SkippedRow[] = rows
      .filter((r) => r.excluded || hasErrors(r))
      .map((r) => ({ label: rowLabel(r), reason: skipReasonFor(r) }));
    if (batch?.truncated) {
      skipped.push({
        label: `${batch.truncated} more row${batch.truncated === 1 ? '' : 's'}`,
        reason: `Over the ${MAX_IMPORT_ROWS}-row limit`,
      });
    }
    const created = importable.map((r, i) => draftFromRow(r, seller, i));
    if (created.length > 0) appendDrafts(created);
    setOutcome({
      source: batch?.source ?? 'csv',
      fileName: batch?.fileName ?? null,
      importedCount: created.length,
      skipped,
    });
    setStep('progress');
  }, [rows, batch, seller, appendDrafts]);

  const handleProgressDone = useCallback(() => setStep('summary'), []);

  /** Live progress line — the stage drives it, never a tick counter. */
  const liveLabel =
    live.run.stage === 'uploading'
      ? 'Uploading your file'
      : live.run.stage === 'creating'
        ? 'Creating the import'
        : live.run.stage === 'publishing'
          ? 'Preparing drafts'
          : live.run.phaseLabel;

  const handleLiveRetry = useCallback(() => {
    void live.retry();
  }, [live]);

  const handleLiveCancel = useCallback(() => {
    void live.cancelRun();
    restart();
  }, [live, restart]);

  // Back — steps don't push history; the chevron walks the state machine.
  let onBack: (() => void) | undefined;
  if (step === 'start') onBack = () => router.back();
  else if (step === 'consent') onBack = () => setStep('start');
  else if (step === 'review')
    onBack =
      DATA_MODE === 'live'
        ? handleLiveCancel
        : () => setStep('consent');
  else if (step === 'item') onBack = () => setStep('review');
  else if (step === 'liveitem')
    onBack = () => {
      // Refresh on exit is handled by onDone — the back chevron is the same
      // path so the list never reads stale readiness.
      void live.refreshItems();
      setStep('review');
    };
  else if (step === 'summary') onBack = () => router.push('/seller-hub');
  else if (step === 'drafts') onBack = () => setStep(outcome ? 'summary' : 'start');
  // Progress gets no back affordance — the sequence is seconds and commits
  // already happened; interrupting it would lie about the outcome.

  const pipelineAt = pipelineIndex(step);

  return (
    <div className="mx-auto w-full max-w-narrow px-4 pb-24 sm:px-6 lg:max-w-measure">
      <div className="flex items-center pb-2 pt-2">
        {onBack ? (
          <IconButton name="back" aria-label="Back" onClick={onBack} className="-ml-3" />
        ) : (
          <span aria-hidden className="-ml-3 h-11 w-11" />
        )}
      </div>

      {/* Step rail + content column at lg — the wizard reads as a staged
          pipeline, not a phone screen stretched wide. Drafts sits outside
          the pipeline and takes the full column. */}
      <div
        className={
          pipelineAt >= 0
            ? 'lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start lg:gap-12'
            : ''
        }
      >
        {pipelineAt >= 0 ? (
          <aside className="hidden lg:block" aria-label="Import progress">
            <ol className="flex flex-col">
              {PIPELINE.map((stage, i) => {
                const done = i < pipelineAt;
                const current = i === pipelineAt;
                return (
                  <li
                    key={stage.key}
                    aria-current={current ? 'step' : undefined}
                    className="flex items-center gap-3 border-b border-border-subtle py-3 last:border-b-0"
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-micro font-semibold ${
                        done
                          ? 'border-text-primary text-text-primary'
                          : current
                            ? 'border-brand text-brand'
                            : 'border-border text-text-muted'
                      }`}
                    >
                      {done ? <Icon name="check" size={12} /> : i + 1}
                    </span>
                    <span
                      className={`text-body ${
                        current
                          ? 'font-semibold text-text-primary'
                          : done
                            ? 'font-medium text-text-secondary'
                            : 'font-medium text-text-muted'
                      }`}
                    >
                      {stage.label}
                    </span>
                  </li>
                );
              })}
            </ol>
          </aside>
        ) : null}

        <div className="min-w-0">
      {step === 'start' ? (
        <StartStep
          draftsCount={drafts?.length ?? 0}
          onSourceReady={handleSourceReady}
          onViewDrafts={() => setStep('drafts')}
        />
      ) : null}
      {step === 'consent' ? (
        <ConsentStep
          source={batch?.source ?? 'csv'}
          fileName={batch?.fileName ?? null}
          onContinue={
            DATA_MODE === 'live' ? handleLiveConsent : () => setStep('review')
          }
        />
      ) : null}
      {step === 'review' ? (
        DATA_MODE === 'live' ? (
          <LiveReviewStep
            items={live.run.items}
            fileName={batch?.fileName ?? livePayload?.name ?? null}
            onConfirm={handleLiveConfirm}
            onInspect={(item) => {
              setLiveItem(item);
              setStep('liveitem');
            }}
          />
        ) : (
          <ReviewStep
            rows={rows}
            onRowsChange={setRows}
            onConfirm={handleConfirm}
            onInspect={(row) => {
              setInspectIndex(rows.findIndex((r) => r.id === row.id));
              setStep('item');
            }}
          />
        )
      ) : null}
      {step === 'item' ? (
        <ItemStep
          rows={rows}
          index={inspectIndex}
          onRowsChange={setRows}
          onIndexChange={setInspectIndex}
          onBack={() => setStep('review')}
        />
      ) : null}
      {step === 'liveitem' && liveItem ? (
        <LiveItemStep
          itemId={liveItem.id}
          seed={liveItem}
          onDone={(dirty) => {
            if (dirty) void live.refreshItems();
            setLiveItem(null);
            setStep('review');
          }}
        />
      ) : null}
      {step === 'progress' ? (
        <ProgressStep
          source={batch?.source ?? 'csv'}
          onDone={handleProgressDone}
          live={
            DATA_MODE === 'live'
              ? {
                  label: liveLabel,
                  slow: live.run.slow,
                  error: live.run.error,
                  onRetry: handleLiveRetry,
                  onCancel: handleLiveCancel,
                }
              : undefined
          }
        />
      ) : null}
      {step === 'summary' && outcome ? (
        <SummaryStep
          outcome={outcome}
          onReviewDrafts={() => setStep('drafts')}
          onRestart={restart}
        />
      ) : null}
      {step === 'drafts' ? <DraftsView onRestart={restart} /> : null}
        </div>
      </div>
    </div>
  );
}
