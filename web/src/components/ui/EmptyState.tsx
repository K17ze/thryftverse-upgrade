import { Icon, type AppIconName } from './Icon';
import { Button } from './Button';

interface EmptyStateProps {
  icon?: AppIconName;
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** 'secondary' (default) recedes; 'primary' when the action is the
   *  surface's single forward path (e.g. an empty bag's recovery). */
  actionVariant?: 'primary' | 'secondary';
  /** Title level — 'h2' (default) inside a populated page; 'h1' when the
   *  empty state IS the page content, so the route keeps a level-one
   *  heading (page-has-heading-one). */
  titleAs?: 'h1' | 'h2';
  compact?: boolean;
}

/** Empty state — restrained flat glyph, one title, optional single action. */
export function EmptyState({ icon = 'search', title, subtitle, actionLabel, onAction, actionVariant = 'secondary', titleAs: TitleTag = 'h2', compact }: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${compact ? 'py-12' : 'py-24'} px-6`}
      role="status"
    >
      <Icon name={icon} size={32} className="mb-4 text-text-muted" />
      <TitleTag className="text-section-title font-semibold text-text-primary">{title}</TitleTag>
      {subtitle ? (
        <p suppressHydrationWarning className="mt-1.5 max-w-copy text-body text-text-secondary">
          {subtitle}
        </p>
      ) : null}
      {actionLabel && onAction ? (
        <Button variant={actionVariant} size="md" className="mt-5" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
