import { formatPrice } from '@/lib/utils/format';
import type { Listing } from '@/lib/contracts/domain';

export function AuctionItemEvidence({ listing }: { listing: Listing }) {
  return (
    <section className="min-w-0 border-t border-border-subtle pt-6 lg:col-start-1 lg:row-start-2">
      {/* Item evidence — flat, hairline-separated */}
      <h2 className="text-section-title font-semibold text-text-primary">
        About this item
      </h2>
      <p className="mt-2 max-w-prose text-body text-text-secondary">
        {listing.description}
      </p>
      <dl className="mt-5 divide-y divide-border-subtle border-y border-border-subtle text-body">
        <Fact label="Brand" value={listing.brand} />
        <Fact label="Condition" value={listing.condition} />
        <Fact label="Size" value={listing.size} />
        <Fact label="Listing price" value={formatPrice(listing.price)} tnum />
      </dl>
    </section>
  );
}

function Fact({ label, value, tnum }: { label: string; value: string | null; tnum?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-label text-text-muted">{label}</dt>
      <dd className={`text-right text-body text-text-primary ${tnum ? 'tnum' : ''}`}>{value}</dd>
    </div>
  );
}
