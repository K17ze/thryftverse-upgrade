import Link from 'next/link';
import { Icon } from './Icon';

interface SectionHeaderProps {
  title: string;
  href?: string;
  actionLabel?: string;
  id?: string;
  className?: string;
}

/** One section header for discovery surfaces — sentence-case title,
 *  optional trailing "See all" link, aligned to the page gutter. */
export function SectionHeader({ title, href, actionLabel = 'See all', id, className = '' }: SectionHeaderProps) {
  return (
    <div className={`flex items-baseline justify-between gap-4 px-4 sm:px-6 ${className}`}>
      <h2 id={id} className="text-section-title font-semibold text-text-primary">
        {title}
      </h2>
      {href ? (
        <Link
          href={href}
          className="pressable -my-2 inline-flex shrink-0 items-center gap-0.5 py-2 text-body font-medium text-text-secondary hover:text-text-primary"
        >
          {actionLabel}
          <Icon name="forward" size={16} />
        </Link>
      ) : null}
    </div>
  );
}
