import type { Pool } from 'pg';

export type StorefrontPolicies = {
  shipping: string | null;
  returns: string | null;
  additional: string | null;
};

export type SellerPolicySnapshot = Readonly<{
  storefrontId: string;
  revision: number;
  capturedAt: string;
  policies: Readonly<StorefrontPolicies>;
}>;

const EMPTY_POLICIES: StorefrontPolicies = {
  shipping: null,
  returns: null,
  additional: null,
};

/** Projects the authored policy fields into the public, closed contract. */
export function normalizeStorefrontPolicies(raw: unknown): StorefrontPolicies {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...EMPTY_POLICIES };
  }

  const source = raw as Record<string, unknown>;
  const normalize = (key: keyof StorefrontPolicies): string | null => {
    const value = source[key];
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  };

  return {
    shipping: normalize('shipping'),
    returns: normalize('returns'),
    additional: normalize('additional'),
  };
}

/** Reads authored policies only from a seller's currently published shop. */
export async function loadPublishedSellerPolicies(
  readDb: Pick<Pool, 'query'>,
  sellerId: string
): Promise<StorefrontPolicies | null> {
  const result = await readDb.query<{ policies: unknown }>(
    `SELECT policies FROM storefronts
     WHERE seller_id = $1 AND status = 'published' LIMIT 1`,
    [sellerId]
  );
  const row = result.rows[0];
  if (!row) return null;

  const policies = normalizeStorefrontPolicies(row.policies);
  return Object.values(policies).some((value) => value !== null) ? policies : null;
}

/** Captures the published shop identity, revision and authored policies together. */
export async function loadPublishedSellerPolicySnapshot(
  readDb: Pick<Pool, 'query'>,
  sellerId: string
): Promise<SellerPolicySnapshot | null> {
  const result = await readDb.query<{
    id: string;
    revision: number;
    policies: unknown;
  }>(
    `SELECT id, revision, policies FROM storefronts
     WHERE seller_id = $1 AND status = 'published' LIMIT 1`,
    [sellerId]
  );
  const row = result.rows[0];
  if (!row || typeof row.id !== 'string' || row.id.trim().length === 0) return null;
  if (!Number.isInteger(row.revision) || row.revision < 0) return null;

  const policies = normalizeStorefrontPolicies(row.policies);
  if (!Object.values(policies).some((value) => value !== null)) return null;

  return Object.freeze({
    storefrontId: row.id,
    revision: row.revision,
    capturedAt: new Date().toISOString(),
    policies: Object.freeze(policies),
  });
}

/** Parses a previously captured policy snapshot without refreshing its timestamp. */
export function sellerPolicySnapshotFromMetadata(raw: unknown): SellerPolicySnapshot | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const snapshot = (raw as Record<string, unknown>).sellerPolicySnapshot;
  if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null;

  const source = snapshot as Record<string, unknown>;
  if (typeof source.storefrontId !== 'string' || source.storefrontId.trim().length === 0) return null;
  if (typeof source.revision !== 'number' || !Number.isInteger(source.revision) || source.revision < 0) return null;
  if (typeof source.capturedAt !== 'string' || !Number.isFinite(Date.parse(source.capturedAt))) return null;
  if (!(new Date(source.capturedAt).toISOString() === source.capturedAt)) return null;

  const rawPolicies = source.policies;
  if (rawPolicies === null || typeof rawPolicies !== 'object' || Array.isArray(rawPolicies)) return null;
  const policyRecord = rawPolicies as Record<string, unknown>;
  const keys = Object.keys(policyRecord).sort();
  if (keys.join(',') !== 'additional,returns,shipping') return null;
  for (const key of ['shipping', 'returns', 'additional'] as const) {
    const value = policyRecord[key];
    if (value !== null && (typeof value !== 'string' || value.trim().length === 0 || value.trim() !== value)) {
      return null;
    }
  }
  if (!Object.values(policyRecord).some((value) => value !== null)) return null;

  const policies: StorefrontPolicies = {
    shipping: policyRecord.shipping as string | null,
    returns: policyRecord.returns as string | null,
    additional: policyRecord.additional as string | null,
  };
  return Object.freeze({
    storefrontId: source.storefrontId,
    revision: source.revision,
    capturedAt: source.capturedAt,
    policies: Object.freeze(policies),
  });
}

/** Order quote snapshots use the same persisted envelope as quote metadata. */
export const sellerPolicySnapshotFromOrderSnapshot = sellerPolicySnapshotFromMetadata;
