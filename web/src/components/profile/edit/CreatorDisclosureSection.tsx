'use client';

/**
 * CreatorDisclosureSection — the "Creator disclosure" block of
 * /profile/edit: the AI-generated-content label switch, one quiet row in
 * the mobile grammar.
 */

import { Switch } from '@/components/settings/Switch';

interface CreatorDisclosureSectionProps {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export function CreatorDisclosureSection({
  checked,
  disabled,
  onChange,
}: CreatorDisclosureSectionProps) {
  return (
    <section aria-label="Creator disclosure">
      <h2 className="text-label tracking-label text-text-muted">
        Creator disclosure
      </h2>
      <div className="flex min-h-11 items-center justify-between gap-4 py-2">
        <div className="min-w-0">
          <p className="text-body font-medium text-text-primary">AI-generated content</p>
          <p className="mt-0.5 text-caption text-text-muted">AI-generated content label</p>
        </div>
        <Switch
          checked={checked}
          onChange={onChange}
          disabled={disabled}
          aria-label={`AI-generated content, ${checked ? 'enabled' : 'disabled'}`}
        />
      </div>
    </section>
  );
}
