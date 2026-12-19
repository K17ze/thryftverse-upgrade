'use client';

/**
 * LiveItemStep — the per-item editor for a real import item (web analogue
 * of mobile's CatalogImportItemScreen). The dominant objects are the
 * listing media and the field diff — flat canvas, hairline separators.
 * Edits write through PATCH /catalog-imports/items/:id with the item's
 * field_revision (If-Match); the server recomputes readiness, so a fixed
 * needs_input item can become importable. Include/Exclude ride the same
 * patch as seller_decision.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppImage } from '@/components/ui/AppImage';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Spinner } from '@/components/ui/Spinner';
import {
  CatalogImportError,
  fetchImportItem,
  patchImportItem,
  type ImportItemDTO,
} from '@/lib/api/services/catalogImport';
import { useExtractionCandidates } from './useExtractionCandidates';
import { useTaxonomy } from '@/lib/hooks/sell/useTaxonomy';
import { sizesForCategoryRoute } from '@/lib/contracts/taxonomy';

type Confidence = 'high' | 'medium' | 'low';

interface NormalisedField {
  value?: unknown;
  sourceValue?: unknown;
  confidence?: Confidence | number;
}

interface FieldSpec {
  key: string;
  label: string;
}

const FIELD_SPECS: readonly FieldSpec[] = [
  { key: 'title', label: 'Title' },
  { key: 'description', label: 'Description' },
  { key: 'price_gbp', label: 'Price' },
  { key: 'currency', label: 'Currency' },
  { key: 'category', label: 'Category' },
  { key: 'brand', label: 'Brand' },
  { key: 'size', label: 'Size' },
  { key: 'condition', label: 'Condition' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'sku', label: 'SKU' },
];

/**
 * Fields whose values live in the taxonomy vocabulary (wave 81, mobile
 * parity). 'closed' vocabularies (category, condition) replace the free
 * text with a vocabulary select — a free-text category is non-canonical
 * garbage. 'open' vocabularies (brand, size) keep the free-text input and
 * gain a canonical quick-pick that fills it: the write path accepts
 * off-taxonomy values, so the seller's own spelling stays enterable.
 */
const TAXONOMY_FIELDS: Record<string, 'closed' | 'open'> = {
  category: 'closed',
  condition: 'closed',
  brand: 'open',
  size: 'open',
};

function stringify(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.length > 0 ? value : null;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    const json = JSON.stringify(value);
    return json && json !== 'null' ? json : null;
  } catch {
    return null;
  }
}

function normaliseConfidence(raw: unknown): Confidence {
  if (raw === 'high' || raw === 'medium' || raw === 'low') return raw;
  if (typeof raw === 'number') {
    if (raw >= 0.85) return 'high';
    if (raw >= 0.5) return 'medium';
    return 'low';
  }
  return 'medium';
}

const READINESS_LABEL: Partial<Record<ImportItemDTO['readiness'], string>> = {
  ready: 'Ready to import',
  needs_input: 'Needs input',
  probable_duplicate: 'Possible duplicate',
  media_pending: 'Photos still syncing',
  mapping_pending: 'Still processing',
  source_changed: 'Changed at source',
  excluded: 'Excluded',
};

interface LiveItemStepProps {
  itemId: string;
  /** The row from the list — shown instantly while the fresh item loads. */
  seed: ImportItemDTO;
  onDone: (dirty: boolean) => void;
}

export function LiveItemStep({ itemId, seed, onDone }: LiveItemStepProps) {
  const [item, setItem] = useState<ImportItemDTO>(seed);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  /** Editing a normalised field; fromExtraction routes the save through the
   *  field-decision path so the provenance chain is preserved. */
  const [editing, setEditing] = useState<{
    key: string;
    label: string;
    current: string;
    fromExtraction?: { candidateId: string };
  } | null>(null);
  const [draft, setDraft] = useState('');
  const extraction = useExtractionCandidates(itemId);

  const load = useCallback(async () => {
    try {
      const fresh = await fetchImportItem(itemId);
      setItem(fresh);
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof CatalogImportError ? cause.message : 'Couldn’t load the item.',
      );
    }
  }, [itemId]);

  useEffect(() => {
    void load();
  }, [load]);

  const fields = useMemo<Record<string, NormalisedField>>(() => {
    const raw = item.normalisedFields;
    return raw && typeof raw === 'object' ? (raw as Record<string, NormalisedField>) : {};
  }, [item]);

  // ── Taxonomy vocabulary (wave 81, mobile parity) — the edit panel's
  // vocabulary options for the taxonomy-typed fields, and the id→name
  // resolution the diff rows render through. ──
  const { taxonomy } = useTaxonomy();

  /** The vocabulary for the field being edited — null for free-text fields.
   *  Category options carry the node id as the value (the canonical form the
   *  importer emits and the write path converges on); leaf labels are
   *  parent-prefixed so duplicate names ('Clothing' under four roots) stay
   *  unambiguous. Size options route through the item's current category —
   *  the same family routing the composer uses. */
  const editVocabulary = useMemo(() => {
    if (!editing) return null;
    const kind = TAXONOMY_FIELDS[editing.key];
    if (!kind) return null;
    if (editing.key === 'category') {
      return {
        kind,
        options: taxonomy.categories.map((node) => {
          const parent = node.parentId
            ? taxonomy.categories.find((n) => n.id === node.parentId)
            : undefined;
          return {
            value: node.id,
            label: parent ? `${parent.name} · ${node.name}` : node.name,
          };
        }),
      };
    }
    if (editing.key === 'condition') {
      return {
        kind,
        options: taxonomy.conditions.map((node) => ({
          value: node.name,
          label: node.name,
        })),
      };
    }
    if (editing.key === 'brand') {
      return {
        kind,
        options: taxonomy.brands.map((node) => ({
          value: node.name,
          label: node.name,
        })),
      };
    }
    const categoryValue = stringify(fields.category?.value);
    return {
      kind,
      options: sizesForCategoryRoute(
        taxonomy.sizes,
        taxonomy.categories,
        categoryValue || undefined,
      ).map((node) => ({ value: node.name, label: node.name })),
    };
  }, [editing, taxonomy, fields]);

  const title = stringify(fields.title?.value) ?? item.externalItemId ?? 'Untitled';
  const media = (item.media ?? [])
    .filter((m) => m.fetchStatus === 'verified' && m.previewUrl)
    .sort((a, b) => a.position - b.position);

  const applyPatch = useCallback(
    async (patch: {
      fields: Record<string, unknown>;
      sellerDecision?: 'selected' | 'excluded';
    }) => {
      setSaving(true);
      try {
        const updated = await patchImportItem(item.id, item.fieldRevision, patch);
        setItem(updated);
        setDirty(true);
        setError(null);
      } catch (cause) {
        // Stale revision or network — resync and surface it inline.
        setError(
          cause instanceof CatalogImportError
            ? cause.message
            : 'Couldn’t save the change.',
        );
        void load();
      } finally {
        setSaving(false);
      }
    },
    [item.id, item.fieldRevision, load],
  );

  const saveEdit = useCallback(() => {
    if (!editing) return;
    const next = draft.trim();
    setEditing(null);
    if (next === editing.current) return;
    if (editing.fromExtraction) {
      // Save rides the decision path as 'edited' — provenance preserved and
      // the field_revision bump resyncs via load().
      void extraction
        .decide(editing.key, 'edited', item.fieldRevision, next, editing.fromExtraction.candidateId)
        .then(() => {
          setDirty(true);
          void load();
        });
    } else {
      void applyPatch({ fields: { [editing.key]: next } });
    }
  }, [editing, draft, applyPatch, extraction, item.fieldRevision, load]);

  const decision = item.sellerDecision ?? 'undecided';
  const readiness = READINESS_LABEL[item.readiness];
  const issues = item.blockingIssues ?? [];

  return (
    <div>
      <h1 className="text-screen-title text-text-primary clamp-2">{title}</h1>
      {readiness ? (
        <p
          className={`mt-1 text-meta ${
            item.readiness === 'ready' ? 'text-success-text' : 'text-warning-text'
          }`}
        >
          {readiness}
        </p>
      ) : null}

      {/* ── Media rail — the dominant visual object ── */}
      <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {media.length > 0 ? (
          media.map((m) => (
            <span
              key={m.id}
              className="relative h-24 w-24 shrink-0 overflow-hidden rounded-md bg-surface-alt"
            >
              <AppImage src={m.previewUrl as string} alt="" fill sizes="96px" />
            </span>
          ))
        ) : (
          <span
            aria-hidden
            className="flex h-24 w-24 shrink-0 items-center justify-center rounded-md bg-surface-alt text-text-muted"
          >
            <Icon name="image" size={22} />
          </span>
        )}
      </div>

      {/* ── Seller decision — two-state, no chrome ── */}
      <div className="mt-5 flex gap-2">
        <Button
          variant={decision === 'selected' ? 'primary' : 'outline'}
          size="sm"
          disabled={saving}
          onClick={() => void applyPatch({ fields: {}, sellerDecision: 'selected' })}
        >
          Include
        </Button>
        <Button
          variant={decision === 'excluded' ? 'primary' : 'outline'}
          size="sm"
          disabled={saving}
          onClick={() => void applyPatch({ fields: {}, sellerDecision: 'excluded' })}
        >
          Skip this item
        </Button>
        {saving ? <Spinner size={16} className="self-center" /> : null}
      </div>

      {/* ── Extraction — advisory, seller-triggered (mobile parity) ── */}
      <div className="mt-5">
        {extraction.isRunning || extraction.triggering ? (
          <p className="flex items-center gap-2 text-body text-text-secondary">
            <Spinner size={14} /> Reading the photo for field suggestions…
          </p>
        ) : extraction.isAvailable && !extraction.run?.candidates.length ? (
          <button
            type="button"
            disabled={saving || media.length === 0}
            onClick={() => void extraction.triggerExtraction()}
            className="pressable flex items-center gap-2 text-body font-medium text-text-primary"
          >
            <Icon name="sparkles" size={14} />
            {media.length === 0
              ? 'No photo to extract from'
              : extraction.run?.outcome === 'failed'
                ? 'Try extracting from the photo again'
                : 'Suggest fields from the photo'}
          </button>
        ) : extraction.isEmpty ? (
          <p className="text-body text-text-muted">
            Nothing usable found in the photo — fill fields manually.
          </p>
        ) : extraction.run?.outcome === 'unavailable_no_model' ? null : null}
        {extraction.error ? (
          <p className="mt-2 text-meta text-warning-text">{extraction.error}</p>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-body text-danger-text">
          {error}
        </p>
      ) : null}

      {/* ── Blocking issues — compact, glyph + recovery hint ── */}
      {issues.length > 0 ? (
        <ul className="mt-6 divide-y divide-border-subtle border-y border-border-subtle">
          {issues.map((issue, i) => (
            <li key={`${issue.code}-${i}`} className="flex gap-2.5 py-3">
              <Icon name="warning" size={14} className="mt-1 shrink-0 text-warning-text" />
              <span className="min-w-0">
                <span className="block text-body text-text-primary">{issue.message}</span>
                {issue.recoveryHint ? (
                  <span className="mt-0.5 block text-meta text-text-muted">
                    {issue.recoveryHint}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {/* ── Field diffs — imported → resolved, tap a row to edit ── */}
      <ul className="mt-6 divide-y divide-border-subtle border-y border-border-subtle">
        {FIELD_SPECS.map((spec) => {
          const field = fields[spec.key];
          const imported = stringify(field?.sourceValue);
          const resolved = stringify(field?.value);
          // Wave 80 left the category row rendering the raw canonical node
          // id ('women-clothing'). Resolve it to the display name for
          // rendering only — the edit prefill and the changed-comparison
          // keep the canonical value the patch writes. Brand/size canonical
          // forms are already display names; the imported side stays the
          // source truth verbatim.
          const displayResolved =
            spec.key === 'category' && resolved
              ? taxonomy.categories.find((n) => n.id === resolved)?.name ?? resolved
              : resolved;
          const candidate = extraction.topCandidateFor(spec.key);
          if (imported === null && resolved === null && !candidate) return null;
          const changed = imported !== null && imported !== resolved;
          const candidateText = candidate ? stringify(candidate.value) : null;
          return (
            <li key={spec.key}>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setEditing({ key: spec.key, label: spec.label, current: resolved ?? '' });
                  setDraft(resolved ?? '');
                }}
                className="pressable flex w-full items-baseline gap-4 py-3 text-left"
              >
                <span className="w-24 shrink-0 text-meta text-text-muted">{spec.label}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body text-text-primary">
                    {displayResolved ?? <span className="text-text-muted">Empty</span>}
                  </span>
                  {changed ? (
                    <span className="block truncate text-meta text-text-muted line-through">
                      {imported}
                    </span>
                  ) : null}
                </span>
                {field?.confidence !== undefined ? (
                  <span
                    className={`shrink-0 text-caption ${
                      normaliseConfidence(field.confidence) === 'low'
                        ? 'text-warning-text'
                        : 'text-text-muted'
                    }`}
                  >
                    {normaliseConfidence(field.confidence)}
                  </span>
                ) : null}
                <Icon name="edit" size={14} className="shrink-0 self-center text-text-muted" />
              </button>
              {candidate && candidateText ? (
                <div className="flex items-center gap-3 border-t border-border-subtle bg-surface-alt/50 px-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body text-text-primary">
                      {candidateText}
                    </span>
                    <span className="block text-meta text-text-muted">
                      Suggested from the photo
                      {candidate.calibratedConfidence !== null
                        ? ` · ${Math.round(candidate.calibratedConfidence * 100)}%`
                        : ''}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={extraction.deciding}
                    onClick={() =>
                      void extraction
                        .decide(spec.key, 'accepted', item.fieldRevision, undefined, candidate.id)
                        .then(() => {
                          setDirty(true);
                          void load();
                        })
                    }
                    className="pressable shrink-0 text-body font-medium text-success-text"
                  >
                    Use
                  </button>
                  <button
                    type="button"
                    disabled={extraction.deciding}
                    onClick={() => {
                      setEditing({
                        key: spec.key,
                        label: spec.label,
                        current: candidateText,
                        fromExtraction: { candidateId: candidate.id },
                      });
                      setDraft(candidateText);
                    }}
                    className="pressable shrink-0 text-body font-medium text-text-secondary"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    aria-label={`Dismiss suggestion for ${spec.label}`}
                    disabled={extraction.deciding}
                    onClick={() =>
                      void extraction.decide(
                        spec.key,
                        'rejected',
                        item.fieldRevision,
                        undefined,
                        candidate.id,
                      )
                    }
                    className="pressable shrink-0 text-text-muted"
                  >
                    <Icon name="close" size={14} />
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {Object.keys(fields).length === 0 ? (
        <p className="mt-6 text-body text-text-muted">
          No fields were extracted for this item.
        </p>
      ) : null}

      {/* ── Inline edit — one field at a time. Taxonomy-typed fields edit
          through the taxonomy vocabulary (wave 81, mobile parity): a closed
          vocabulary (category, condition) replaces the free text with a
          vocabulary select; the open vocabularies (brand, size) keep the
          free-text input and gain a canonical quick-pick that fills it. ── */}
      {editing ? (
        <div className="mt-6 rounded-lg border border-border-subtle p-4">
          <label
            htmlFor="import-field-edit"
            className="block text-label text-text-muted"
          >
            {editing.label}
          </label>
          {editVocabulary?.kind === 'closed' ? (
            <select
              id="import-field-edit"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="mt-2 w-full rounded-md border border-border-subtle bg-transparent px-3 py-2 text-body text-text-primary outline-none focus:border-text-primary"
            >
              {/* An unset value (an unmapped row) reads as unselected —
                  the select never implies a pick nobody made. */}
              {!draft ? <option value="">Select…</option> : null}
              {/* A value outside the vocabulary (a legacy row) stays
                  selectable as itself — the panel never silently replaces
                  what the seller is editing. */}
              {draft && !editVocabulary.options.some((o) => o.value === draft) ? (
                <option value={draft}>{draft}</option>
              ) : null}
              {editVocabulary.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : (
            <>
              {editVocabulary ? (
                <select
                  aria-label={`Pick a canonical ${editing.label.toLowerCase()}`}
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setDraft(e.target.value);
                  }}
                  className="mt-2 w-full rounded-md border border-border-subtle bg-transparent px-3 py-2 text-body text-text-primary outline-none focus:border-text-primary"
                >
                  <option value="">
                    Pick a canonical {editing.label.toLowerCase()}…
                  </option>
                  {editVocabulary.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : null}
              <input
                id="import-field-edit"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveEdit();
                  if (e.key === 'Escape') setEditing(null);
                }}
                autoFocus
                placeholder={editVocabulary ? 'Or type your own' : undefined}
                className="mt-2 w-full rounded-md border border-border-subtle bg-transparent px-3 py-2 text-body text-text-primary outline-none focus:border-text-primary"
              />
            </>
          )}
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button size="sm" disabled={saving} onClick={saveEdit}>
              Save
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mt-8 border-t border-border-subtle pt-5">
        <Button variant="outline" fullWidth onClick={() => onDone(dirty)}>
          Back to review
        </Button>
      </div>
    </div>
  );
}
