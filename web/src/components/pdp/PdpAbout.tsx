'use client';

/**
 * PdpAbout — "About this item", the eBay item-specifics beat. The section
 * leads with the condition evidence (grade + plain-English definition +
 * a media jump — ported from the mobile ItemDetailItemDetails honesty
 * block), then the two-column specifics ledger built only from real
 * Listing contract fields, and the seller's own description behind
 * progressive disclosure closes the section — structured specifics
 * before free text, the eBay View Item module order (research
 * 02-competitor-ebay §2.10). Category depth (Material/Construction/
 * Specification/Service/Provenance groups) resolves through the ported
 * mobile evidence grammar (pdpEvidence ← platform/commerce/
 * categoryEvidence.ts), so a watch, car or yacht listing gets its
 * authored spec rows — reference, movement, mileage, survey — not a
 * generic fallback. Seller-declared attributes the contract doesn't
 * declare yet are read dynamically off the payload so live responses
 * surface automatically; absent keys render nothing — the ledger never
 * fabricates. A size-guide link opens the reference sheet when the
 * category is size-relevant, and the row ends with the honest listed
 * date.
 */

import { useEffect, useRef, useState } from 'react';
import type { Listing, ListingCondition } from '@/lib/contracts/domain';
import { Icon } from '@/components/ui/Icon';
import { categoryLabel } from '@/components/search/categoryDirectoryStore';
import { formatDate } from '@/lib/utils/format';
import { SizeGuideSheet, resolveSizeGuide } from './SizeGuideSheet';
import { PdpSectionTitle } from './PdpSectionTitle';
import { resolveEvidenceGroups } from './pdpEvidence';
import { SELLER_SUSTAINABILITY_TAGS } from '../../../../packages/contracts/sustainabilityTags';
import { scrollElementTo } from '@/lib/lenis';

interface PdpAboutProps {
  listing: Listing;
}

/**
 * Condition accent + plain-English definition — mirrors the mobile
 * itemDetailDerived conditionMeta map. 'New without tags' carries the
 * literal meaning of the grade; the definition stays absent only when the
 * grade itself is unmapped. Exported: the buy lockup's condition
 * disclosure (PdpPriceBlock) reads the same canonical vocabulary — one
 * source, never a paraphrased second set of definitions.
 */
export const CONDITION_META: Partial<
  Record<ListingCondition, { dot: string; definition: string }>
> = {
  'New with tags': {
    dot: 'text-success-text',
    definition: 'Unworn, with original tags and packaging intact.',
  },
  'New without tags': {
    dot: 'text-success-text',
    definition: 'Unworn — original tags removed.',
  },
  'Very good': {
    dot: 'text-commerce-trust',
    definition: 'No visible flaws; minimal signs of wear.',
  },
  Good: {
    dot: 'text-warning-text',
    definition: 'Light wear consistent with gentle use; no major flaws.',
  },
  Satisfactory: {
    dot: 'text-antique-gold',
    definition: 'Visible wear or minor flaws; fully wearable.',
  },
};

export function PdpAbout({ listing }: PdpAboutProps) {
  const record = listing as unknown as Record<string, unknown>;
  const pick = (key: string): string | null => {
    const value = record[key] ?? listing.attributes?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    return null;
  };

  const categoryName = categoryLabel(listing.category);

  const conditionMeta = CONDITION_META[listing.condition];
  const sizeGuide = resolveSizeGuide(listing);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const descRef = useRef<HTMLParagraphElement>(null);

  // Measure real rendered overflow once the clamped paragraph lays out —
  // a short description never earns a Read more affordance.
  useEffect(() => {
    const el = descRef.current;
    if (!el) return;
    setOverflows(el.scrollHeight > el.clientHeight + 1);
  }, [listing.description]);

  const scrollToGallery = () => {
    const el = document.getElementById('pdp-gallery');
    if (el) scrollElementTo(el);
  };

  // Condition is deliberately absent from the ledger — the evidence block
  // directly above already renders the grade with its definition, so a
  // spec row repeating it is duplication, not signal (mobile omits it
  // from the evidence input for the same reason). The description is
  // likewise already rendered as the seller's own paragraph below —
  // free text follows the structured specifics, never leads them.

  // Identity rows — always in this order; the typed contract fields the
  // buy panel's facts grid can't hold. Seller-declared colour/style sit
  // with them: on fashion they're near-primary spec.
  const identityRows = [
    { label: 'Brand', value: listing.brand },
    { label: 'Size', value: listing.size ?? 'One size' },
    { label: 'Category', value: categoryName },
    { label: 'Type', value: listing.subcategory ?? null },
    { label: 'Colour', value: pick('colour') ?? pick('color') },
    { label: 'Style', value: pick('style') },
  ].filter((s) => !!s.value);

  // Category-aware depth — the ported mobile resolver orders and labels
  // the seller-declared evidence (material → measurements → service →
  // provenance; vehicle spec → service history → ownership…). `brand` is
  // withheld from the input on purpose: the resolver aliases it into
  // Model/Creator/Make when those keys are absent, which would restate
  // the Brand row under a second label — duplication, not signal. Keys
  // the identity rows or the blocks above already cover are dropped.
  const COVERED = new Set([
    'brand',
    'size',
    'category',
    'subcategory',
    'condition',
    'description',
  ]);
  const evidenceSections = resolveEvidenceGroups({
    category: listing.category,
    subcategory: listing.subcategory,
    size: listing.size,
    material: listing.materialComposition ?? pick('material'),
    measurements: pick('measurements'),
    flaws: pick('flaws'),
    reference: pick('reference'),
    movement: pick('movement'),
    caseSize: pick('caseSize'),
    serviceHistory: pick('serviceHistory'),
    boxPapers: pick('boxPapers'),
    dimensions: pick('dimensions'),
    hardware: pick('hardware'),
    exteriorCondition: pick('exteriorCondition'),
    interiorCondition: pick('interiorCondition'),
    includedAccessories: pick('includedAccessories'),
    serialImagery: pick('serialImagery'),
    provenance: pick('provenance'),
    model: pick('model'),
    storage: pick('storage'),
    batteryCondition: pick('batteryCondition'),
    functionalIssues: pick('functionalIssues'),
    warranty: pick('warranty'),
    creator: pick('creator'),
    year: pick('year'),
    medium: pick('medium'),
    edition: pick('edition'),
    make: pick('make'),
    mileage: pick('mileage'),
    transmission: pick('transmission'),
    fuelType: pick('fuelType'),
    bodyType: pick('bodyType'),
    serviceRecords: pick('serviceRecords'),
    motInspection: pick('motInspection'),
    mechanicalCondition: pick('mechanicalCondition'),
    inspectionAvailable: pick('inspectionAvailable'),
    inspectionReport: pick('inspectionReport'),
    v5Logbook: pick('v5Logbook'),
    numberOfOwners: pick('numberOfOwners'),
    financeStatus: pick('financeStatus'),
    length: pick('length'),
    beam: pick('beam'),
    draft: pick('draft'),
    displacement: pick('displacement'),
    engineType: pick('engineType'),
    engineHours: pick('engineHours'),
    surveyAvailable: pick('surveyAvailable'),
    surveyDate: pick('surveyDate'),
    surveyReport: pick('surveyReport'),
    registration: pick('registration'),
    flag: pick('flag'),
    ownershipDocs: pick('ownershipDocs'),
    viewingAvailable: pick('viewingAvailable'),
    viewingLocation: pick('viewingLocation'),
    seaTrialAvailable: pick('seaTrialAvailable'),
  })
    .map((g) => ({
      title: g.title === 'Key details' ? null : g.title,
      rows: g.items
        .filter((i) => !COVERED.has(i.key))
        .map((i) => ({ label: i.label, value: i.value })),
    }))
    .filter((s) => s.rows.length > 0);

  // Item weight — a typed evidence column (listings.weight_kg) with no
  // slot in the category grammar; it closes the ledger.
  const weightRow =
    typeof listing.weightKg === 'number' && listing.weightKg > 0
      ? { label: 'Weight', value: `${listing.weightKg} kg` }
      : null;
  if (weightRow) {
    const last = evidenceSections[evidenceSections.length - 1];
    if (last) last.rows.push(weightRow);
    else identityRows.push(weightRow);
  }

  const sections = [
    { title: null as string | null, rows: identityRows },
    ...evidenceSections,
  ].filter((s) => s.rows.length > 0);

  return (
    <section className="border-t border-border-subtle py-6" aria-labelledby="pdp-about">
      <PdpSectionTitle id="pdp-about">About this item</PdpSectionTitle>

      {/* Condition evidence — grade + what the grade means inline; the
          buyer shouldn't have to open a sheet to learn what "Good"
          means. The photos jump stays generic (no photo is tagged as
          condition evidence) and lands back on the media stage. */}
      <div className="mt-4">
        <p className="flex items-center gap-2 text-item-title font-semibold text-text-primary">
          <span
            aria-hidden
            className={`h-2.5 w-2.5 shrink-0 rounded-full bg-current ${conditionMeta?.dot ?? 'text-text-muted'}`}
          />
          {listing.condition}
        </p>
        {conditionMeta ? (
          <p className="mt-1 text-caption leading-relaxed text-text-secondary">
            {conditionMeta.definition}
          </p>
        ) : null}
        {listing.images.filter(Boolean).length > 1 ? (
          <button
            type="button"
            onClick={scrollToGallery}
            className="pressable -ml-1 mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-caption font-semibold text-text-secondary hover:text-text-primary"
          >
            <Icon name="images" size={14} className="shrink-0" />
            View all photos
          </button>
        ) : null}
      </div>

      {listing.sustainabilityTags?.length ? (
        <div className="mt-4" aria-label="Seller-declared sustainability information">
          <p className="text-meta font-semibold text-text-secondary">Seller-declared · not verified</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {listing.sustainabilityTags.map((tag) => {
              const label = SELLER_SUSTAINABILITY_TAGS.find((entry) => entry.id === tag)?.label;
              return label ? (
                <li key={tag} className="rounded-full border border-border-subtle px-3 py-1 text-caption text-text-primary">{label}</li>
              ) : null;
            })}
          </ul>
        </div>
      ) : null}

      {/* Specifics — two-column ledger, hairline rows, label quieter than
          value so the eye lands on what the item is. Multi-section
          payloads (cars, yachts, watches) get a quiet group label between
          row clusters — flat canvas, no card chrome. Structured specifics
          lead the section; the seller's free-text description follows. */}
      <div className="mt-4">
        {sections.map((section, si) => (
          <div key={section.title ?? 'identity'} className={si > 0 ? 'mt-4' : ''}>
            {section.title ? (
              <h3 className="mb-1 text-item-title font-semibold text-text-secondary">
                {section.title}
              </h3>
            ) : null}
            <dl className="grid grid-cols-1 gap-x-10 sm:grid-cols-2">
              {section.rows.map((s) => (
                <div
                  key={s.label}
                  className="flex items-baseline justify-between gap-4 border-b border-border-subtle py-2.5"
                >
                  <dt className="text-caption text-text-muted">{s.label}</dt>
                  <dd className="text-right text-body font-medium capitalize text-text-primary">
                    {s.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>

      {/* Size guide — the same reference sheet the buy panel opens,
          repeated where the size row lives (Vinted's below-fold path). */}
      {sizeGuide ? (
        <button
          type="button"
          onClick={() => setSizeGuideOpen(true)}
          className="pressable -ml-1 mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-caption font-semibold text-text-secondary hover:text-text-primary"
        >
          <Icon name="scan" size={14} className="shrink-0" />
          Size guide
        </button>
      ) : null}

      {/* The seller's own words, line breaks preserved — collapses to four
          lines behind an explicit toggle once the text truly overflows.
          Sits after the specifics ledger: eBay's Item Specifics → Item
          Description order. */}
      {listing.description ? (
        <div className="mt-4">
          <p
            ref={descRef}
            className={`whitespace-pre-line text-pretty text-body leading-relaxed text-text-primary ${
              expanded ? '' : 'line-clamp-4'
            }`}
          >
            {listing.description}
          </p>
          {overflows ? (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="pressable -ml-1 mt-1 inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-caption font-semibold text-text-secondary hover:text-text-primary"
            >
              {expanded ? 'Show less' : 'Read more'}
              <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={14} />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Listed date — the honest posting stamp mobile closes the
          section with. */}
      {listing.createdAt ? (
        <p className="tnum mt-4 text-meta text-text-muted">
          Listed {formatDate(listing.createdAt)}
        </p>
      ) : null}

      <SizeGuideSheet
        open={sizeGuideOpen}
        onClose={() => setSizeGuideOpen(false)}
        guide={sizeGuide}
        currentSize={listing.size}
      />
    </section>
  );
}
