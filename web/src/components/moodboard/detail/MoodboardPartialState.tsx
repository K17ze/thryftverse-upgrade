import { Notice } from '@/components/ui/Notice';

export function MoodboardPartialState({
  unavailableListingCount,
  unsupportedMediaCount,
  pending,
  refreshFailed,
  onRetry,
}: {
  unavailableListingCount: number;
  unsupportedMediaCount: number;
  pending: boolean;
  refreshFailed: boolean;
  onRetry: () => void;
}) {
  if (!unavailableListingCount && !unsupportedMediaCount && !refreshFailed) return null;
  return (
    <Notice
      role="status"
      tone="warning"
      edge="band"
      className="mx-4 sm:mx-6"
      action={unavailableListingCount || refreshFailed ? (
        <button
          type="button"
          onClick={onRetry}
          disabled={pending}
          aria-busy={pending}
          className="pressable min-h-11 px-2 font-semibold disabled:opacity-50"
        >
          {pending ? 'Checking…' : 'Try again'}
        </button>
      ) : undefined}
    >
      {refreshFailed ? <p>Couldn&rsquo;t refresh this board. Showing the last loaded items.</p> : null}
      {unavailableListingCount ? (
        <p>
          {unavailableListingCount} saved {unavailableListingCount === 1 ? 'listing is' : 'listings are'} unavailable right now.
          {' '}Your board still contains {unavailableListingCount === 1 ? 'it' : 'them'}.
        </p>
      ) : null}
      {unsupportedMediaCount ? (
        <p>
          {unsupportedMediaCount} saved media {unsupportedMediaCount === 1 ? 'item is' : 'items are'} retained in this board, but cannot be displayed in this web view yet.
        </p>
      ) : null}
    </Notice>
  );
}
