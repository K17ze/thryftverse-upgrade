export type DataMode = 'fixture' | 'live';

/** An explicit demo remains a demo; configuring an API selects the real app. */
export function resolveDataMode(explicit: string | undefined, apiBase: string | undefined, environment: string | undefined = process.env.NODE_ENV): DataMode {
  if (explicit !== undefined && explicit !== 'fixture' && explicit !== 'live') {
    throw new Error(`NEXT_PUBLIC_DATA_MODE must be "fixture" or "live" — got "${explicit}".`);
  }
  if(environment==='production'&&!explicit&&!apiBase?.trim())throw new Error('Production requires an API URL or an explicit NEXT_PUBLIC_DATA_MODE=fixture demo deployment.');
  return explicit ?? (apiBase?.trim() ? 'live' : 'fixture');
}
