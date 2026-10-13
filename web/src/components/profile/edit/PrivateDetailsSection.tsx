'use client';

/**
 * PrivateDetailsSection — the "Private details" block of /profile/edit:
 * the gender picker (with a free-text field while 'Custom' is selected)
 * and the read-only account contact rows. Contact edits live under
 * settings → Personal info, so the rows render as a definition list like
 * mobile, never as editable fields.
 */

import { INPUT_CLASS, SellField } from '@/components/sell/SellField';
import { GENDER_OPTIONS, GenderPicker } from './GenderPicker';

/** Custom-gender maximum — the backend's PATCH schema is the contract
 *  (users.ts:160-178); the input enforces it at the boundary. */
const CUSTOM_GENDER_MAX = 80;

interface PrivateDetailsSectionProps {
  /** The effective picker state — a preset label or 'Custom'. */
  genderOption: string;
  /** Free-text gender, only read while `genderOption` is 'Custom'. */
  customGender: string;
  email: string | null;
  emailVerified: boolean | undefined;
  disabled?: boolean;
  onGenderSelect: (option: (typeof GENDER_OPTIONS)[number]) => void;
  onCustomGenderChange: (value: string) => void;
}

export function PrivateDetailsSection({
  genderOption,
  customGender,
  email,
  emailVerified,
  disabled,
  onGenderSelect,
  onCustomGenderChange,
}: PrivateDetailsSectionProps) {
  return (
    <section aria-label="Private details">
      <h2 className="text-label tracking-label text-text-muted">Private details</h2>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        <GenderPicker
          id="pf-gender"
          displayValue={
            genderOption === 'Custom' ? customGender || 'Custom' : genderOption
          }
          selectedOption={
            (GENDER_OPTIONS as readonly string[]).includes(genderOption)
              ? genderOption
              : 'Custom'
          }
          disabled={disabled}
          onSelect={onGenderSelect}
        />
        {genderOption === 'Custom' ? (
          <SellField label="Your gender" id="pf-gender-custom">
            <input
              id="pf-gender-custom"
              className={INPUT_CLASS}
              value={customGender}
              onChange={(e) => onCustomGenderChange(e.target.value)}
              maxLength={CUSTOM_GENDER_MAX}
              disabled={disabled}
            />
          </SellField>
        ) : null}
      </div>
      {/* Account rows — read-only like mobile; contact edits live
          under settings → Personal info. */}
      <dl className="mt-5 space-y-4">
        <div>
          <dt className="text-caption font-medium text-text-secondary">Email</dt>
          <dd className="mt-1 py-1 text-body text-text-muted">{email ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-caption font-medium text-text-secondary">Email verification</dt>
          <dd className="mt-1 py-1 text-body text-text-muted">
            {emailVerified === true
              ? 'Verified'
              : emailVerified === false
                ? 'Not verified'
                : 'Not available'}
          </dd>
        </div>
      </dl>
    </section>
  );
}
