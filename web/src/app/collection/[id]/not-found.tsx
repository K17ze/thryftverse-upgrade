import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';

export default function CollectionNotFound() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center px-6 text-center">
      <Icon name="layers" size={40} className="mb-4 text-text-muted" />
      <h1 className="text-section-title font-semibold text-text-primary">
        This collection doesn&apos;t exist
      </h1>
      <p className="mt-1.5 max-w-copy text-body text-text-secondary">
        It may have been deleted, or the link is incomplete.
      </p>
      <Link
        href="/collections"
        className="pressable mt-5 inline-flex h-11 items-center justify-center rounded-md border border-border px-5 text-body-emphasis font-semibold text-text-primary"
      >
        Browse collections
      </Link>
    </div>
  );
}
