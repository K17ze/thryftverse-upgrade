'use client';

import { Icon } from '@/components/ui/Icon';

export type CreatePoolStep = 'asset' | 'rules';

const STEPS: { key: CreatePoolStep; label: string }[] = [
  { key: 'asset', label: 'Target' },
  { key: 'rules', label: 'Rules' },
];

/** Two-step rail — done steps collapse to a check, the active step leads
 *  with its position ("Step 1 of 2") ahead of a readable label. */
export function StepRail({ step }: { step: CreatePoolStep }) {
  const activeIndex = step === 'asset' ? 0 : 1;
  return (
    <ol className="flex items-center gap-3" aria-label="Wizard progress">
      {STEPS.map((s, i) => {
        const done = i < activeIndex;
        const active = i === activeIndex;
        return (
          <li key={s.key} className="flex items-center gap-3">
            {i > 0 ? (
              <span aria-hidden="true" className="h-px w-8 bg-border-subtle" />
            ) : null}
            <span
              className="flex items-center gap-1.5"
              aria-current={active ? 'step' : undefined}
            >
              {done ? (
                <Icon name="check" size={14} className="text-coown-up" />
              ) : null}
              <span
                className={`text-caption ${
                  active
                    ? 'font-medium text-text-primary'
                    : 'text-text-muted'
                }`}
              >
                {active ? (
                  <span className="tnum font-normal text-text-muted">
                    {`Step ${i + 1} of ${STEPS.length} · `}
                  </span>
                ) : null}
                {s.label}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
