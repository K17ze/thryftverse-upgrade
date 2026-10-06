/**
 * Seller drop-off + parcel-sizing routes (W28-C — Depop shipping parity).
 *
 *   GET /orders/:orderId/dropoff-code
 *     Seller-auth'd. Returns the scannable drop-off payload for an order
 *     whose label pipeline already produced a tracking reference. Two
 *     honest `codeSource` values: 'carrier_issued' when the provider's
 *     shipment metadata carried its own QR/drop-off field (we pass it
 *     through verbatim), and 'platform_reference' when we encode the
 *     order + tracking reference ourselves — the client copy differs so
 *     the seller is never told a carrier will scan a code it didn't issue.
 *
 *   GET /orders/:orderId/parcel-recommendation
 *     Seller-auth'd. Derives a recommended parcel-size band from the
 *     order's listing (weight_kg / attributes.dimensions when recorded,
 *     else a category defaults table — lib/parcelRecommendation.ts).
 *     Always flagged `isRecommendation: true`; it is listing-data
 *     inference, not a measurement of the packed parcel.
 */
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { resolveCountryCapabilities } from '../lib/countryCapabilities.js';
import {
  recommendParcelSize,
  type ParcelRecommendation,
} from '../lib/parcelRecommendation.js';

type DropoffOrderRow = {
  id: string;
  seller_id: string;
  status: string;
  tracking_number: string | null;
  shipping_carrier_id: string | null;
  shipping_provider: string | null;
  shipping_label_url: string | null;
  shipping_metadata: Record<string, unknown> | null;
};

type OrderListingRow = {
  id: string;
  seller_id: string;
  listing_id: string | null;
  category: string | null;
  subcategory: string | null;
  weight_kg: number | string | null;
  attributes: Record<string, unknown> | null;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function carrierLabelFor(carrierId: string | null, provider: string | null): string | null {
  if (carrierId) {
    const known = resolveCountryCapabilities({ countryCode: 'GB' })
      .postage.carriers.find((c) => c.id === carrierId);
    if (known) return known.label;
    return carrierId
      .split(/[_-]/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }
  return provider && provider !== 'fallback' ? provider : null;
}

/**
 * Provider pass-through scan — a live carrier integration that issues its
 * own drop-off QR/barcode surfaces it under one of these keys in the
 * persisted shipment metadata. Anything we find is carrier-issued truth;
 * nothing found means our code is a platform reference and the UI says so.
 */
function carrierIssuedCode(metadata: Record<string, unknown>): string | null {
  for (const [key, value] of Object.entries(metadata)) {
    if (
      typeof value === 'string' &&
      value.trim().length >= 6 &&
      value.trim().length <= 400 &&
      /qr|drop.?off|barcode|digital.?label/i.test(key)
    ) {
      return value.trim();
    }
  }
  return null;
}

export interface OrderDropoffRouteDeps {
  app: FastifyInstance;
  db: Pool;
}

export function registerOrderDropoffRoutes({ app, db }: OrderDropoffRouteDeps): void {
  // ─── GET /orders/:orderId/dropoff-code ──────────────────────────────────
  app.get('/orders/:orderId/dropoff-code', async (request, reply) => {
    const paramsSchema = z.object({ orderId: z.string().min(4).max(64) });
    const { orderId } = paramsSchema.parse(request.params);
    const userId = request.authUser?.userId;
    const isAdmin = request.authUser?.role === 'admin';

    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Authentication required' };
    }

    const result = await db.query<DropoffOrderRow>(
      `SELECT
         id, seller_id, status,
         tracking_number, shipping_carrier_id, shipping_provider,
         shipping_label_url, shipping_metadata
       FROM orders
       WHERE id = $1
       LIMIT 1`,
      [orderId],
    );
    const order = result.rows[0];
    if (!order) {
      reply.code(404);
      return { ok: false, error: 'Order not found', code: 'ORDER_NOT_FOUND' };
    }
    if (order.seller_id !== userId && !isAdmin) {
      reply.code(403);
      return {
        ok: false,
        error: 'Only the seller can view the drop-off code for this order',
        code: 'FORBIDDEN',
      };
    }
    if (!order.tracking_number) {
      reply.code(409);
      return {
        ok: false,
        error: 'Generate the shipping label first — the drop-off code encodes its tracking reference',
        code: 'NO_SHIPPING_ARTIFACT',
      };
    }

    const shipment = asRecord(asRecord(order.shipping_metadata).shipment);
    const carrierIssued = carrierIssuedCode(asRecord(shipment.metadata));
    const carrierId =
      (typeof shipment.carrierId === 'string' && shipment.carrierId) ||
      order.shipping_carrier_id;
    const provider =
      (typeof shipment.provider === 'string' && shipment.provider) ||
      order.shipping_provider;

    return {
      ok: true,
      orderId: order.id,
      trackingNumber: order.tracking_number,
      carrierId: carrierId ?? null,
      carrierLabel: carrierLabelFor(carrierId ?? null, provider ?? null),
      codeSource: carrierIssued ? 'carrier_issued' : 'platform_reference',
      payload: carrierIssued ?? `TVSHIP1|${order.id}|${order.tracking_number}`,
      /** False when the shipment record was provider-simulated — the code
       *  is still the real tracking reference, but the UI keeps its
       *  preview/drop-off copy scoped to what the label evidences. */
      live: shipment.live === true,
      shippingLabelUrl: order.shipping_label_url,
    };
  });

  // ─── GET /orders/:orderId/parcel-recommendation ─────────────────────────
  app.get('/orders/:orderId/parcel-recommendation', async (request, reply) => {
    const paramsSchema = z.object({ orderId: z.string().min(4).max(64) });
    const { orderId } = paramsSchema.parse(request.params);
    const userId = request.authUser?.userId;
    const isAdmin = request.authUser?.role === 'admin';

    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Authentication required' };
    }

    const result = await db.query<OrderListingRow>(
      `SELECT
         o.id,
         o.seller_id,
         o.listing_id,
         l.category,
         l.subcategory,
         l.weight_kg,
         l.attributes
       FROM orders o
       LEFT JOIN listings l ON l.id = o.listing_id
       WHERE o.id = $1
       LIMIT 1`,
      [orderId],
    );
    const row = result.rows[0];
    if (!row) {
      reply.code(404);
      return { ok: false, error: 'Order not found', code: 'ORDER_NOT_FOUND' };
    }
    if (row.seller_id !== userId && !isAdmin) {
      reply.code(403);
      return {
        ok: false,
        error: 'Only the seller can view the parcel recommendation for this order',
        code: 'FORBIDDEN',
      };
    }

    const recommendation: ParcelRecommendation = recommendParcelSize({
      category: row.category,
      subcategory: row.subcategory,
      weightKg:
        row.weight_kg === null || row.weight_kg === undefined
          ? null
          : Number(row.weight_kg),
      attributes: row.attributes,
    });

    return {
      ok: true,
      orderId: row.id,
      listingId: row.listing_id,
      recommendation,
    };
  });
}
