import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';

export default function HighlightNotFound() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center px-6 text-center">
      <Icon name="bookmark" size={40} className="mb-4 text-text-muted" />
      <h1 className="text-section-title font-semibold text-text-primary">
        This highlight is unavailable
      </h1>
      <p className="mt-1.5 max-w-copy text-body text-text-secondary">
        It may have been removed by its creator, or the link is incomplete.
      </p>
      <Link
        href="/poster/archive"
        className="pressable mt-5 inline-flex h-11 items-center justify-center rounded-md border border-border px-5 text-body-emphasis font-semibold text-text-primary"
      >
        Back to archive
      </Link>
    </div>
  );
}
