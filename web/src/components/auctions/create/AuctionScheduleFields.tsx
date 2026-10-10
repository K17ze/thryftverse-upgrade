'use client';

import {
  DURATIONS,
  formatScheduledStart,
  onRadioGroupKeyDown,
} from './CreateAuctionPrimitives';

interface AuctionScheduleFieldsProps {
  schedule: 'now' | 'later';
  onScheduleChange: (value: 'now' | 'later') => void;
  startAt: string;
  onStartAtChange: (value: string) => void;
  minStart: string;
  durationHours: number;
  onDurationChange: (hours: number) => void;
  error?: string;
}

export function AuctionScheduleFields({
  schedule,
  onScheduleChange,
  startAt,
  onStartAtChange,
  minStart,
  durationHours,
  onDurationChange,
  error,
}: AuctionScheduleFieldsProps) {
  const duration = DURATIONS.find((option) => option.hours === durationHours);
  const startMs = schedule === 'later' ? Date.parse(startAt) : NaN;
  const closesIso = Number.isFinite(startMs)
    ? new Date(startMs + durationHours * 3_600_000).toISOString()
    : null;

  return (
    <>
      {/* Schedule */}
      <div className="flex flex-col gap-2">
        <span className="text-body font-medium text-text-primary">Start</span>
        <div
          className="flex gap-2"
          role="radiogroup"
          aria-label="When the auction opens"
          onKeyDown={onRadioGroupKeyDown}
        >
          {(
            [
              { key: 'now' as const, label: 'Now', hint: 'Opens the moment you create it' },
              { key: 'later' as const, label: 'Schedule', hint: 'Lists under Upcoming until it opens' },
            ]
          ).map((option) => (
            <button
              key={option.key}
              type="button"
              role="radio"
              aria-checked={schedule === option.key}
              tabIndex={schedule === option.key ? 0 : -1}
              onClick={() => onScheduleChange(option.key)}
              className={`pressable flex min-h-12 flex-1 flex-col items-start justify-center gap-0.5 rounded-lg border px-3 py-2 text-left ${
                schedule === option.key
                  ? 'border-text-primary bg-brand-subtle'
                  : 'border-border hover:border-text-muted'
              }`}
            >
              <span className="text-body font-medium text-text-primary">
                {option.label}
              </span>
              <span className="text-caption text-text-muted">{option.hint}</span>
            </button>
          ))}
        </div>
        {schedule === 'later' ? (
          <input
            type="datetime-local"
            value={startAt}
            min={minStart}
            onChange={(event) => onStartAtChange(event.target.value)}
            aria-label="Scheduled start"
            aria-invalid={!!error}
            className="h-12 w-full rounded-lg border border-border bg-input px-4 text-body text-input-text focus:border-text-muted"
          />
        ) : null}
        {error ? (
          <p role="alert" className="text-caption text-danger-text">{error}</p>
        ) : (
          <p className="text-caption text-text-muted">
            {schedule === 'later'
              ? 'The window starts when it opens — a scheduled auction sits under Upcoming.'
              : 'The window starts as soon as it goes live.'}
          </p>
        )}
      </div>

      {/* Duration */}
      <div className="flex flex-col gap-2">
        <label
          htmlFor="auction-duration"
          className="text-body font-medium text-text-primary"
        >
          Duration
        </label>
        <select
          id="auction-duration"
          value={durationHours}
          onChange={(event) => onDurationChange(Number(event.target.value))}
          className="h-12 w-full rounded-lg border border-border bg-input px-4 text-body text-input-text focus:border-text-muted"
        >
          {DURATIONS.map((option) => (
            <option key={option.hours} value={option.hours}>
              {option.hours} hours
            </option>
          ))}
        </select>
        <p className="text-caption text-text-muted">
          {closesIso
            ? `Closes ${formatScheduledStart(closesIso)}`
            : `${duration?.hint ?? ''} window — closes ${duration?.label ?? ''} after it opens`}
        </p>
        {/* Honest marketplace rule, not a control — anti-sniping is on
            for every auction (server default and the fixture runtime
            both apply it), so it reads as a fact rather than a toggle. */}
        <p className="text-caption text-text-muted">
          A bid inside the final 2 minutes extends the close — anti-sniping
          stays on.
        </p>
      </div>
    </>
  );
}
