'use client';

/**
 * SellerPolicyDisclosure — web port of the native
 * commerce/detail/SellerPolicyDisclosure: a collapsible "Seller's shop
 * policies" row inside the PDP delivery/returns surface. Up to three
 * authored entries (Shipping / Returns / Other shop information), each
 * a non-empty trimmed string. Collapsed shows a two-line "Label: text"
 * preview of the first entry; expanded lists label + text per entry.
 * Renders nothing when the seller published no policy text — authored
 * copy, never interpreted as eligibility or a delivery guarantee.
 */

import { useState } from 'react';
import type { StorefrontPolicies } from '@/lib/api/services/storefront';
import { Icon } from '@/components/ui/Icon';

interface SellerPolicyDisclosureProps {
  policies: StorefrontPolicies | null | undefined;
  /** Mirrors the native prop — surfaces that present the policies as
   *  review evidence (e.g. a costs sheet) start open; the PDP row
   *  starts collapsed behind its preview. */
  initiallyExpanded?: boolean;
}

const POLICY_ENTRIES = [
  { key: 'shipping', label: 'Shipping' },
  { key: 'returns', label: 'Returns' },
  { key: 'additional', label: 'Other shop information' },
] as const;

export function SellerPolicyDisclosure({
  policies,
  initiallyExpanded = false,
}: SellerPolicyDisclosureProps) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const entries = POLICY_ENTRIES.flatMap(({ key, label }) => {
    const text = policies?.[key];
    return typeof text === 'string' && text.trim().length > 0
      ? [{ key, label, text: text.trim() }]
      : [];
  });

  if (entries.length === 0) return null;

  const preview = `${entries[0].label}: ${entries[0].text}`;

  return (
    <div className="mt-4">
      {/* Same disclosure grammar as the Buyer Protection lockup below:
          a 44px row button, aria-expanded, chevron state; the collapsed
          preview is part of the button's accessible name. */}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="pressable flex min-h-11 w-full items-start gap-3 rounded-md py-1.5 text-left"
      >
        <Icon name="store" size={20} className="mt-0.5 shrink-0 text-text-secondary" />
        <span className="min-w-0 flex-1">
          <span className="block text-body font-medium text-text-primary">
            Seller’s shop policies
          </span>
          {!expanded ? (
            <span className="clamp-2 mt-0.5 block text-caption text-text-secondary">
              {preview}
            </span>
          ) : null}
        </span>
        <Icon
          name={expanded ? 'chevronUp' : 'chevronDown'}
          size={14}
          className="mt-1.5 ml-auto shrink-0 text-text-muted"
        />
      </button>

      {expanded ? (
        <div className="mt-1.5 flex flex-col gap-3 pl-8">
          {entries.map(({ key, label, text }) => (
            <div key={key}>
              <p className="text-caption font-medium text-text-muted">{label}</p>
              <p className="mt-0.5 whitespace-pre-line text-body text-text-primary">
                {text}
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
