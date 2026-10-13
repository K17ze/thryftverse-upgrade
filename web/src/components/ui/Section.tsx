'use client';

import { useId, type ReactNode } from 'react';
import { SectionHeader } from './SectionHeader';

/**
 * Section — the canonical flat-section primitive (benchmark §2: one
 * Card/Section decision, not twenty-five private ones). Flat canvas +
 * optional top hairline, a title row (heading + quiet trailing
 * affordance), then a free content slot. Zero fill, no radius — a
 * visible surface requires a distinct interaction/state boundary
 * (fields, overlays, notice/selection states), which this never is.
 *
 * Home-feed bands needing dismiss/fatigue use ModuleSection — same
 * chrome plus that wiring; settings row-groups use SettingsSection.
 */

interface SectionProps {
  /** Section name — renders the heading and names the landmark. */
  title: string;
  /** Destination for the quiet trailing link ("See all" grammar). */
  href?: string;
  linkLabel?: string;
  /** Quiet text-button affordance when there's no destination —
   *  same chrome weight as the link. */
  action?: { label: string; onClick: () => void };
  /** Hairline separator above — off for the first section on a canvas. */
  bordered?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}

export function Section({
  title,
  href,
  linkLabel = 'See all',
  action,
  bordered = true,
  id,
  className = '',
  children,
}: SectionProps) {
  // The heading already says the name — the landmark references it
  // instead of restating it as an aria-label string.
  const headingId = useId();
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={`${bordered ? 'border-t border-border-subtle' : ''} py-5 sm:py-6 ${className}`}
    >
      <header className="mb-3 flex items-baseline">
        <SectionHeader
          title={title}
          href={href}
          actionLabel={linkLabel}
          id={headingId}
          className="min-w-0 flex-1"
        />
        {action ? (
          <div className="flex shrink-0 items-center pr-4 sm:pr-6">
            <button
              type="button"
              onClick={action.onClick}
              className="pressable shrink-0 text-body font-medium text-text-secondary hover:text-text-primary"
            >
              {action.label}
            </button>
          </div>
        ) : null}
      </header>
      {children}
    </section>
  );
}
