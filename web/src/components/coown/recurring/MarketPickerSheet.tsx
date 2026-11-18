'use client';

/**
 * MarketPickerSheet — the searchable market picker behind the recurring
 * composer. Port of the mobile bottom-sheet picker: title search over the
 * full catalogue, thumb + mark + availability per row, check on the
 * selection. Sheet owns the scrim, focus trap and Escape.
 */

import { useEffect, useMemo, useState } from 'react';
import { AssetThumb } from '@/components/coown/AssetThumb';
import { Sheet } from '@/components/ui/Sheet';
import { Icon } from '@/components/ui/Icon';
import { INPUT_CLASS } from '@/components/sell/SellField';
import type { CoOwnAsset } from '@/lib/contracts/coown';
import { coOwnMarkGbp } from '@/lib/contracts/coown';
import { formatUnits, gbp } from '@/components/coown/format';

export function MarketPickerSheet({
  open,
  onClose,
  assets,
  selectedId,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  assets: CoOwnAsset[];
  selectedId: string;
  onSelect: (assetId: string) => void;
}) {
  const [query, setQuery] = useState('');

  // Fresh search each open — same reset the mobile picker applies.
  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        (a.subtitle ?? '').toLowerCase().includes(q),
    );
  }, [assets, query]);

  const pick = (id: string) => {
    onSelect(id);
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title="Choose a market" maxWidth={560}>
      <div className="px-4 pb-2 pt-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search markets"
          aria-label="Search markets"
          className={INPUT_CLASS}
        />
      </div>
      <div className="max-h-[55dvh] overflow-y-auto px-2 pb-4 sm:max-h-[60dvh]">
        {filtered.length === 0 ? (
          <p className="px-3 py-10 text-center text-body text-text-muted">
            {assets.length === 0 ? 'No markets available' : 'No markets match your search'}
          </p>
        ) : (
          <ul className="divide-y divide-border-subtle">
            {filtered.map((asset) => {
              const selected = asset.id === selectedId;
              return (
                <li key={asset.id}>
                  <button
                    type="button"
                    onClick={() => pick(asset.id)}
                    aria-pressed={selected}
                    className="pressable flex w-full items-center gap-3 px-2 py-2.5 text-left transition-colors hover:bg-surface-alt"
                  >
                    <AssetThumb
                      src={asset.imageUrl}
                      alt=""
                      className="h-10 w-10 shrink-0"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="clamp-1 block text-body font-semibold text-text-primary">
                        {asset.title}
                      </span>
                      <span className="mt-0.5 block text-meta text-text-muted tnum">
                        {gbp(coOwnMarkGbp(asset))} per unit ·{' '}
                        {formatUnits(asset.availableUnits)} available
                      </span>
                    </span>
                    {selected ? (
                      <Icon name="check" size={18} className="shrink-0 text-brand" />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
