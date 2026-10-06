'use client';

/**
 * LiveReviewStep — the real batch items review (live mode analogue of
 * ReviewStep). One hairline row per ImportItemDTO: verified media thumb,
 * normalised title/price, the readiness state and blocking issues the
 * server reported. Only items the server marked ready can import; rows
 * needing input must be explicitly skipped before the CTA unlocks
 * (mobile parity — approve is blocked while needs_input items remain
 * undecided). Confirm hands the exclusion set to the run, which persists
 * them as seller_decision='excluded' and approves with selectAll.
 */

import { useMemo, useState } from 'react';
import { AppImage } from '@/components/ui/AppImage';
import { Button } from '@/components/ui/Button';
import { CheckMark } from '@/components/ui/CheckMark';
import { Icon } from '@/components/ui/Icon';
import type { ImportItemDTO, ImportMediaDTO } from '@/lib/api/services/catalogImport';

function previewUrl(media: ImportMediaDTO[] | undefined): string | null {
  const verified = (media ?? []).find((m) => m.fetchStatus === 'verified' && m.previewUrl);
  return verified?.previewUrl ?? null;
}

function fieldValue(fields: Record<string, unknown> | null, key: string): string | null {
  const entry = fields?.[key];
  if (entry && typeof entry === 'object') {
    const value = (entry as Record<string, unknown>).value;
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number') return String(value);
  }
  return null;
}

function titleOf(item: ImportItemDTO): string {
  return (
    fieldValue(item.normalisedFields, 'title') ??
    fieldValue(item.normalisedFields, 'name') ??
    item.externalItemId ??
    'Untitled'
  );
}

function priceOf(item: ImportItemDTO): string | null {
  const raw = fieldValue(item.normalisedFields, 'price_gbp');
  if (!raw) return null;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? `£${n.toFixed(2)}` : raw;
}

const READINESS_LABEL: Partial<Record<ImportItemDTO['readiness'], string>> = {
  ready: 'Ready',
  needs_input: 'Needs input',
  probable_duplicate: 'Possible duplicate',
  media_pending: 'Photos still syncing',
  mapping_pending: 'Still processing',
  source_changed: 'Changed at source',
  excluded: 'Excluded',
};

interface LiveReviewStepProps {
  items: ImportItemDTO[];
  fileName: string | null;
  onConfirm: (excludedIds: string[]) => void;
  /** Opens the per-item editor — needs_input rows get fixed here, not
   *  just skipped (mobile parity: the tile opens CatalogImportItemScreen). */
  onInspect: (item: ImportItemDTO) => void;
}

export function LiveReviewStep({ items, fileName, onConfirm, onInspect }: LiveReviewStepProps) {
  /** Items the seller has explicitly marked to skip. */
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());

  const derived = useMemo(() => {
    let importable = 0;
    let autoSkipped = 0;
    let undecided = 0;
    const excludedIds: string[] = [];
    for (const item of items) {
      const isReady = item.readiness === 'ready' && !(item.blockingIssues?.length ?? 0);
      const isSkipped = skipped.has(item.id) || item.sellerDecision === 'excluded';
      if (isReady && !isSkipped) {
        importable += 1;
      } else {
        excludedIds.push(item.id);
        if (item.readiness === 'needs_input' && !isSkipped) undecided += 1;
        else autoSkipped += 1;
      }
    }
    return { importable, autoSkipped, undecided, excludedIds };
  }, [items, skipped]);

  const toggle = (id: string) =>
    setSkipped((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const blocked = derived.undecided > 0;

  return (
    <div>
      <h1 className="text-screen-title text-text-primary">Review your listings</h1>
      <p className="mt-2 max-w-dialog text-body text-text-secondary">
        {items.length} item{items.length === 1 ? '' : 's'} found
        {fileName ? ` in ${fileName}` : ''} — uncheck any you don’t want imported.
        They land as private drafts.
      </p>

      <ul className="mt-6 divide-y divide-border-subtle border-y border-border-subtle">
        {items.map((item) => {
          const ready = item.readiness === 'ready' && !(item.blockingIssues?.length ?? 0);
          const serverExcluded = item.sellerDecision === 'excluded';
          const off = !ready || skipped.has(item.id) || serverExcluded;
          const needsDecision = item.readiness === 'needs_input' && !skipped.has(item.id);
          const thumb = previewUrl(item.media);
          const price = priceOf(item);
          const issue = item.blockingIssues?.[0];
          const readiness = READINESS_LABEL[item.readiness];
          return (
            <li key={item.id} className="flex items-center gap-3.5 py-3">
              <button
                type="button"
                role="checkbox"
                aria-checked={!off}
                aria-label={`Include ${titleOf(item)}`}
                disabled={serverExcluded}
                onClick={() => toggle(item.id)}
                className="pressable flex h-11 w-11 shrink-0 items-center justify-center"
              >
                <CheckMark checked={!off} />
              </button>
              <button
                type="button"
                aria-label={`Review ${titleOf(item)}`}
                onClick={() => onInspect(item)}
                className="pressable flex min-w-0 flex-1 items-center gap-3.5 text-left"
              >
                {thumb ? (
                  <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md bg-surface-alt">
                    <AppImage src={thumb} alt="" fill sizes="48px" />
                  </span>
                ) : (
                  <span
                    aria-hidden
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-surface-alt text-text-muted"
                  >
                    <Icon name="image" size={18} />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span
                    className={`clamp-1 block text-body-emphasis font-medium ${
                      off ? 'text-text-muted line-through' : 'text-text-primary'
                    }`}
                  >
                    {titleOf(item)}
                  </span>
                  <span
                    className={`mt-0.5 block truncate text-meta ${
                      needsDecision ? 'text-warning-text' : 'text-text-muted'
                    }`}
                  >
                    {needsDecision
                      ? 'Needs input — tap to fix or skip'
                      : skipped.has(item.id)
                        ? 'Skipped'
                        : issue
                          ? issue.message
                          : readiness
                            ? readiness
                            : price
                              ? price
                              : null}
                  </span>
                </span>
                {price ? (
                  <span className="tnum shrink-0 text-body font-semibold text-text-primary">
                    {price}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-6 flex items-center justify-between gap-4">
        <p className="text-caption text-text-muted">
          {derived.importable} to import
          {derived.autoSkipped > 0 ? ` · ${derived.autoSkipped} skipped` : ''}
        </p>
        <Button
          size="lg"
          disabled={derived.importable === 0 || blocked}
          onClick={() => onConfirm(derived.excludedIds)}
        >
          Import {derived.importable} listing{derived.importable === 1 ? '' : 's'}
        </Button>
      </div>
      {blocked ? (
        <p className="mt-3 text-caption text-text-muted">
          {derived.undecided} item{derived.undecided === 1 ? '' : 's'} need input —
          open {derived.undecided === 1 ? 'it' : 'them'} to fill in what’s
          missing, or uncheck to skip.
        </p>
      ) : null}
    </div>
  );
}
