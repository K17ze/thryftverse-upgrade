export type DataMode = 'fixture' | 'live';

/** An explicit demo remains a demo; configuring an API selects the real app. */
export function resolveDataMode(explicit: string | undefined, apiBase: string | undefined, environment: string | undefined = process.env.NODE_ENV): DataMode {
  if (explicit !== undefined && explicit !== 'fixture' && explicit !== 'live') {
    throw new Error(`NEXT_PUBLIC_DATA_MODE must be "fixture" or "live" — got "${explicit}".`);
  }
  if(environment==='production'&&!explicit&&!apiBase?.trim())throw new Error('Production requires an API URL or an explicit NEXT_PUBLIC_DATA_MODE=fixture demo deployment.');
  return explicit ?? (apiBase?.trim() ? 'live' : 'fixture');
}

/**
 * The loud-posture half of the data-mode contract. A forgotten deployment
 * never reaches fixture mode — production fails closed here (no API base and
 * no explicit mode throws) and an API base alone selects live. What remains
 * is the explicit choice: `NEXT_PUBLIC_DATA_MODE=fixture` in a production
 * build is a legitimate demo deployment, but a demo that renders the bundled
 * dataset while looking fully functional is a demo masquerading as a live
 * product. Those deployments mark themselves — see FixtureModeBanner. Dev
 * builds are the developer's own workspace and stay quiet; live builds never
 * mark.
 */
export function isFixtureDemoDeployment(dataMode: DataMode, environment: string | undefined = process.env.NODE_ENV): boolean {
  return dataMode === 'fixture' && environment === 'production';
}
