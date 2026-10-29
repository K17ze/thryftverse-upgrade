export type DataMode = 'fixture' | 'live';

/** An explicit demo remains a demo; configuring an API selects the real app. */
export function resolveDataMode(explicit: string | undefined, apiBase: string | undefined): DataMode {
  if (explicit !== undefined && explicit !== 'fixture' && explicit !== 'live') {
    throw new Error(`NEXT_PUBLIC_DATA_MODE must be "fixture" or "live" — got "${explicit}".`);
  }
  return explicit ?? (apiBase?.trim() ? 'live' : 'fixture');
}
