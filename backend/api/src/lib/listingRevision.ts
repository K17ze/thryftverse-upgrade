import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { canonicalizeJson } from './canonicalJson.js';
import { listingAttachmentSchema } from './media/attachListingMedia.js';
import { listingPatchSchema } from './listingPatch.js';

export const listingRevisionIdSchema = z.string().min(8).max(120).regex(/^[A-Za-z0-9_-]+$/);
const attachmentIdSchema = z.string().min(2).max(120);

export const listingRevisionSchema = z.object({
  revisionId: listingRevisionIdSchema,
  changes: listingPatchSchema.omit({ imageUrl: true, coverFinalizationId: true }).extend({
    expectedUpdatedAt: z.string().datetime({ offset: true }),
  }).strict(),
  attachments: z.array(listingAttachmentSchema.extend({ id: attachmentIdSchema })).max(40).default([]),
  legacyCoverId: attachmentIdSchema.optional(),
}).strict().superRefine(({ changes, attachments, legacyCoverId }, ctx) => {
  const order = changes.attachmentOrder;
  const removed = changes.removedAttachmentIds ?? [];
  if (!order) {
    if (attachments.length || removed.length || changes.coverMediaId !== undefined || legacyCoverId) {
      ctx.addIssue({ code: 'custom', path: ['changes', 'attachmentOrder'], message: 'The full attachment order is required' });
    }
    return;
  }
  const listed = new Set(order);
  const newIds = new Set(attachments.map((item) => item.id));
  const uploads = new Set(attachments.map((item) => item.finalizationId));
  if (listed.size !== order.length || newIds.size !== attachments.length || uploads.size !== attachments.length
    || new Set(removed).size !== removed.length || removed.some((id) => listed.has(id))
    || (changes.coverMediaId != null && changes.coverMediaId !== order[0])
    || (legacyCoverId && (!listed.has(legacyCoverId) || newIds.has(legacyCoverId)))
    || attachments.some((item) => order[item.sortOrder] !== item.id)) {
    ctx.addIssue({ code: 'custom', path: ['changes', 'attachmentOrder'], message: 'The attachment manifest is inconsistent' });
  }
});

export type ListingRevision = z.infer<typeof listingRevisionSchema>;

export function listingRevisionHash(revision: ListingRevision): string {
  return createHash('sha256').update(canonicalizeJson(revision)).digest('hex');
}

interface StoredRevision {
  request_hash: string;
  listing_status: string;
  listing_updated_at: Date;
}

export function listingRevisionReceipt(listingId: string, revisionId: string, row: StoredRevision) {
  return {
    ok: true as const,
    listingId,
    revisionId,
    status: row.listing_status,
    updatedAt: row.listing_updated_at.toISOString(),
  };
}

export async function readListingRevision(
  client: Pool | PoolClient,
  listingId: string,
  sellerId: string,
  revisionId: string,
): Promise<StoredRevision | undefined> {
  const result = await client.query<StoredRevision>(
    `SELECT receipt.request_hash, receipt.listing_status, receipt.listing_updated_at
       FROM listing_revision_receipts receipt
       JOIN listings listing ON listing.id = receipt.listing_id AND listing.seller_id = receipt.seller_id
      WHERE receipt.listing_id = $1 AND receipt.seller_id = $2 AND receipt.revision_id = $3`,
    [listingId, sellerId, revisionId],
  );
  return result.rows[0];
}

export async function writeListingRevision(
  client: PoolClient,
  listingId: string,
  sellerId: string,
  revisionId: string,
  requestHash: string,
  status: string,
  updatedAt: Date | string,
): Promise<void> {
  await client.query(
    `INSERT INTO listing_revision_receipts
       (listing_id, seller_id, revision_id, request_hash, listing_status, listing_updated_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [listingId, sellerId, revisionId, requestHash, status, updatedAt],
  );
}
