import perfBudgets from '../../perf-budgets.json';

/**
 * Surface taxonomy shared with the static bundle gate — the same
 * `segmentToSurface` map in perf-budgets.json that
 * scripts/check-perf-budgets.mjs applies to build-manifest routes is applied
 * here to runtime pathnames, so a field beacon for surface `discovery`
 * attributes to the same surface its JS budget governs.
 */
const SEGMENT_TO_SURFACE = perfBudgets.segmentToSurface as Record<
  string,
  string
>;
const DEFAULT_SURFACE = perfBudgets.defaultSurface;

export function surfaceForPathname(pathname: string): string {
  const segment = pathname.split('/').filter(Boolean)[0] ?? '';
  return SEGMENT_TO_SURFACE[segment] ?? DEFAULT_SURFACE;
}
