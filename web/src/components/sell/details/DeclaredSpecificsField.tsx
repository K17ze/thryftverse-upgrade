'use client';

/**
 * DeclaredSpecificsField — the composer's colour/material declarations.
 *
 * The facet wave (migration 418/419) made these two attributes queryable:
 * the colour/material groups count the DECLARED value, so a declaration the
 * composer cannot capture is depth the seller never gets to use. This field
 * offers the taxonomy vocabulary as chips (the brand field's grammar —
 * selected chip toggles, one value per dimension) with a free-text input
 * beside it for values the vocabulary doesn't carry: the marketplace is
 * open (migration 328's lenient contract), and the write path converges
 * known spellings while unknown ones pass through verbatim.
 *
 * The draft carries the declaration as a plain string ('' = not declared);
 * the publish path folds it into the listing's attributes map. A chip value
 * and a typed value are the same fact — typing over a chip replaces it,
 * clearing the text clears the declaration.
 */

import { Chip } from '@/components/ui/Chip';
import { useTaxonomy } from '@/lib/hooks/sell/useTaxonomy';
import { INPUT_CLASS } from '../SellField';

interface DeclaredSpecificsFieldProps {
  /** The draft's current declaration ('' = not declared). */
  value: string;
  onChange: (value: string) => void;
  /** 'colour' | 'material' — which vocabulary the chips offer. */
  dimension: 'colour' | 'material';
  label: string;
  /** Registry maxLength for the free-text input (40 colour / 80 material). */
  maxLength: number;
  placeholder: string;
  fieldId: string;
}

export function DeclaredSpecificsField({
  value,
  onChange,
  dimension,
  label,
  maxLength,
  placeholder,
  fieldId,
}: DeclaredSpecificsFieldProps) {
  const { taxonomy } = useTaxonomy();
  const nodes = dimension === 'colour' ? taxonomy.colours : taxonomy.materials;
  const options = [...nodes].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );
  // A typed value that isn't a chip still shows as selected — the seller's
  // own declaration is the truth, the chips are the steering.
  const selected = value.trim();

  return (
    <div className="flex flex-col gap-2.5">
      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
        {options.map((node) => (
          <Chip
            key={node.id}
            selected={selected.toLowerCase() === node.name.toLowerCase()}
            onClick={() =>
              onChange(
                selected.toLowerCase() === node.name.toLowerCase() ? '' : node.name,
              )
            }
          >
            {node.name}
          </Chip>
        ))}
      </div>
      <input
        id={fieldId}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        aria-label={`${label} — type your own if the list doesn't fit`}
        className={INPUT_CLASS}
      />
    </div>
  );
}