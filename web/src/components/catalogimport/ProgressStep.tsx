'use client';

/**
 * ProgressStep — staged import progress with deterministic ticks, never a
 * fabricated percentage. A calm centred statement carries the viewport;
 * the phase list and hairline track are the only quantitative signal.
 * The commit already happened — this narrates the pipeline honestly.
 */

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Spinner } from '@/components/ui/Spinner';
import type { ImportSource } from './core';

interface ProgressStepProps {
  source: ImportSource;
  onDone: () => void;
  /** Live mode — the real batch pipeline narrates itself; on failure the
   *  server-reported error lands here with retry/cancel recovery. */
  live?: {
    label: string;
    slow: boolean;
    error: string | null;
    onRetry: () => void;
    onCancel: () => void;
  };
}

const PHASE_MS = [650, 850, 700];

export function ProgressStep({ source, onDone, live }: ProgressStepProps) {
  const phases = [
    source === 'csv' ? 'Reading your file' : 'Reading your listings',
    'Checking rows',
    'Preparing drafts',
  ];
  const [index, setIndex] = useState(0);

  // Keep the callback out of the effect deps so a parent re-render can't
  // restart the staged sequence.
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    if (live) return undefined;
    if (index >= PHASE_MS.length) {
      doneRef.current();
      return undefined;
    }
    const timer = setTimeout(() => setIndex((i) => i + 1), PHASE_MS[index]);
    return () => clearTimeout(timer);
  }, [index, live]);

  if (live) {
    return (
      <div className="flex min-h-[48vh] flex-col items-center justify-center text-center">
        <h1 className="text-screen-title text-text-primary">
          Importing your catalogue
        </h1>
        {live.error ? (
          <>
            <p role="alert" className="mt-3 max-w-dialog text-body text-danger-text">
              {live.error}
            </p>
            <div className="mt-6 flex gap-3">
              <Button variant="outline" onClick={live.onCancel}>
                Cancel import
              </Button>
              <Button onClick={live.onRetry}>Try again</Button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 flex items-center justify-center gap-2 text-body text-text-secondary">
              <Spinner size={16} />
              {live.label}
            </p>
            {live.slow ? (
              <p className="mt-3 max-w-dialog text-meta text-text-muted">
                This is taking longer than usual — nothing is lost if you leave;
                drafts appear under Imported drafts when ready.
              </p>
            ) : null}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-[48vh] flex-col items-center justify-center text-center">
      <h1 className="text-screen-title text-text-primary">
        Importing your catalogue
      </h1>
      <p className="mt-2 text-body text-text-secondary">
        {index < phases.length ? phases[index] : 'Ready to review'}
      </p>

      {/* ── Deterministic track — completed phases only ── */}
      <div
        className="mt-6 h-0.5 w-full max-w-bubble overflow-hidden rounded-full bg-border-subtle"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={phases.length}
        aria-valuenow={Math.min(index, phases.length)}
      >
        <div
          className="h-full origin-left bg-brand transition-transform duration-medium-3"
          style={{ transform: `scaleX(${Math.min(index, phases.length) / phases.length})` }}
        />
      </div>

      <ol className="mt-8 w-full max-w-bubble space-y-3 text-left">
        {phases.map((label, i) => {
          const state = i < index ? 'done' : i === index ? 'active' : 'pending';
          return (
            <li key={label} className="flex items-center gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                {state === 'done' ? (
                  <Icon name="check" size={16} className="text-success-text" />
                ) : state === 'active' ? (
                  <Spinner size={16} />
                ) : (
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-border" />
                )}
              </span>
              <span
                className={`text-body ${
                  state === 'pending' ? 'text-text-muted' : 'text-text-primary'
                }`}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
