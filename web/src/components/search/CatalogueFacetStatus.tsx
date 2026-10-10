import type { CatalogueFacets } from '@/lib/api/services/catalogueFacets';

export interface CatalogueFacetState {
  data?: CatalogueFacets;
  pending: boolean;
  failed: boolean;
  paused?: boolean;
  retry: () => void;
}

/** A flat status line; result retrieval and its retry remain independent. */
export function CatalogueFacetStatus({ state, limitedScope }: { state: CatalogueFacetState; limitedScope: boolean }) {
  const truncated = state.data && (state.data.groups.brands.truncated || state.data.groups.sizes.truncated);
  const fallback = state.data && (state.data.groups.brands.matchLeg === 'fallback' || state.data.groups.sizes.matchLeg === 'fallback');
  return <div className="mb-2 text-caption text-text-secondary">
    {state.paused ? <p role="status">You’re offline. Options update when you reconnect.</p>
      : state.failed ? <p role="status">Brand and size options unavailable. <button type="button" onClick={state.retry} className="pressable min-h-11 underline underline-offset-2">Retry options</button></p>
      : state.pending ? <p role="status">Updating brand and size options…</p>
      : <p>Brand and size counts cover the catalogue{limitedScope ? ' before colour and buying preferences' : ''}. Other counts use loaded results.</p>}
    {!state.failed && !state.pending && truncated ? <p>Showing up to 200 options per group. Option search covers this list.</p> : null}
    {!state.failed && !state.pending && fallback ? <p>Some options include broader keyword matches.</p> : null}
  </div>;
}
