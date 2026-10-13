'use client';

/**
 * ProfileFieldsSection — the "Public profile" field grid of
 * /profile/edit: name, username (with availability feedback), pronouns,
 * location, bio with the in-field counter, and the website field that
 * revalidates on blur. Pure rendering — values, errors and edits flow
 * through props; the page owns the state, save ordering and validation
 * timing.
 */

import type { RefObject } from 'react';
import { INPUT_CLASS, SellField } from '@/components/sell/SellField';

/** Field maximums — the backend's PATCH schema is the contract
 *  (users.ts:160-178); the inputs enforce them at the boundary. */
const LIMITS = {
  name: 120,
  username: 32,
  pronouns: 60,
  bio: 500,
  location: 120,
  website: 255,
} as const;

/** Website validation — the same rule save() runs at commit time; the
 *  field revalidates on blur. Empty is allowed (the field is optional). */
export function websiteUrlError(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
    );
    if (
      !['https:', 'http:'].includes(parsed.protocol) ||
      !parsed.hostname.includes('.') ||
      /\s/.test(trimmed)
    ) {
      throw new Error('Invalid URL');
    }
  } catch {
    return 'Enter a valid URL (e.g. https://example.com)';
  }
  return '';
}

export interface ProfileFieldValues {
  name: string;
  username: string;
  pronouns: string;
  location: string;
  bio: string;
  website: string;
}

interface ProfileFieldsSectionProps {
  values: ProfileFieldValues;
  errors: {
    name?: string;
    username?: string;
    website?: string;
  };
  /** Live availability readout — suppressed while an error shows. */
  usernameHint?: string;
  disabled: boolean;
  /** Focus targets for the first invalid field on save. */
  inputRefs: {
    name: RefObject<HTMLInputElement | null>;
    username: RefObject<HTMLInputElement | null>;
    website: RefObject<HTMLInputElement | null>;
  };
  onChange: (key: keyof ProfileFieldValues, value: string) => void;
  /** Website revalidates on blur — the same check save() runs. */
  onWebsiteBlur: () => void;
}

export function ProfileFieldsSection({
  values,
  errors,
  usernameHint,
  disabled,
  inputRefs,
  onChange,
  onWebsiteBlur,
}: ProfileFieldsSectionProps) {
  const bioNearLimit = values.bio.length >= LIMITS.bio * 0.9;
  return (
    <section aria-label="Public profile">
      <h2 className="text-label tracking-label text-text-muted">Public profile</h2>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        <SellField
          label="Name"
          id="pf-name"
          required
          done={Boolean(values.name.trim())}
          error={errors.name}
        >
          <input
            id="pf-name"
            ref={inputRefs.name}
            className={INPUT_CLASS}
            value={values.name}
            onChange={(e) => onChange('name', e.target.value)}
            maxLength={LIMITS.name}
            disabled={disabled}
            placeholder="Your name"
            autoComplete="name"
          />
        </SellField>
        <SellField
          label="Username"
          id="pf-username"
          error={errors.username}
          hint={errors.username ? undefined : usernameHint}
        >
          <input
            id="pf-username"
            ref={inputRefs.username}
            className={INPUT_CLASS}
            value={values.username}
            onChange={(e) => onChange('username', e.target.value)}
            maxLength={LIMITS.username}
            disabled={disabled}
            placeholder="username"
            autoComplete="username"
            autoCapitalize="none"
            inputMode="text"
          />
        </SellField>
        <SellField label="Pronouns" id="pf-pronouns">
          <input
            id="pf-pronouns"
            className={INPUT_CLASS}
            value={values.pronouns}
            onChange={(e) => onChange('pronouns', e.target.value)}
            maxLength={LIMITS.pronouns}
            disabled={disabled}
            placeholder="they/them, she/her, he/him"
            autoCapitalize="none"
          />
        </SellField>
        <SellField label="Location" id="pf-location">
          <input
            id="pf-location"
            className={INPUT_CLASS}
            value={values.location}
            onChange={(e) => onChange('location', e.target.value)}
            maxLength={LIMITS.location}
            disabled={disabled}
            placeholder="City, Country"
          />
        </SellField>
        <div className="sm:col-span-2">
          <SellField label="Bio" id="pf-bio">
            <div className="relative">
              <textarea
                id="pf-bio"
                className={`${INPUT_CLASS} h-auto resize-none py-2.5 pb-7`}
                rows={4}
                maxLength={LIMITS.bio}
                value={values.bio}
                disabled={disabled}
                onChange={(e) => onChange('bio', e.target.value)}
                placeholder="Tell people about yourself…"
              />
              {/* The mobile counter sits inside the field surface —
                  tabular-nums, danger past 90% of the cap. */}
              <span
                className={`pointer-events-none absolute bottom-2 right-3.5 text-meta tabular-nums ${
                  bioNearLimit ? 'text-danger-text' : 'text-text-muted'
                }`}
              >
                {values.bio.length}/{LIMITS.bio}
              </span>
            </div>
          </SellField>
        </div>
        <div className="sm:col-span-2 sm:grid sm:grid-cols-2 sm:gap-5">
          <SellField label="Website" id="pf-website" error={errors.website}>
            <input
              id="pf-website"
              ref={inputRefs.website}
              className={INPUT_CLASS}
              value={values.website}
              onChange={(e) => onChange('website', e.target.value)}
              onBlur={onWebsiteBlur}
              maxLength={LIMITS.website}
              disabled={disabled}
              placeholder="https://"
              inputMode="url"
              autoCapitalize="none"
            />
          </SellField>
        </div>
      </div>
    </section>
  );
}
