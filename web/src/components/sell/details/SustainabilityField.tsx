'use client';

import { Chip } from '@/components/ui/Chip';
import { Icon } from '@/components/ui/Icon';
import {
  SUSTAINABILITY_TAG_OPTIONS,
  type SellDraft,
} from '../constants';

interface SustainabilityFieldProps {
  draft: SellDraft;
  update: (patch: Partial<SellDraft>) => void;
}

export function SustainabilityField({
  draft,
  update,
}: SustainabilityFieldProps) {
  return (
    <fieldset id="sell-field-sustainability">
      <div className="mb-1.5 flex items-baseline justify-between">
        <legend className="text-caption font-medium text-text-secondary">
          Sustainability
        </legend>
        <span className="text-micro text-text-muted">Optional</span>
      </div>
      <div
        className="flex flex-wrap gap-1.5"
        role="group"
        aria-label="Sustainability attributes"
      >
        {SUSTAINABILITY_TAG_OPTIONS.map((opt) => {
          const selected = draft.sustainabilityTags.includes(opt.id);
          return (
            // role="switch" + aria-checked wins over Chip's pressed
            // semantics — aria-pressed is suppressed so the two state
            // models never collide.
            <Chip
              key={opt.id}
              role="switch"
              aria-checked={selected}
              aria-pressed={undefined}
              aria-label={`${opt.label} — mark this listing ${opt.label.toLowerCase()}`}
              onClick={() =>
                update({
                  sustainabilityTags: selected
                    ? draft.sustainabilityTags.filter((t) => t !== opt.id)
                    : [...draft.sustainabilityTags, opt.id],
                })
              }
              selected={selected}
              icon={opt.icon}
            >
              {opt.label}
            </Chip>
          );
        })}
      </div>
      {/* Truth line — mirrors the mobile disclosure: these are the
          seller's own assertions, not a platform-verified grade. */}
      <p className="mt-2 text-meta text-text-muted">
        Your claims — shown to buyers as seller-provided, not independently verified.
      </p>
      {draft.sustainabilityTags.length ? (
        <ul className="mt-2.5 space-y-1" aria-label="Sustainability impact">
          {SUSTAINABILITY_TAG_OPTIONS.filter((t) =>
            draft.sustainabilityTags.includes(t.id),
          ).map((t) => (
            <li
              key={t.id}
              className="flex items-start gap-1.5 text-caption text-text-secondary"
            >
              <Icon
                name="check"
                size={14}
                className="mt-px shrink-0 text-success-text"
              />
              <span>
                <span className="font-semibold text-text-primary">{t.label}</span>
                {' — '}
                {t.impact}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </fieldset>
  );
}
