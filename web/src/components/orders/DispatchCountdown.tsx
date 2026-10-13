'use client';

/**
 * DispatchCountdown — port of mobile DispatchCountdown. Ticking deadline
 * for the seller's ship-by commitment. The deadline is server-derived;
 * when absent we render an honest muted state rather than inventing one.
 */

import { useEffect, useState } from 'react';
import { Notice } from '@/components/ui/Notice';

type Urgency = 'normal' | 'warning' | 'urgent' | 'overdue';

function resolveUrgency(msRemaining: number): Urgency {
  if (msRemaining <= 0) return 'overdue';
  const hours = msRemaining / 3_600_000;
  if (hours <= 1) return 'urgent';
  if (hours <= 4) return 'warning';
  return 'normal';
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return '';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes.toString().padStart(2, '0')}m`;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

// Notice carries the tone ink; 'normal' keeps primary ink like before.
const TONE: Record<Urgency, { tone: 'neutral' | 'warning' | 'danger'; ink: string }> = {
  normal: { tone: 'neutral', ink: 'text-text-primary' },
  warning: { tone: 'warning', ink: 'text-warning-text' },
  urgent: { tone: 'danger', ink: 'text-danger-text' },
  overdue: { tone: 'danger', ink: 'text-danger-text' },
};

export function DispatchCountdown({
  shipByDate,
  shipped,
}: {
  /** Server-derived ship-by deadline (ISO). The only deadline rendered. */
  shipByDate: string | null;
  shipped: boolean;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (shipped) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [shipped]);

  if (shipped) return null;

  const deadlineMs = shipByDate ? new Date(shipByDate).getTime() : NaN;

  if (!Number.isFinite(deadlineMs)) {
    return (
      <Notice tone="neutral" icon="clock">
        <p className="text-caption text-text-muted">Dispatch deadline unavailable</p>
      </Notice>
    );
  }

  const msRemaining = deadlineMs - nowMs;
  const urgency = resolveUrgency(msRemaining);
  const tone = TONE[urgency];

  return (
    <Notice tone={tone.tone} icon={urgency === 'overdue' ? 'alert' : 'clock'}>
      <div className="flex items-center gap-2">
        <p className={`flex-1 text-caption font-medium ${tone.ink}`}>
          {urgency === 'overdue' ? 'Dispatch overdue' : 'Dispatch within'}
        </p>
        {urgency !== 'overdue' ? (
          // role="timer" + aria-live="off" — the ticking label never
          // announces itself every second (the ClientTime contract).
          <p
            role="timer"
            aria-live="off"
            className={`tnum text-body font-semibold ${tone.ink}`}
          >
            {formatCountdown(msRemaining)}
          </p>
        ) : null}
      </div>
    </Notice>
  );
}
