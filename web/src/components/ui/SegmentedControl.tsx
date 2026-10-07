'use client';

interface SegmentedControlProps<T extends string> {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}

/**
 * Segmented control — For You / Following. One hairline-outlined capsule
 * (the border carries the grouping, not a grey track fill); the selected
 * thumb is a flat brand-ink fill — containment for meaning: selection.
 * Optional count sits as quiet tabular meta inside the label, mirroring
 * the mobile tab badge.
 *
 * Semantics: this is a segmented option switch, not a tablist — options
 * are toggle buttons with aria-pressed (tablist/tab semantics would
 * require arrow-key roving tabindex and tabpanel wiring, which these
 * options don't drive).
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div className={`inline-flex rounded-full border border-border p-1 ${className}`}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`pressable relative flex items-center gap-1.5 rounded-full px-4 py-1.5 text-body-emphasis after:absolute after:-inset-y-1.5 after:content-[''] ${
              active
                ? 'bg-brand text-text-inverse'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {opt.label}
            {typeof opt.count === 'number' && opt.count > 0 ? (
              <span
                className={`tnum text-meta ${
                  active ? 'text-text-inverse/80' : 'text-text-muted'
                }`}
              >
                {opt.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
