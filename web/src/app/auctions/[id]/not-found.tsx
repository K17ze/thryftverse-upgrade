import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';

export default function AuctionNotFound() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center px-6 text-center">
      <Icon name="auction" size={40} className="mb-4 text-text-muted" />
      <h1 className="text-section-title font-semibold text-text-primary">
        This auction has ended or been removed
      </h1>
      <p className="mt-1.5 max-w-copy text-body text-text-secondary">
        The lot may have sold, or the seller may have taken it down.
      </p>
      <Link
        href="/auctions"
        className="pressable mt-5 inline-flex h-11 items-center justify-center rounded-md border border-border px-5 text-body-emphasis font-semibold text-text-primary"
      >
        Browse auctions
      </Link>
    </div>
  );
}
