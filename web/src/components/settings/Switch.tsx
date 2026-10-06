'use client';

/**
 * Switch — the one toggle grammar. The button IS the 28px track so the
 * :focus-visible ring traces the pill, not an invisible hit box; the
 * ::after bleed stretches the hit area to 44px (hit area ≠ visible
 * shape). Track/knob styling is the shared SwitchMark grammar.
 * role=switch for assistive tech.
 */

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  'aria-label': string;
  disabled?: boolean;
}

export function Switch({ checked, onChange, disabled, 'aria-label': ariaLabel }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={`pressable relative h-7 w-12 shrink-0 rounded-full border transition-colors duration-150 after:absolute after:-inset-2 after:content-[''] disabled:opacity-50 ${
        checked ? 'border-brand bg-brand' : 'border-border bg-surface-alt'
      }`}
    >
      <span
        aria-hidden
        className={`absolute top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-surface-elevated shadow-subtle transition-[left] duration-150 ${
          checked ? 'left-[calc(100%-1.25rem-0.1875rem)]' : 'left-0.75'
        }`}
      />
    </button>
  );
}
