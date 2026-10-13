import { Icon, type AppIconName } from './Icon';
import { Button } from './Button';

interface EmptyStateProps {
  icon?: AppIconName;
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** 'outline' (default) recedes; 'primary' when the action is the
   *  surface's single forward path (e.g. an empty bag's recovery). */
  actionVariant?: 'primary' | 'outline';
  /** Title level — 'h2' (default) inside a populated page; 'h1' when the
   *  empty state IS the page content, so the route keeps a level-one
   *  heading (page-has-heading-one). */
  titleAs?: 'h1' | 'h2';
  /** Opt the root into role="status" — for empty states that mount as a
   *  live update (a settled query/state transition). A first-paint
   *  static empty isn't an update, so it stays off by default. */
  announce?: boolean;
  compact?: boolean;
}

/** Empty state — restrained flat glyph, one title, optional single action. */
export function EmptyState({ icon = 'search', title, subtitle, actionLabel, onAction, actionVariant = 'outline', titleAs: TitleTag = 'h2', announce = false, compact }: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${compact ? 'py-12' : 'py-24'} px-6`}
      role={announce ? 'status' : undefined}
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
