/**
 * listingDraftModel.ts — the sell-draft grammar, pure and typed.
 *
 * Single home for the three contracts that used to be spread across
 * useSellDraftPersistence (and, worse, fabricated at restore time):
 *
 *  1. Field grammar — `buildSellDraftPatch` maps the form's field-value bag
 *     onto the persisted `DraftListing` spelling (`desc` → `description`,
 *     `category` → `categoryId`, …) and derives the legacy `photos` array
 *     from `mediaDraftItems` so there is exactly one media source of truth.
 *  2. Typed restore — `readSellDraft` coerces a persisted draft back into
 *     field values, normalizing `categoryId`/`subcategoryId` to the ONE
 *     contract (taxonomy node ids): legacy display-name writes resolve to
 *     their node id, ids pass through, and unresolvable values are kept
 *     verbatim rather than silently dropped.
 *  3. Honest media restore — `restoreSellDraftMedia` kills the old
 *     `uri.startsWith('http')` fabrication. A persisted item is either
 *     backed by the persisted publication context (real upload/attach
 *     record → kept verbatim) or marked needs-reupload (`source: 'local'`,
 *     `status: 'draft'`, stale `publicUrl` cleared) so `executePublication`
 *     re-uploads the local bytes instead of dying at the attach stage.
 *     Remote URIs with no vouched record can be neither re-uploaded nor
 *     attached — they are dropped and counted, never fabricated.
 *
 * F5's AI-powered flow consumes `restoreSellDraftMedia` for its own
 * draft-restore path — do not change its semantics without that agent.
 */

import type { DraftListing } from '../../store/useStore';
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';
import { inferMimeTypeFromUri, resolveKind } from '../../utils/mediaUploadAsset';
import type { PublicationContext } from '../../services/listingPublication';
import type { TaxonomyNode } from '../../contracts/taxonomy';
import type { ListingMode } from '../../constants/listingModes';
import type { ListingAttributes } from '../../services/categoryAttributes';
import { makeStableId } from '../../utils/createStableId';
import type { ReturnPolicy } from '../../components/sell/shippingOptionsModel';
import { normalizeDeliveryEstimate, normalizeDispatchDays, normalizeReturnPolicy } from '../../components/sell/shippingOptionsModel';

/* ── Field grammar ─────────────────────────────────────────────────────── */

/**
 * The non-media field set persisted on the sell draft — mirrors the
 * useSellFormState slots. `mediaDraftItems` travels beside it; `photos` is
 * never an input because it is derived (see below).
 */
export interface SellDraftFieldValues {
  title: string;
  desc: string;
  price: string;
  originalPrice: string;
  minOfferPct: string;
  acceptsOffers: boolean;
  brand: string;
  size: string;
  condition: string;
  /** Taxonomy node id (root category). */
  category: string;
  /** Taxonomy node id (category leaf). */
  subcategory: string;
  tags: string[];
  sustainabilityTags: string[];
  /** Seller-declared material composition + parcel weight (kg) — the
   *  sustainability inputs the create contract accepts; '' = not authored.
   *  Optional: drafts persisted before these fields existed carry neither,
   *  and a legacy draft must restore without inventing an empty string. */
  materialComposition?: string;
  weightKg?: string;
  listingMode: ListingMode;
  shippingMethod: 'standard' | 'express' | null;
  shippingPayer: 'buyer' | 'seller' | null;
  /** Seller-declared postage cost in pounds ('' = not declared, migration
   *  424). The publish path folds it to integer pence; the tile states it
   *  as "£X postage" and the checkout quote stays authoritative. */
  shippingCostText: string;
  /** Stated handling time in business days; null = no statement made. */
  dispatchDays: number | null;
  /** Stated delivery expectation in days; null = no estimate published. */
  deliveryEstimate: number | null;
  /** In-person collection offered for this item. */
  localPickup: boolean;
  /** The seller's own returns terms; null = the listing keeps the platform
   *  policy. Restored values are always complete objects — a partial one
   *  would claim terms the seller never set. */
  returnPolicy: ReturnPolicy | null;
  startingBid: string;
  reservePrice: string;
  auctionDurationHours: number;
  coOwnEnabled: boolean;
  shareCountInput: string;
  sharePriceInput: string;
  offeringWindowHours: number;
  authPhotos: string[];
  /** Structured item specifics authored against the resolved category
   *  schema (services/categoryAttributes.ts). Empty object = none yet. */
  attributes: ListingAttributes;
  /** Seller-chosen go-live instant (ISO-8601). '' = list immediately. */
  scheduledAt: string;
}

/** Form field keys in restore/persist order — the merge + signature
 *  machinery iterates this instead of open-coding field names. */
export const SELL_DRAFT_FIELD_KEYS = [
  'title',
  'desc',
  'price',
  'originalPrice',
  'minOfferPct',
  'acceptsOffers',
  'brand',
  'size',
  'condition',
  'category',
  'subcategory',
  'tags',
  'sustainabilityTags',
  'materialComposition',
  'weightKg',
  'listingMode',
  'shippingMethod',
  'shippingPayer',
  'shippingCostText',
  'dispatchDays',
  'deliveryEstimate',
  'localPickup',
  'returnPolicy',
  'startingBid',
  'reservePrice',
  'auctionDurationHours',
  'coOwnEnabled',
  'shareCountInput',
  'sharePriceInput',
  'offeringWindowHours',
  'authPhotos',
  'attributes',
  'scheduledAt',
] as const;

export type SellDraftFieldKey = (typeof SELL_DRAFT_FIELD_KEYS)[number];

/** Form field → persisted DraftListing key (only the three that differ
 *  by name need the map to say so — everything else is 1:1). */
export const SELL_DRAFT_STORE_KEY: Record<SellDraftFieldKey, keyof DraftListing> = {
  title: 'title',
  desc: 'description',
  price: 'price',
  originalPrice: 'originalPrice',
  minOfferPct: 'minOfferPct',
  acceptsOffers: 'acceptsOffers',
  brand: 'brand',
  size: 'size',
  condition: 'condition',
  category: 'categoryId',
  subcategory: 'subcategoryId',
  tags: 'tags',
  sustainabilityTags: 'sustainabilityTags',
  materialComposition: 'materialComposition',
  weightKg: 'weightKg',
  listingMode: 'listingMode',
  shippingMethod: 'shippingMethod',
  shippingPayer: 'shippingPayer',
  shippingCostText: 'shippingCostText',
  dispatchDays: 'dispatchDays',
  deliveryEstimate: 'deliveryEstimate',
  localPickup: 'localPickup',
  returnPolicy: 'returnPolicy',
  startingBid: 'startingBid',
  reservePrice: 'reservePrice',
  auctionDurationHours: 'auctionDurationHours',
  coOwnEnabled: 'coOwnEnabled',
  shareCountInput: 'shareCountInput',
  sharePriceInput: 'sharePriceInput',
  offeringWindowHours: 'offeringWindowHours',
  authPhotos: 'authPhotos',
  attributes: 'attributes',
  scheduledAt: 'scheduledAt',
};

/**
 * `photos` is DERIVED, never stored separately in memory: the image items
 * of `mediaDraftItems`, in the user's order, each at its best known URI
 * (remote `publicUrl` once an upload/attach vouches for it, else the local
 * capture URI). Image-only on purpose — the publish contract needs a
 * verified cover *image*, so a video-only draft is honestly "no photos".
 */
export function derivePhotosFromMediaItems(items: ListingMediaDraftItem[]): string[] {
  return items
    .filter((m) => m.kind === 'image')
    .map((m) => m.publicUrl || m.uri);
}

/**
 * The full persisted patch for the current form state. `photos` is written
 * (derived) so legacy restore paths and the AI flow's fallback read keep
 * working; `mediaDraftItems` is the authoritative record.
 */
export function buildSellDraftPatch(
  values: SellDraftFieldValues & { mediaDraftItems: ListingMediaDraftItem[] },
): DraftListing {
  const patch: DraftListing = {
    photos: derivePhotosFromMediaItems(values.mediaDraftItems),
    mediaDraftItems: values.mediaDraftItems,
  };
  for (const field of SELL_DRAFT_FIELD_KEYS) {
    (patch as Record<string, unknown>)[SELL_DRAFT_STORE_KEY[field]] = values[field];
  }
  return patch;
}

/**
 * Signature over the persisted keys this lane owns — the store draft may
 * carry extra keys written by other surfaces (server linkage, AI flow) and
 * those must not make our own writes look like external changes.
 */
export function sellDraftSignature(draft: DraftListing | Record<string, unknown>): string {
  const projected: Record<string, unknown> = {};
  for (const storeKey of ['photos', 'mediaDraftItems', ...SELL_DRAFT_FIELD_KEYS.map((f) => SELL_DRAFT_STORE_KEY[f])]) {
    if ((draft as Record<string, unknown>)[storeKey] !== undefined) {
      projected[storeKey] = (draft as Record<string, unknown>)[storeKey];
    }
  }
  return JSON.stringify(projected);
}

/* ── Taxonomy id contract ──────────────────────────────────────────────── */

/**
 * Resolve a persisted/picked category value to a taxonomy node id.
 * Order: exact id → exact display name (case-insensitive) → verbatim.
 * Keeping the raw string on a miss preserves data for nodes the taxonomy
 * may add later; the completeness gate treats any non-empty value as set.
 */
export function resolveTaxonomyNodeId(
  value: string,
  candidates: readonly TaxonomyNode[],
): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const byId = candidates.find((n) => n.id === trimmed);
  if (byId) return byId.id;
  const lower = trimmed.toLowerCase();
  const byName = candidates.find((n) => n.name.toLowerCase() === lower);
  return byName ? byName.id : trimmed;
}

/** Root-category resolution (`values.category`/`draft.categoryId`). */
export function resolveCategoryId(value: string, categories: readonly TaxonomyNode[]): string {
  return resolveTaxonomyNodeId(value, categories.filter((n) => n.parentId === null));
}

/** Category-leaf resolution (`values.subcategory`/`draft.subcategoryId`). */
export function resolveSubcategoryId(value: string, categories: readonly TaxonomyNode[]): string {
  return resolveTaxonomyNodeId(value, categories.filter((n) => n.parentId !== null));
}

/** Display name for a stored taxonomy id — falls back to the raw value so
 *  legacy/unresolvable entries still render something honest. */
export function resolveTaxonomyName(
  id: string,
  candidates: readonly TaxonomyNode[],
): string {
  const node = candidates.find((n) => n.id === id);
  return node ? node.name : id;
}

/* ── Typed restore ─────────────────────────────────────────────────────── */

const asStr = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const asNonEmptyStr = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v : undefined;
const asStrArr = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') && v.length > 0 ? (v as string[]) : undefined;
const asBool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
const asNum = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const asListingMode = (v: unknown): ListingMode | undefined =>
  v === 'sell_now' || v === 'co_own' || v === 'auction' ? v : undefined;
const asShippingMethod = (v: unknown): 'standard' | 'express' | undefined =>
  v === 'standard' || v === 'express' ? v : undefined;
const asShippingPayer = (v: unknown): 'buyer' | 'seller' | undefined =>
  v === 'buyer' || v === 'seller' ? v : undefined;
/** Item-specifics map: only the registry's scalar union survives —
 *  anything else (arrays, objects, null entries) fails the whole map so a
 *  corrupt draft key cannot smuggle a shape validation cannot read. */
const asAttributes = (v: unknown): ListingAttributes | undefined => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: ListingAttributes = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val !== 'string' && typeof val !== 'number' && typeof val !== 'boolean') {
      return undefined;
    }
    out[k] = val;
  }
  return out;
};

export interface ReadSellDraftOptions {
  /** Taxonomy category nodes (roots + children) for id normalization. */
  categoryNodes?: readonly TaxonomyNode[];
}

export interface ReadSellDraftResult {
  /** Coerced field values — only keys present in the draft are set, so a
   *  sparse draft never clobbers defaults. Keys follow the form spelling. */
  fields: Partial<SellDraftFieldValues>;
  media: RestoredSellDraftMedia;
}

/**
 * Coerce a persisted DraftListing into form field values + honest media.
 * Restore semantics mirror the previous hand-written applier: scalar
 * strings only apply when non-empty, arrays when non-empty, and the
 * three explicit-undefined fields (minOfferPct, acceptsOffers,
 * coOwnEnabled) apply whenever the key is present.
 */
export function readSellDraft(
  draft: DraftListing | Record<string, unknown>,
  opts: ReadSellDraftOptions = {},
): ReadSellDraftResult {
  const d = draft as Record<string, unknown>;
  const categories = opts.categoryNodes ?? [];
  const fields: Partial<SellDraftFieldValues> = {};

  const title = asNonEmptyStr(d.title); if (title !== undefined) fields.title = title;
  const desc = asNonEmptyStr(d.description); if (desc !== undefined) fields.desc = desc;
  const price = asNonEmptyStr(d.price); if (price !== undefined) fields.price = price;
  const originalPrice = asNonEmptyStr(d.originalPrice); if (originalPrice !== undefined) fields.originalPrice = originalPrice;
  if (d.minOfferPct !== undefined) { const v = asStr(d.minOfferPct); if (v !== undefined) fields.minOfferPct = v; }
  if (d.acceptsOffers !== undefined) { const v = asBool(d.acceptsOffers); if (v !== undefined) fields.acceptsOffers = v; }
  const brand = asNonEmptyStr(d.brand); if (brand !== undefined) fields.brand = brand;
  const size = asNonEmptyStr(d.size); if (size !== undefined) fields.size = size;
  const condition = asNonEmptyStr(d.condition); if (condition !== undefined) fields.condition = condition;
  const categoryId = asNonEmptyStr(d.categoryId);
  if (categoryId !== undefined) fields.category = resolveCategoryId(categoryId, categories);
  const subcategoryId = asNonEmptyStr(d.subcategoryId);
  if (subcategoryId !== undefined) fields.subcategory = resolveSubcategoryId(subcategoryId, categories);
  const tags = asStrArr(d.tags); if (tags) fields.tags = tags;
  const sustainabilityTags = asStrArr(d.sustainabilityTags); if (sustainabilityTags) fields.sustainabilityTags = sustainabilityTags;
  // Sustainability inputs restore like brand/size: a non-empty string applies,
  // an absent or empty key leaves the form default (empty) alone — a legacy
  // draft never invents a value these fields did not author.
  const materialComposition = asNonEmptyStr(d.materialComposition); if (materialComposition !== undefined) fields.materialComposition = materialComposition;
  const weightKg = asNonEmptyStr(d.weightKg); if (weightKg !== undefined) fields.weightKg = weightKg;
  const listingMode = asListingMode(d.listingMode); if (listingMode) fields.listingMode = listingMode;
  const shippingMethod = asShippingMethod(d.shippingMethod); if (shippingMethod) fields.shippingMethod = shippingMethod;
  const shippingPayer = asShippingPayer(d.shippingPayer); if (shippingPayer) fields.shippingPayer = shippingPayer;
  // Declared postage (migration 424) — explicit-undefined rule like
  // minOfferPct: '' is a real value (the seller cleared the declaration),
  // an absent key leaves the form default alone.
  if (d.shippingCostText !== undefined) {
    const v = asStr(d.shippingCostText);
    if (v !== undefined) fields.shippingCostText = v;
  }
  // Shipping terms are restored as the seller's own facts, not as a wire
  // object: a handling time only restores when it is a real stated integer,
  // and a return policy only restores whole (normalizeReturnPolicy refuses a
  // partial one rather than filling in terms nobody chose).
  const dispatchDays = normalizeDispatchDays(d.dispatchDays); if (dispatchDays !== undefined) fields.dispatchDays = dispatchDays;
  const deliveryEstimate = normalizeDeliveryEstimate(d.deliveryEstimate); if (deliveryEstimate !== null) fields.deliveryEstimate = deliveryEstimate;
  const localPickup = asBool(d.localPickup); if (localPickup !== undefined) fields.localPickup = localPickup;
  const returnPolicy = normalizeReturnPolicy(d.returnPolicy); if (returnPolicy !== null) fields.returnPolicy = returnPolicy;
  const startingBid = asNonEmptyStr(d.startingBid); if (startingBid !== undefined) fields.startingBid = startingBid;
  const reservePrice = asNonEmptyStr(d.reservePrice); if (reservePrice !== undefined) fields.reservePrice = reservePrice;
  const auctionDurationHours = asNum(d.auctionDurationHours); if (auctionDurationHours !== undefined) fields.auctionDurationHours = auctionDurationHours;
  if (d.coOwnEnabled !== undefined) { const v = asBool(d.coOwnEnabled); if (v !== undefined) fields.coOwnEnabled = v; }
  const shareCountInput = asNonEmptyStr(d.shareCountInput); if (shareCountInput !== undefined) fields.shareCountInput = shareCountInput;
  const sharePriceInput = asNonEmptyStr(d.sharePriceInput); if (sharePriceInput !== undefined) fields.sharePriceInput = sharePriceInput;
  const offeringWindowHours = asNum(d.offeringWindowHours); if (offeringWindowHours !== undefined) fields.offeringWindowHours = offeringWindowHours;
  const authPhotos = asStrArr(d.authPhotos); if (authPhotos) fields.authPhotos = authPhotos;
  // The FE1 fields follow the explicit-undefined rule (minOfferPct,
  // acceptsOffers, coOwnEnabled): this lane writes them every save, so a
  // present key restores even when it holds the "empty" value — '' clears
  // a schedule, {} clears specifics. (A legacy `autoRelist` key on an old
  // persisted draft is ignored: the toggle was removed honestly — the
  // relist engine has no trigger — so the field is no longer restored.)
  if (d.attributes !== undefined) { const v = asAttributes(d.attributes); if (v !== undefined) fields.attributes = v; }
  if (d.scheduledAt !== undefined) { const v = asStr(d.scheduledAt); if (v !== undefined) fields.scheduledAt = v; }

  const media = restoreSellDraftMedia({
    mediaDraftItems: Array.isArray(d.mediaDraftItems) ? (d.mediaDraftItems as ListingMediaDraftItem[]) : undefined,
    photos: Array.isArray(d.photos) ? (d.photos as string[]) : undefined,
    serverPublication: d.serverPublication as PublicationContext | undefined,
  });

  return { fields, media };
}

/* ── Honest media restore ──────────────────────────────────────────────── */

function isRemoteMediaUri(uri: string): boolean {
  return /^https?:\/\//i.test(uri);
}

export interface RestoredSellDraftMedia {
  items: ListingMediaDraftItem[];
  /** Restored local items reset to a needs-reupload state — their persisted
   *  record claimed an upload this session's queue cannot prove, so the
   *  publish pipeline re-uploads the local bytes instead of trusting a
   *  stale flag and dying at attach. */
  needsReupload: number;
  /** Persisted records dropped because they point at remote URIs with no
   *  server-vouched upload/attach record: they can neither be re-uploaded
   *  (no local bytes) nor attached (no finalization id), so restoring them
   *  would reproduce the old attach-stage hard failure. */
  droppedRemote: number;
}

/**
 * Restore persisted `mediaDraftItems` (or the legacy `photos` array) into
 * honest draft items. An item is only kept as "already uploaded" when the
 * persisted publication context vouches for it — either a finalization id
 * (attach can proceed) or membership of `attachedAssetIds` (attach already
 * done). Everything else is marked needs-reupload or dropped; nothing is
 * fabricated from the URI spelling.
 *
 * Exported for the AI-powered flow (F5) — its restore path must use the
 * same rules so a draft written by one surface restores truthfully on the
 * other.
 */
export function restoreSellDraftMedia(draft: {
  mediaDraftItems?: ListingMediaDraftItem[] | undefined;
  photos?: string[] | undefined;
  serverPublication?: PublicationContext | undefined;
}): RestoredSellDraftMedia {
  const publication = draft.serverPublication;
  const hasUploadRecord = (id: string) =>
    !!publication &&
    (publication.attachedAssetIds.includes(id) ||
      !!publication.uploadedFinalizationByAssetId[id]);

  const items: ListingMediaDraftItem[] = [];
  let needsReupload = 0;
  let droppedRemote = 0;

  for (const raw of draft.mediaDraftItems ?? []) {
    if (!raw || typeof raw.uri !== 'string' || raw.uri.trim() === '') continue;
    if (isRemoteMediaUri(raw.uri)) {
      // Remote bytes cannot be re-uploaded. Keep the record only when the
      // persisted publication context proves it can attach (or already
      // did); anything else is the attach-stage failure the fabrication
      // used to produce — drop it instead.
      if (hasUploadRecord(raw.id)) {
        items.push({
          ...raw,
          source: 'remote',
          status: 'uploaded',
          publicUrl: raw.publicUrl && isRemoteMediaUri(raw.publicUrl) ? raw.publicUrl : raw.uri,
        });
      } else {
        droppedRemote += 1;
      }
      continue;
    }
    if (hasUploadRecord(raw.id)) {
      // Local uri with a real server-side record — the context supplies the
      // finalization id at publish time so no re-upload is owed.
      items.push({
        ...raw,
        source: 'remote',
        status: 'uploaded',
        publicUrl: publication!.uploadedMediaByAssetId[raw.id] ?? raw.publicUrl,
      });
      continue;
    }
    // Needs re-upload: the local bytes are the only honest record. Clear the
    // stale publicUrl so a failed re-upload cannot smuggle an unverifiable
    // URL into the attach stage.
    needsReupload += 1;
    items.push({
      ...raw,
      source: 'local',
      status: 'draft',
      publicUrl: undefined,
      error: undefined,
    });
  }

  if (items.length === 0 && draft.photos) {
    // Legacy drafts carry only `photos` (bare URIs, no records). Local URIs
    // restore as needs-reupload items; remote URIs are unvouched by
    // definition (the array holds no asset ids to match a context against).
    for (const uri of draft.photos) {
      if (typeof uri !== 'string' || uri.trim() === '') continue;
      if (isRemoteMediaUri(uri)) {
        droppedRemote += 1;
        continue;
      }
      const mimeType = inferMimeTypeFromUri(uri);
      needsReupload += 1;
      items.push({
        id: makeStableId('draft'),
        uri,
        kind: resolveKind(mimeType),
        mimeType,
        source: 'local',
        status: 'draft',
      });
    }
  }

  return { items, needsReupload, droppedRemote };
}

/* ── Auction prefill carry ─────────────────────────────────────────────── */

/**
 * The RootStackParamList.CreateAuction contract F3 owns — duplicated here
 * as a named type so the supply side and the read side share one spelling
 * of the params key.
 */
export interface CreateAuctionPrefill {
  /** Display-currency decimal string, verbatim from the sell input. */
  startingBid?: string;
  /** Display-currency decimal string, verbatim from the sell input. */
  reservePrice?: string;
  auctionDurationHours?: number;
}

/**
 * Build the CreateAuction prefill params from the sell form's auction
 * fields. Empty money inputs are omitted (not sent as ''), so the wizard's
 * own defaults apply for anything the seller left blank.
 */
export function buildCreateAuctionPrefill(input: {
  startingBid: string;
  reservePrice: string;
  auctionDurationHours: number;
}): CreateAuctionPrefill {
  const startingBid = input.startingBid.trim();
  const reservePrice = input.reservePrice.trim();
  return {
    startingBid: startingBid ? startingBid : undefined,
    reservePrice: reservePrice ? reservePrice : undefined,
    // A non-positive duration means the caller never authored one (0 is the
    // draft default for an unset number). Omit it so the wizard keeps its own
    // default instead of opening with "0 hours".
    auctionDurationHours: input.auctionDurationHours > 0 ? input.auctionDurationHours : undefined,
  };
}
