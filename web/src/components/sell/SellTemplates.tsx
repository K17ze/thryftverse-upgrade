'use client';

/**
 * SellTemplates — reusable listing templates at the top of the composer.
 *
 * One quiet bar, two affordances: "Templates" opens the picker (apply a
 * saved field set, delete stale ones), "Save as template" captures the
 * current form's fields under a name. Templates carry the draft subset —
 * category, details, description boilerplate, price defaults, postage —
 * never photos or title, which stay per-item.
 *
 * Data comes from useListingTemplates: fixture mode persists to the same
 * localStorage mechanism the drafts use; live mode hits
 * /listing-templates and falls back to local when the endpoint is absent.
 */

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useTaxonomy } from '@/lib/hooks/sell/useTaxonomy';
import { useListingTemplates } from '@/lib/hooks/sell/useListingTemplates';
import { formatPrice } from '@/lib/utils/format';
import { categoryNodeName } from './taxonomy';
import { parsePriceInput } from './model/sellPricing';
import {
  draftPatchFromTemplate,
  templateFieldsFromDraft,
  templateFieldsHaveContent,
  type ListingTemplate,
} from './model/listingTemplate';
import { INPUT_CLASS } from './SellField';
import type { SellDraft } from './constants';

interface SellTemplatesProps {
  draft: SellDraft;
  /** Applies the template's field patch — the workflow's `update`, which
   *  also marks the form dirty so autosave keeps the applied fields. */
  onApply: (patch: Partial<SellDraft>) => void;
}

/** One-line truth about what a template restores — never "everything". */
function templateMeta(
  template: ListingTemplate,
  categories: Parameters<typeof categoryNodeName>[0],
): string {
  const parts: string[] = [];
  const category = categoryNodeName(categories, template.fields.category);
  if (category) parts.push(category);
  if (template.fields.condition) parts.push(template.fields.condition);
  const price = parsePriceInput(template.fields.price);
  if (price != null) parts.push(formatPrice(price));
  if (parts.length === 0 && template.fields.description.trim()) {
    parts.push('Description boilerplate');
  }
  return parts.join(' · ') || 'Fields only';
}

export function SellTemplates({ draft, onApply }: SellTemplatesProps) {
  const { taxonomy } = useTaxonomy();
  const toast = useToast();
  const {
    templates,
    isLoading,
    isError,
    saving,
    reload,
    saveTemplate,
    deleteTemplate,
    recordApply,
  } = useListingTemplates();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState('');

  const fields = templateFieldsFromDraft(draft);
  const hasCapturableFields = templateFieldsHaveContent(fields);
  const canSave = name.trim().length > 0 && hasCapturableFields && !saving;

  const apply = (template: ListingTemplate) => {
    onApply(draftPatchFromTemplate(template.fields));
    recordApply(template.id);
    setPickerOpen(false);
    toast.show(`Applied “${template.name}” — add your photos and title.`, 'success');
  };

  const remove = async (template: ListingTemplate) => {
    const ok = await deleteTemplate(template.id);
    toast.show(
      ok ? 'Template deleted' : 'Couldn’t delete the template — try again.',
      ok ? 'info' : 'error',
    );
  };

  const save = async () => {
    const result = await saveTemplate(name, fields);
    if (result.ok) {
      setSaveOpen(false);
      setName('');
      toast.show('Template saved', 'success');
      return;
    }
    toast.show(
      result.reason === 'limit'
        ? 'You can keep up to 50 templates — delete one first.'
        : 'Couldn’t save the template — try again.',
      'error',
    );
  };

  return (
    <>
      <div className="flex items-center justify-between gap-3 pb-6">
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="pressable -my-2 flex items-center gap-1.5 px-1 py-2 text-caption text-text-muted transition-colors hover:text-text-secondary"
        >
          <Icon name="layers" size={14} />
          <span>
            Start from a template
            {!isLoading && templates.length > 0 ? ` · ${templates.length}` : ''}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setSaveOpen(true)}
          className="pressable -my-2 flex items-center gap-1.5 px-1 py-2 text-caption text-text-muted transition-colors hover:text-text-secondary"
        >
          <Icon name="bookmark" size={14} />
          <span>Save as template</span>
        </button>
      </div>

      <Sheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Templates"
        maxWidth={480}
      >
        <div className="px-5 pb-6">
          {isLoading ? (
            <div role="status" aria-label="Loading templates" className="flex flex-col">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3 border-b border-border-subtle py-3.5 last:border-b-0">
                  <div className="min-w-0 flex-1">
                    <Skeleton className="h-4 w-2/5" />
                    <Skeleton className="mt-1.5 h-3 w-3/5" />
                  </div>
                  <Skeleton className="h-9 w-16" />
                </div>
              ))}
            </div>
          ) : isError ? (
            <EmptyState
              compact
              icon="warning"
              title="Templates didn’t load"
              subtitle="Your form is unaffected — try again."
              actionLabel="Retry"
              onAction={reload}
            />
          ) : templates.length === 0 ? (
            <EmptyState
              compact
              icon="layers"
              title="No templates yet"
              subtitle="Save the fields you reuse — category, condition, description — and skip re-entering them on the next item."
            />
          ) : (
            <ul className="divide-y divide-border-subtle">
              {templates.map((template) => (
                <li key={template.id} className="flex items-center gap-3 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="clamp-1 text-body-emphasis text-text-primary">
                      {template.name}
                    </p>
                    <p className="clamp-1 mt-0.5 text-caption text-text-muted">
                      {templateMeta(template, taxonomy.categories)}
                    </p>
                  </div>
                  <Button
                    variant="quiet"
                    size="sm"
                    onClick={() => apply(template)}
                  >
                    Apply
                  </Button>
                  <IconButton
                    name="trash"
                    size={18}
                    aria-label={`Delete template ${template.name}`}
                    onClick={() => void remove(template)}
                    className="text-text-muted hover:text-danger-text"
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </Sheet>

      <Sheet
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        title="Save as template"
        maxWidth={480}
      >
        <div className="px-5 pb-6">
          <p className="text-body text-text-secondary">
            Saves this form’s category, details, description and price for
            reuse — photos and title always stay per-item.
          </p>
          <div className="mt-5">
            <label
              htmlFor="sell-template-name"
              className="mb-1.5 block text-caption font-medium text-text-secondary"
            >
              Template name
            </label>
            <input
              id="sell-template-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Vintage denim — Women’s"
              maxLength={80}
              className={INPUT_CLASS}
            />
          </div>
          {!hasCapturableFields ? (
            <p className="mt-3 text-caption text-text-muted">
              Add a category, details or a price first — there’s nothing to
              save yet.
            </p>
          ) : null}
          <Button
            variant="primary"
            size="md"
            fullWidth
            className="mt-5"
            disabled={!canSave}
            onClick={() => void save()}
          >
            {saving ? 'Saving…' : 'Save template'}
          </Button>
        </div>
      </Sheet>
    </>
  );
}
