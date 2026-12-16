/**
 * Flat-fee promoted listings (migration 299) — route + serving tests.
 *
 * Registers the real `registerPromotionRoutes` against a minimal Fastify app
 * with a stateful in-memory `pg.Pool` stand-in (same pattern as
 * searchExtended.test.ts, extended to model the tables the feature touches:
 * listings, listing_promotions, promotion_charges, promotion_impressions,
 * ledger_accounts, ledger_entries). The charge path exercises
 * `chargePromotionForToday`, which checks out a client via `db.connect()` —
 * the fake pool returns itself with a no-op release.
 *
 * Covered:
 *   - POST /seller/promotions creates + charges day 1 via paired
 *     ledger_entries (seller_payable debit / platform_revenue credit,
 *     source_type 'promotion')
 *   - budget bounds (£1–£500/day), ownership, listing-status gates
 *   - idempotency-key replay returns the original promotion, no double charge
 *   - insufficient seller_payable balance → 402, nothing created
 *   - pause/resume/end transitions + invalid-transition 409s
 *   - GET stats reports real posted spend and impression counts
 *   - fetchPromotedListingsForQuery only serves charged/active placements
 *   - unservable inventory (sold / risk_pending listing, limited/suspended
 *     seller) is auto-paused with paused_reason — never billed
 *   - 'exhausted' (insufficient balance) stays distinct from auto-pause and
 *     is resumable once the balance covers the fee
 *   - the seller payable ledger account is row-locked FOR UPDATE before the
 *     balance read, serializing debits across concurrent promotions
 *   - explicit buyer filters (price/condition/size/brands/sizes/
 *     sustainableOnly) apply to sponsored units
 *   - blendPromotedIntoResults: fixed slot rate, organic order untouched,
 *     promoted+disclosure stamped (including into `data` payloads), and no
 *     sponsored tail on pages that never reach a slot boundary
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";

import { registerPromotionRoutes } from "./promotions.js";
import {
  blendPromotedIntoResults,
  chargePromotionForToday,
  enrolListingInActiveShopBoost,
  fetchPromotedListingsForQuery,
  recordPromotionImpressions,
  settlePromotionLifecycle,
  type FetchPromotedOptions,
} from "../lib/promotionServing.js";

const ME = "usr_seller_1";
const OTHER = "usr_seller_2";
const TODAY = new Date().toISOString().slice(0, 10);

// ── Stateful fake DB ─────────────────────────────────────────────────────────

interface FakeState {
  listings: Map<string, { id: string; seller_id: string; status: string; title?: string; category?: string | null; brand?: string | null; price_gbp?: string; image_url?: string | null; description?: string | null; size?: string | null; condition?: string | null; original_price_gbp?: string | null; sustainability_grade?: string | null; created_at?: string }>;
  users: Map<string, { id: string; reach_state?: string }>;
  promotions: Map<string, Record<string, unknown>>;
  charges: Array<Record<string, unknown>>;
  impressions: Array<Record<string, unknown>>;
  /** Settled/unsettled order facts for the attribution query (Item 7). */
  orders: Array<Record<string, unknown>>;
  ledgerAccounts: Map<string, number>;
  ledgerEntries: Array<{ account_id: number; direction: string; amount_gbp: number; source_type: string; source_id: string; line_type: string }>;
  shopBoosts: Map<string, Record<string, unknown>>;
  /** Test-only race simulator: when set to a listing id, the enrolment
   *  INSERT…SELECT pretends a concurrent enroller claimed that listing's
   *  active slot between the NOT EXISTS check and the insert — the losing
   *  statement sees a 23505 unless it carries ON CONFLICT DO NOTHING. */
  enrolRaceListingId?: string;
}

// Loosely typed on purpose — the fake pool dispatches by SQL text, so every
// call site returns a differently-shaped result that the generic signature
// of Pool#query would otherwise fight.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function empty(): any {
  return { rows: [], rowCount: 0 };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rows(r: unknown[]): any {
  return { rows: r, rowCount: r.length };
}

function sellerPayableBalanceMinor(state: FakeState, sellerId: string): number {
  const accountId = state.ledgerAccounts.get(`user:${sellerId}:seller_payable`);
  if (!accountId) return 0;
  const total = state.ledgerEntries
    .filter((e) => e.account_id === accountId)
    .reduce((sum, e) => sum + (e.direction === "credit" ? e.amount_gbp : -e.amount_gbp), 0);
  return Math.round(total * 100);
}

function fakeDb(state: FakeState) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    calls.push({ text, params });
    // transaction control
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(text.trim())) return empty();

    // ledger account upsert
    if (text.includes("INSERT INTO ledger_accounts")) {
      const [ownerType, ownerId, code] = params as [string, string, string];
      const key = `${ownerType}:${ownerId}:${code}`;
      let id = state.ledgerAccounts.get(key);
      if (!id) {
        id = state.ledgerAccounts.size + 1;
        state.ledgerAccounts.set(key, id);
      }
      return rows([{ id }]) as QueryResult<T>;
    }

    // ledger entry insert
    if (text.includes("INSERT INTO ledger_entries")) {
      const [accountId, , direction, amountGbp, , , , , , sourceId, lineType] = params as unknown[];
      state.ledgerEntries.push({
        account_id: accountId as number,
        direction: direction as string,
        amount_gbp: amountGbp as number,
        source_type: "promotion",
        source_id: sourceId as string,
        line_type: lineType as string,
      });
      return empty();
    }

    // payable account row lock — serializes debits across promotions and
    // vs payout debits before the balance is read
    if (text.includes("FROM ledger_accounts") && text.includes("FOR UPDATE")) {
      return rows([{ id: (params as number[])[0] }]) as QueryResult<T>;
    }

    // seller payable balance
    if (text.includes("seller_payable") && text.includes("ledger_entries")) {
      const sellerId = (params as string[])[0];
      return rows([
        { available_gbp: (sellerPayableBalanceMinor(state, sellerId) / 100).toFixed(2) },
      ]) as QueryResult<T>;
    }

    // listings lookup (route ownership check)
    if (text.includes("FROM listings") && text.includes("WHERE id = $1") && !text.includes("JOIN")) {
      const listing = state.listings.get((params as string[])[0]);
      return (listing ? rows([listing]) : empty()) as QueryResult<T>;
    }

    // serveability re-check inside the charge transaction
    // (listings ⨝ seller reach_state)
    if (text.includes("FROM listings l") && text.includes("users u")) {
      const [listingId, sellerId] = params as string[];
      const listing = state.listings.get(listingId);
      if (!listing) return empty();
      return rows([{
        listing_status: listing.status,
        reach_state: state.users.get(sellerId)?.reach_state ?? "normal",
      }]) as QueryResult<T>;
    }

    // promotion idempotency lookup
    if (text.includes("idempotency_key = $2")) {
      const [sellerId, key] = params as string[];
      const found = [...state.promotions.values()].find(
        (p) => p.seller_id === sellerId && p.idempotency_key === key,
      );
      return (found ? rows([found]) : empty()) as QueryResult<T>;
    }

    // shop-boost enrolment sweep — INSERT…SELECT form over shop_boosts ×
    // listings (settlePromotionLifecycle / enable route / create-hook).
    // Honours the scoped variant (AND sb.id = $1), the single-listing
    // variant (sb.seller_id = $1, l.id = $2), and the durable NOT EXISTS
    // guard: skip listings with an active promotion or a prior enrolment
    // under the same boost.
    if (
      text.includes("INSERT INTO listing_promotions") &&
      text.includes("FROM shop_boosts")
    ) {
      const scopedBoostId = text.includes("sb.id = $1")
        ? ((params as string[])[0] ?? null)
        : null;
      const sellerScoped = text.includes("sb.seller_id = $1")
        ? ((params as string[])[0] ?? null)
        : null;
      const singleListingId = text.includes("l.id = $2")
        ? ((params as string[])[1] ?? null)
        : null;
      const created: Array<{ id: string }> = [];
      for (const sb of state.shopBoosts.values()) {
        if (sb.status !== "active") continue;
        if (scopedBoostId && sb.id !== scopedBoostId) continue;
        if (sellerScoped && sb.seller_id !== sellerScoped) continue;
        for (const l of state.listings.values()) {
          if (l.seller_id !== sb.seller_id || l.status !== "active") continue;
          if (singleListingId && l.id !== singleListingId) continue;
          const covered = [...state.promotions.values()].some(
            (p) =>
              p.listing_id === l.id &&
              (p.status === "active" || p.shop_boost_id === sb.id),
          );
          if (covered) continue;
          // Lost-enrolment-race simulation: a concurrent writer grabbed the
          // active slot after NOT EXISTS passed. ON CONFLICT DO NOTHING
          // must absorb it (skip); without it the statement throws 23505.
          if (state.enrolRaceListingId === l.id) {
            if (!text.includes("ON CONFLICT")) {
              const err = new Error("duplicate") as Error & { code?: string; constraint?: string };
              err.code = "23505";
              err.constraint = "listing_promotions_active_listing_idx";
              throw err;
            }
            continue;
          }
          const id = `prm_fake_${state.promotions.size + 1}`;
          const row = {
            id,
            listing_id: l.id,
            seller_id: sb.seller_id,
            daily_budget_minor: sb.per_listing_daily_budget_minor,
            daily_spend_minor: 0,
            spend_day: null,
            status: "active",
            paused_reason: null,
            starts_at: new Date().toISOString(),
            ends_at: null,
            created_at: new Date().toISOString(),
            idempotency_key: null,
            shop_boost_id: sb.id,
          };
          state.promotions.set(id, row);
          created.push({ id });
        }
      }
      return rows(created) as QueryResult<T>;
    }

    // promotion insert
    if (text.includes("INSERT INTO listing_promotions")) {
      const [id, listingId, sellerId, budgetMinor, startsAt, endsAt, idemKey] =
        params as [string, string, string, number, string, string, string | null];
      // enforce the "one active promotion per listing" partial unique index
      const clash = [...state.promotions.values()].find(
        (p) => p.listing_id === listingId && p.status === "active",
      );
      if (clash) {
        const err = new Error("duplicate") as Error & { code?: string; constraint?: string };
        err.code = "23505";
        err.constraint = "listing_promotions_active_listing_idx";
        throw err;
      }
      const row = {
        id, listing_id: listingId, seller_id: sellerId,
        daily_budget_minor: budgetMinor, daily_spend_minor: 0,
        spend_day: null, status: "active", paused_reason: null,
        starts_at: startsAt, ends_at: endsAt,
        created_at: startsAt, idempotency_key: idemKey,
      };
      state.promotions.set(id, row);
      return rows([row]) as QueryResult<T>;
    }

    // promotion select by id (with or without FOR UPDATE)
    if (text.includes("FROM listing_promotions") && text.includes("WHERE id = $1")) {
      const row = state.promotions.get((params as string[])[0]);
      return (row ? rows([row]) : empty()) as QueryResult<T>;
    }

    // promotion list for seller (GET /seller/promotions)
    if (text.includes("FROM listing_promotions p") && text.includes("WHERE p.seller_id = $1")) {
      const sellerId = (params as string[])[0];
      const out = [...state.promotions.values()]
        .filter((p) => p.seller_id === sellerId)
        .map((p) => ({
          ...p,
          listing_title: state.listings.get(p.listing_id as string)?.title ?? null,
          listing_image_url: state.listings.get(p.listing_id as string)?.image_url ?? null,
          total_spend_minor: String(
            state.charges
              .filter((c) => c.promotion_id === p.id && c.status === "charged")
              .reduce((s, c) => s + (c.amount_minor as number), 0),
          ),
        }));
      return rows(out) as QueryResult<T>;
    }

    // lazy lifecycle: end expired (NULL ends_at = open-ended boost
    // enrolment — never expires here)
    if (text.includes("SET status = 'ended'") && text.includes("ends_at <= NOW()")) {
      const now = Date.now();
      for (const p of state.promotions.values()) {
        if (
          p.status === "active" &&
          p.ends_at != null &&
          new Date(p.ends_at as string).getTime() <= now
        ) {
          p.status = "ended";
        }
      }
      return empty();
    }

    // lazy lifecycle: promotions due a daily charge
    if (text.includes("spend_day IS NULL OR spend_day < CURRENT_DATE")) {
      const due = [...state.promotions.values()]
        .filter((p) => p.status === "active" && p.spend_day !== TODAY)
        .map((p) => ({ id: p.id }));
      return rows(due) as QueryResult<T>;
    }

    // charge claim — ON CONFLICT DO NOTHING absorbs BOTH dedup keys:
    // (promotion_id, charge_day) and the listing-day partial unique index
    // (listing_id, charge_day) WHERE status='charged' (migration 351).
    if (text.includes("INSERT INTO promotion_charges")) {
      const [id, promotionId, sellerId, listingId, amountMinor] =
        params as [string, string, string, string, number];
      const claimed = state.charges.some(
        (c) =>
          c.charge_day === TODAY &&
          (c.promotion_id === promotionId ||
            (c.listing_id === listingId && c.status === "charged")),
      );
      if (claimed) return empty();
      state.charges.push({
        id, promotion_id: promotionId, seller_id: sellerId,
        listing_id: listingId,
        charge_day: TODAY, amount_minor: amountMinor,
        status: "charged", ledger_source_id: null,
      });
      return rows([{ id }]) as QueryResult<T>;
    }

    // which existing charge absorbed the claim — own row (idempotent
    // replay) wins precedence over another promotion's same-listing row
    if (
      text.includes("FROM promotion_charges") &&
      text.includes("listing_id = $2") &&
      text.includes("promotion_id = $1")
    ) {
      const [promotionId, listingId] = params as [string, string];
      const mine = state.charges.find(
        (c) => c.charge_day === TODAY && c.promotion_id === promotionId,
      );
      const other = state.charges.find(
        (c) =>
          c.charge_day === TODAY &&
          c.listing_id === listingId &&
          c.status === "charged",
      );
      const blocker = mine ?? other;
      return (blocker
        ? rows([{ promotion_id: blocker.promotion_id }])
        : empty()) as QueryResult<T>;
    }

    if (text.includes("UPDATE promotion_charges SET status = 'insufficient_balance'")) {
      const c = state.charges.find((x) => x.id === (params as string[])[0]);
      if (c) c.status = "insufficient_balance";
      return empty();
    }

    if (text.includes("UPDATE promotion_charges SET ledger_source_id")) {
      const c = state.charges.find((x) => x.id === (params as string[])[0]);
      if (c) c.ledger_source_id = (params as string[])[1];
      return empty();
    }

    // boost end — bulk-retire every non-ended enrolment under the boost
    if (
      text.includes("UPDATE listing_promotions") &&
      text.includes("WHERE shop_boost_id = $1")
    ) {
      const boostId = (params as string[])[0];
      const endedRows: Array<{ id: string }> = [];
      for (const p of state.promotions.values()) {
        if (p.shop_boost_id === boostId && p.status !== "ended") {
          p.status = "ended";
          endedRows.push({ id: p.id as string });
        }
      }
      return rows(endedRows) as QueryResult<T>;
    }

    // promotion status/spend/pause-reason updates (RETURNING * or bare)
    if (text.includes("UPDATE listing_promotions")) {
      const row = state.promotions.get((params as string[] | undefined)?.[0] ?? "");
      if (row) {
        if (text.includes("status = 'exhausted'")) row.status = "exhausted";
        else if (text.includes("status = 'ended'")) row.status = "ended";
        else if (text.includes("status = 'paused'")) row.status = "paused";
        else if (text.includes("status = 'active'")) {
          // enforce the one-active-promotion-per-listing partial unique
          // index — a resume can collide with a boost enrolment that took
          // the listing's slot while this row was paused
          const clash = [...state.promotions.values()].find(
            (p) =>
              p.id !== row.id &&
              p.listing_id === row.listing_id &&
              p.status === "active",
          );
          if (clash) {
            const err = new Error("duplicate") as Error & { code?: string; constraint?: string };
            err.code = "23505";
            err.constraint = "listing_promotions_active_listing_idx";
            throw err;
          }
          row.status = "active";
        }
        if (text.includes("paused_reason = $2")) {
          row.paused_reason = (params as unknown[] | undefined)?.[1] ?? null;
        }
        if (text.includes("paused_reason = NULL")) row.paused_reason = null;
        if (text.includes("spend_day = CURRENT_DATE")) {
          row.spend_day = TODAY;
          // $2 when the stamp carries a literal amount is absent (the
          // listing-day-covered stamp writes daily_spend_minor = 0).
          row.daily_spend_minor = (params as unknown[])[1] ?? 0;
        }
      }
      return (text.includes("RETURNING") && row ? rows([row]) : empty()) as QueryResult<T>;
    }

    // shop-boost enrolment rollup — per-listing rows for GET /seller/
    // shop-boost. Shares the "FROM listing_promotions p … JOIN listings l"
    // prefix with the serving query below, so it must dispatch first on
    // the boost-scope marker; mirrors the real ORDER BY + LIMIT 500.
    if (
      text.includes("FROM listing_promotions p") &&
      text.includes("JOIN listings l") &&
      text.includes("p.shop_boost_id = $1")
    ) {
      const boostId = (params as string[])[0];
      const out = [...state.promotions.values()]
        .filter((p) => p.shop_boost_id === boostId && p.status !== "ended")
        .map((p) => ({
          id: p.id,
          listing_id: p.listing_id,
          status: p.status,
          daily_budget_minor: p.daily_budget_minor,
          spend_today_minor: p.spend_day === TODAY ? p.daily_spend_minor : 0,
          listing_title: state.listings.get(p.listing_id as string)?.title ?? null,
          listing_image_url: state.listings.get(p.listing_id as string)?.image_url ?? null,
          total_spend_minor: String(
            state.charges
              .filter((c) => c.promotion_id === p.id && c.status === "charged")
              .reduce((s, c) => s + (c.amount_minor as number), 0),
          ),
        }))
        .sort(
          (a, b) =>
            Number(b.total_spend_minor) - Number(a.total_spend_minor) ||
            String(a.id).localeCompare(String(b.id)),
        )
        .slice(0, 500);
      return rows(out) as QueryResult<T>;
    }

    // serving query (join promotions to listings + seller reach check),
    // honouring every explicit-filter clause the text carries
    if (text.includes("FROM listing_promotions p") && text.includes("JOIN listings l")) {
      const paramAt = (re: RegExp): unknown => {
        const m = text.match(re);
        return m ? (params as unknown[] | undefined)?.[Number(m[1]) - 1] : undefined;
      };
      // viewerId is the first bound param when the self-exclusion clause is present.
      const viewerId = text.includes("p.seller_id <>")
        ? ((params as string[] | undefined)?.[0] ?? null)
        : null;
      const category = paramAt(/l\.category = \$(\d+)/) as string | undefined;
      const condition = paramAt(/l\.condition = \$(\d+)/) as string | undefined;
      const sizeEq = paramAt(/l\.size = \$(\d+)/) as string | undefined;
      const sizeAny = paramAt(/l\.size = ANY\(\$(\d+)\)/) as string[] | undefined;
      const brandAny = paramAt(/l\.brand = ANY\(\$(\d+)\)/) as string[] | undefined;
      const priceMin = paramAt(/l\.price_gbp >= \$(\d+)/) as number | undefined;
      const priceMax = paramAt(/l\.price_gbp <= \$(\d+)/) as number | undefined;
      const sustainableOnly = text.includes("sustainability_grade IN ('A', 'B')");
      const out = [...state.promotions.values()]
        .filter((p) => {
          if (p.status !== "active" || p.spend_day !== TODAY) return false;
          if ((p.daily_spend_minor as number) <= 0) return false;
          if (p.ends_at != null && new Date(p.ends_at as string).getTime() <= Date.now()) {
            return false;
          }
          const l = state.listings.get(p.listing_id as string);
          if (!l || l.status !== "active") return false;
          if ((state.users.get(p.seller_id as string)?.reach_state ?? "normal") !== "normal") {
            return false;
          }
          if (viewerId && p.seller_id === viewerId) return false;
          if (category !== undefined && l.category !== category) return false;
          if (condition !== undefined && l.condition !== condition) return false;
          if (sizeEq !== undefined && l.size !== sizeEq) return false;
          if (sizeAny !== undefined && !(l.size && sizeAny.includes(l.size))) return false;
          if (brandAny !== undefined && !(l.brand && brandAny.includes(l.brand))) return false;
          if (priceMin !== undefined && Number(l.price_gbp) < priceMin) return false;
          if (priceMax !== undefined && Number(l.price_gbp) > priceMax) return false;
          if (
            sustainableOnly &&
            !(l.sustainability_grade === "A" || l.sustainability_grade === "B")
          ) {
            return false;
          }
          return true;
        })
        .map((p) => ({
          promotion_id: p.id,
          ...(state.listings.get(p.listing_id as string) as Record<string, unknown>),
        }));
      return rows(out) as QueryResult<T>;
    }

    // click insert — POST /promotions/:id/click. Two shapes: authed inserts
    // via SELECT…WHERE NOT EXISTS (dedupe on promotion+viewer+click); the
    // anonymous VALUES shape has viewer_id NULL. promotion_id=$1,
    // listing_id=$2, viewer_id=$3-or-absent in both.
    if (text.includes("INSERT INTO promotion_impressions") && text.includes("'click'")) {
      const [promotionId, listingId, viewerId] = params as Array<string | null>;
      const deduped =
        text.includes("WHERE NOT EXISTS") &&
        viewerId != null &&
        state.impressions.some(
          (i) =>
            i.promotion_id === promotionId &&
            i.viewer_id === viewerId &&
            i.event_type === "click",
        );
      if (!deduped) {
        state.impressions.push({
          promotion_id: promotionId,
          listing_id: listingId,
          viewer_id: viewerId ?? null,
          event_type: "click",
          surface: "tap_through",
          created_at: new Date().toISOString(),
        });
      }
      return empty();
    }

    // impressions insert (multi-row VALUES)
    if (text.includes("INSERT INTO promotion_impressions")) {
      const p = params as Array<string | null>;
      for (let i = 0; i < p.length; i += 4) {
        state.impressions.push({
          promotion_id: p[i], listing_id: p[i + 1],
          viewer_id: p[i + 2], event_type: "impression", surface: p[i + 3],
          created_at: new Date().toISOString(),
        });
      }
      return empty();
    }

    // ── shop_boosts (migration 350) ──────────────────────────────────────

    // loadActiveShopBoost — active boost for the seller
    if (
      text.includes("FROM shop_boosts") &&
      text.includes("status = 'active'") &&
      !text.includes("INSERT INTO")
    ) {
      const sellerId = (params as string[])[0];
      const found = [...state.shopBoosts.values()]
        .filter((b) => b.seller_id === sellerId && b.status === "active")
        .sort(
          (a, b) =>
            Date.parse(b.created_at as string) - Date.parse(a.created_at as string),
        )[0];
      return (found ? rows([found]) : empty()) as QueryResult<T>;
    }

    // enable — INSERT INTO shop_boosts, enforcing the one-active-per-seller
    // partial unique index
    if (text.includes("INSERT INTO shop_boosts")) {
      const [id, sellerId, budgetMinor] = params as [string, string, number];
      const clash = [...state.shopBoosts.values()].find(
        (b) => b.seller_id === sellerId && b.status === "active",
      );
      if (clash) {
        const err = new Error("duplicate") as Error & { code?: string; constraint?: string };
        err.code = "23505";
        err.constraint = "shop_boosts_active_seller_idx";
        throw err;
      }
      const row = {
        id,
        seller_id: sellerId,
        per_listing_daily_budget_minor: budgetMinor,
        status: "active",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ended_at: null,
      };
      state.shopBoosts.set(id, row);
      return rows([row]) as QueryResult<T>;
    }

    // end — UPDATE shop_boosts SET status='ended'
    if (text.includes("UPDATE shop_boosts")) {
      const boost = state.shopBoosts.get((params as string[])[0]);
      if (boost) {
        boost.status = "ended";
        boost.ended_at = new Date().toISOString();
      }
      return (text.includes("RETURNING") && boost ? rows([boost]) : empty()) as QueryResult<T>;
    }

    // rollup: enrolment counts + committed daily total + today's posted
    if (
      text.includes("FROM listing_promotions p") &&
      text.includes("p.shop_boost_id = $1") &&
      text.includes("daily_total_minor")
    ) {
      const boostId = (params as string[])[0];
      const mine = [...state.promotions.values()].filter(
        (p) => p.shop_boost_id === boostId,
      );
      const active = mine.filter((p) => p.status === "active");
      return rows([{
        boosted: String(active.length),
        paused: String(mine.filter((p) => p.status === "paused").length),
        exhausted: String(mine.filter((p) => p.status === "exhausted").length),
        daily_total_minor: String(
          active.reduce((s, p) => s + (p.daily_budget_minor as number), 0),
        ),
        charged_today_minor: String(
          active
            .filter((p) => p.spend_day === TODAY)
            .reduce((s, p) => s + (p.daily_spend_minor as number), 0),
        ),
      }]) as QueryResult<T>;
    }

    // rollup: lifetime spend over the boost's promotions
    if (
      text.includes("FROM promotion_charges c") &&
      text.includes("p.shop_boost_id = $1")
    ) {
      const boostId = (params as string[])[0];
      const promoIds = new Set(
        [...state.promotions.values()]
          .filter((p) => p.shop_boost_id === boostId)
          .map((p) => p.id),
      );
      const total = state.charges
        .filter((c) => promoIds.has(c.promotion_id) && c.status === "charged")
        .reduce((s, c) => s + (c.amount_minor as number), 0);
      return rows([{ total_spend_minor: String(total) }]) as QueryResult<T>;
    }

    // rollup: impressions/clicks over the boost's promotions
    if (
      text.includes("FROM promotion_impressions i") &&
      text.includes("p.shop_boost_id = $1")
    ) {
      const boostId = (params as string[])[0];
      const promoIds = new Set(
        [...state.promotions.values()]
          .filter((p) => p.shop_boost_id === boostId)
          .map((p) => p.id),
      );
      const evts = state.impressions.filter((i) => promoIds.has(i.promotion_id));
      return rows([{
        impressions: String(evts.filter((e) => e.event_type === "impression").length),
        clicks: String(evts.filter((e) => e.event_type === "click").length),
      }]) as QueryResult<T>;
    }

    // stats: click-through attribution (Item 7). Keyed on the aliased
    // output columns so the generic promotion_impressions aggregate below
    // cannot capture it. Mirrors the route's rule: settled orders for the
    // promoted listing whose buyer clicked this promotion within the 7-day
    // window at or before order placement. Anonymous clicks (viewer_id
    // null) attribute nothing.
    if (text.includes("AS attributed_orders")) {
      const [listingId, promotionId] = params as [string, string];
      const settled = new Set(["paid", "shipped", "delivered", "completed"]);
      let attributedOrders = 0;
      let attributedSalesMinor = 0;
      for (const o of state.orders) {
        if (o.listing_id !== listingId) continue;
        if (!settled.has(String(o.status))) continue;
        const orderCreated = new Date(String(o.created_at)).getTime();
        const attributed = state.impressions.some((i) => {
          if (i.promotion_id !== promotionId) return false;
          if (i.event_type !== "click") return false;
          if (i.viewer_id == null) return false;
          if (i.viewer_id !== o.buyer_id) return false;
          const clicked = new Date(String(i.created_at)).getTime();
          return clicked <= orderCreated && orderCreated <= clicked + 7 * 86_400_000;
        });
        if (attributed) {
          attributedOrders += 1;
          attributedSalesMinor += Math.round(Number(o.subtotal_gbp) * 100);
        }
      }
      return rows([{
        attributed_orders: String(attributedOrders),
        attributed_sales_minor: String(attributedSalesMinor),
      }]) as QueryResult<T>;
    }

    // stats: impressions/clicks aggregate
    if (text.includes("FROM promotion_impressions")) {
      const promoId = (params as string[])[0];
      const evts = state.impressions.filter((i) => i.promotion_id === promoId);
      return rows([{
        impressions: String(evts.filter((e) => e.event_type === "impression").length),
        clicks: String(evts.filter((e) => e.event_type === "click").length),
      }]) as QueryResult<T>;
    }

    // stats: charges aggregate
    if (text.includes("FROM promotion_charges") && text.includes("SUM(amount_minor)")) {
      const promoId = (params as string[])[0];
      const charged = state.charges.filter(
        (c) => c.promotion_id === promoId && c.status === "charged",
      );
      return rows([{
        total_spend_minor: String(charged.reduce((s, c) => s + (c.amount_minor as number), 0)),
        charged_days: String(charged.length),
        last_charge_day: charged.length > 0 ? TODAY : null,
      }]) as QueryResult<T>;
    }

    return empty();
  };

  return {
    calls,
    query,
    connect: async () => ({ query, release: () => {} }),
  };
}

async function buildApp(
  state: FakeState,
  db: ReturnType<typeof fakeDb> = fakeDb(state),
) {
  const app = Fastify();
  // Mirror the production preHandler contract: unauthenticated → the route's
  // own 401 branch; authenticated → request.authUser is populated.
  app.addHook("preHandler", async (request) => {
    request.authUser = { userId: ME, role: "user", sessionId: "s1" } as never;
  });
  registerPromotionRoutes({ app, db: db as unknown as Pool });
  await app.ready();
  return app;
}

function seedState(overrides: Partial<FakeState> = {}): FakeState {
  const listings = new Map<string, FakeState["listings"] extends Map<string, infer V> ? V : never>();
  listings.set("lst_mine", {
    id: "lst_mine", seller_id: ME, status: "active",
    title: "Vintage denim jacket", category: "Outerwear", brand: "Levi's",
    price_gbp: "45.00", image_url: "https://cdn.example.com/lst.jpg",
    description: "desc", size: null, condition: "good",
    original_price_gbp: null, created_at: "2026-02-01T00:00:00.000Z",
  });
  listings.set("lst_theirs", {
    id: "lst_theirs", seller_id: OTHER, status: "active",
    title: "Seller two jacket", category: "Outerwear", brand: null,
  });
  listings.set("lst_sold", { id: "lst_sold", seller_id: ME, status: "sold" });
  return {
    listings,
    users: new Map(),
    promotions: new Map(),
    charges: [],
    impressions: [],
    orders: [],
    ledgerAccounts: new Map(),
    ledgerEntries: [],
    shopBoosts: new Map(),
    ...overrides,
  };
}

/** Give a seller a spendable balance by crediting seller_payable directly. */
function creditSeller(state: FakeState, sellerId: string, gbp: number) {
  let id = state.ledgerAccounts.get(`user:${sellerId}:seller_payable`);
  if (!id) {
    id = state.ledgerAccounts.size + 1;
    state.ledgerAccounts.set(`user:${sellerId}:seller_payable`, id);
  }
  state.ledgerEntries.push({
    account_id: id, direction: "credit", amount_gbp: gbp,
    source_type: "order_payment", source_id: "seed", line_type: "seller_payable_release",
  });
}

// ── Create ───────────────────────────────────────────────────────────────────

test("POST /seller/promotions creates an active promotion and posts the day-1 ledger charge", async () => {
  const state = seedState();
  creditSeller(state, ME, 50);
  const app = await buildApp(state);

  const res = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 500, durationDays: 7 },
  });
  assert.equal(res.statusCode, 201);
  const body = res.json() as {
    ok: boolean;
    promotion: { id: string; status: string; dailyBudgetMinor: number; chargedTodayMinor: number };
    charge: { outcome: string; amountMinor: number };
  };
  assert.equal(body.ok, true);
  assert.equal(body.promotion.status, "active");
  assert.equal(body.promotion.dailyBudgetMinor, 500);
  assert.equal(body.promotion.chargedTodayMinor, 500);
  assert.equal(body.charge.outcome, "charged");

  // Ledger truth: seller debited, platform credited, source_type 'promotion'.
  const sellerAccount = state.ledgerAccounts.get(`user:${ME}:seller_payable`)!;
  const platformAccount = state.ledgerAccounts.get("platform:platform:platform_revenue")!;
  const debit = state.ledgerEntries.find(
    (e) => e.account_id === sellerAccount && e.direction === "debit",
  );
  const credit = state.ledgerEntries.find(
    (e) => e.account_id === platformAccount && e.direction === "credit",
  );
  assert.equal(debit?.amount_gbp, 5);
  assert.equal(credit?.amount_gbp, 5);
  assert.equal(debit?.source_type, "promotion");
  assert.equal(debit?.line_type, "promotion_daily_fee");

  // Spendable balance dropped by exactly the daily fee.
  assert.equal(sellerPayableBalanceMinor(state, ME), 4500);
});

test("POST /seller/promotions enforces the £1–£500/day bounds", async () => {
  const state = seedState();
  creditSeller(state, ME, 1000);
  const app = await buildApp(state);

  for (const bad of [99, 50_001]) {
    const res = await app.inject({
      method: "POST",
      url: "/seller/promotions",
      payload: { listingId: "lst_mine", dailyBudgetMinor: bad, durationDays: 7 },
    });
    assert.equal(res.statusCode, 400, `budget ${bad} should be rejected`);
  }
  assert.equal(state.promotions.size, 0);
});

test("POST /seller/promotions rejects other sellers' listings and non-active listings", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  const notMine = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_theirs", dailyBudgetMinor: 200, durationDays: 7 },
  });
  assert.equal(notMine.statusCode, 403);

  const notActive = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_sold", dailyBudgetMinor: 200, durationDays: 7 },
  });
  assert.equal(notActive.statusCode, 409);
  assert.equal(state.promotions.size, 0);
});

test("POST /seller/promotions is idempotent on the client replay key", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  const payload = {
    listingId: "lst_mine",
    dailyBudgetMinor: 300,
    durationDays: 14,
    idempotencyKey: "client-req-abc123",
  };
  const first = await app.inject({ method: "POST", url: "/seller/promotions", payload });
  const second = await app.inject({ method: "POST", url: "/seller/promotions", payload });

  assert.equal(first.statusCode, 201);
  assert.equal(second.statusCode, 200);
  const a = first.json() as { promotion: { id: string } };
  const b = second.json() as { promotion: { id: string }; replayed: boolean };
  assert.equal(a.promotion.id, b.promotion.id);
  assert.equal(b.replayed, true);
  assert.equal(state.promotions.size, 1);
  assert.equal(state.charges.length, 1, "replay must not double-charge");
});

test("POST /seller/promotions returns 402 when the payable balance cannot cover the fee", async () => {
  const state = seedState(); // no balance credited
  const app = await buildApp(state);

  const res = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 200, durationDays: 7 },
  });
  assert.equal(res.statusCode, 402);
  const body = res.json() as { code: string; availableMinor: number; requiredMinor: number };
  assert.equal(body.code, "INSUFFICIENT_BALANCE");
  assert.equal(body.availableMinor, 0);
  assert.equal(body.requiredMinor, 200);
  assert.equal(state.promotions.size, 0);
});

// ── Lifecycle ────────────────────────────────────────────────────────────────

test("pause / resume / end transitions are enforced and resume re-bills honestly", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  const created = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 200, durationDays: 7 },
  });
  const id = (created.json() as { promotion: { id: string } }).promotion.id;

  const paused = await app.inject({ method: "POST", url: `/seller/promotions/${id}/pause` });
  assert.equal(paused.statusCode, 200);
  assert.equal((paused.json() as { promotion: { status: string } }).promotion.status, "paused");

  // Same-day resume does not charge twice (charge row already claimed today).
  const resumed = await app.inject({ method: "POST", url: `/seller/promotions/${id}/resume` });
  assert.equal(resumed.statusCode, 200);
  const resumedBody = resumed.json() as { promotion: { status: string }; charge: { outcome: string } };
  assert.equal(resumedBody.promotion.status, "active");
  assert.equal(resumedBody.charge.outcome, "already_charged");
  assert.equal(state.charges.length, 1);

  const ended = await app.inject({ method: "POST", url: `/seller/promotions/${id}/end` });
  assert.equal((ended.json() as { promotion: { status: string } }).promotion.status, "ended");

  const resumeAfterEnd = await app.inject({ method: "POST", url: `/seller/promotions/${id}/resume` });
  assert.equal(resumeAfterEnd.statusCode, 409);
});

test("a second active promotion for the same listing is rejected", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 200, durationDays: 7 },
  });
  const dupe = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 300, durationDays: 7 },
  });
  assert.equal(dupe.statusCode, 409);
  assert.equal((dupe.json() as { code: string }).code, "PROMOTION_ALREADY_ACTIVE");
});

// ── Stats ────────────────────────────────────────────────────────────────────

test("GET /seller/promotions/:id/stats reports real posted spend and impressions", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  const created = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 400, durationDays: 7 },
  });
  const id = (created.json() as { promotion: { id: string } }).promotion.id;

  const res = await app.inject({ method: "GET", url: `/seller/promotions/${id}/stats` });
  assert.equal(res.statusCode, 200);
  const stats = (res.json() as { stats: Record<string, unknown> }).stats;
  assert.equal(stats.totalSpendMinor, 400);
  assert.equal(stats.chargedDays, 1);
  assert.equal(stats.chargedTodayMinor, 400);
  assert.equal(stats.impressions, 0);
  assert.equal(stats.clicks, 0);
});

// ── Promotion → sales attribution (Item 7) ──────────────────────────────────
// The stats endpoint reports attributed sales ONLY when an attributable
// order row exists — never an estimate, fail-closed null otherwise. The
// window rule (7 days from a sponsored click to order placement) and the
// settled-order convention are documented on projectPromotionAttribution.

interface AttributionFixture {
  promotionId: string;
  stats: { attribution: Record<string, unknown>; clicks: number };
}

async function statsWithAttribution(
  state: FakeState,
  clicks: Array<{ viewerId: string | null; createdAt?: Date }>,
  orders: Array<{
    id: string; listingId: string; buyerId: string;
    status: string; subtotalGbp: number; createdAt: Date;
  }>,
): Promise<AttributionFixture> {
  const app = await buildApp(state);
  const created = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 500, durationDays: 7 },
  });
  const promotionId = (created.json() as { promotion: { id: string } }).promotion.id;

  const now = Date.now();
  for (const c of clicks) {
    state.impressions.push({
      promotion_id: promotionId,
      listing_id: "lst_mine",
      viewer_id: c.viewerId,
      event_type: "click",
      surface: "tap_through",
      created_at: (c.createdAt ?? new Date(now - 60_000)).toISOString(),
    });
  }
  for (const o of orders) {
    state.orders.push({
      id: o.id,
      listing_id: o.listingId,
      buyer_id: o.buyerId,
      status: o.status,
      subtotal_gbp: String(o.subtotalGbp.toFixed(2)),
      created_at: o.createdAt.toISOString(),
    });
  }

  const res = await app.inject({ method: "GET", url: `/seller/promotions/${promotionId}/stats` });
  assert.equal(res.statusCode, 200);
  const stats = (res.json() as { stats: { attribution: Record<string, unknown>; clicks: number } }).stats;
  return { promotionId, stats };
}

const DAY = 86_400_000;

test("attribution: no clicks and no orders — the figure is null, never £0", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const { stats } = await statsWithAttribution(state, [], []);
  assert.equal(stats.attribution.attributedOrders, 0);
  assert.equal(stats.attribution.attributedSalesGbpMinor, null);
  assert.equal(stats.attribution.roas, null);
  // The basis label states the methodology — no causality beyond the window.
  assert.match(String(stats.attribution.basis), /7 days/);
  assert.match(String(stats.attribution.basis), /not a causal claim/);
});

test("attribution: a settled order within the window attributes its subtotal and drives ROAS", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const clickedAt = new Date(Date.now() - 2 * DAY);
  const { stats } = await statsWithAttribution(
    state,
    [{ viewerId: "usr_buyer_1", createdAt: clickedAt }],
    [
      {
        id: "ord_1", listingId: "lst_mine", buyerId: "usr_buyer_1",
        status: "paid", subtotalGbp: 45, createdAt: new Date(clickedAt.getTime() + DAY),
      },
    ],
  );
  assert.equal(stats.attribution.attributedOrders, 1);
  // £45.00 subtotal = 4500 minor; spend £5.00/day × 1 charged day.
  assert.equal(stats.attribution.attributedSalesGbpMinor, 4500);
  assert.equal(stats.attribution.roas, 9); // 4500 / 500
});

test("attribution: an order placed outside the 7-day window does not attribute", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const clickedAt = new Date(Date.now() - 10 * DAY);
  const { stats } = await statsWithAttribution(
    state,
    [{ viewerId: "usr_buyer_1", createdAt: clickedAt }],
    [
      {
        id: "ord_late", listingId: "lst_mine", buyerId: "usr_buyer_1",
        status: "paid", subtotalGbp: 45, createdAt: new Date(clickedAt.getTime() + 8 * DAY),
      },
    ],
  );
  assert.equal(stats.attribution.attributedOrders, 0);
  assert.equal(stats.attribution.attributedSalesGbpMinor, null);
});

test("attribution: an order placed before the click does not attribute", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const clickedAt = new Date(Date.now() - DAY);
  const { stats } = await statsWithAttribution(
    state,
    [{ viewerId: "usr_buyer_1", createdAt: clickedAt }],
    [
      {
        id: "ord_before", listingId: "lst_mine", buyerId: "usr_buyer_1",
        status: "paid", subtotalGbp: 45, createdAt: new Date(clickedAt.getTime() - DAY),
      },
    ],
  );
  assert.equal(stats.attribution.attributedOrders, 0);
});

test("attribution: unpaid and cancelled orders never attribute — settled means money committed", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const clickedAt = new Date(Date.now() - DAY);
  const { stats } = await statsWithAttribution(
    state,
    [{ viewerId: "usr_buyer_1", createdAt: clickedAt }],
    [
      {
        id: "ord_unpaid", listingId: "lst_mine", buyerId: "usr_buyer_1",
        status: "created", subtotalGbp: 45, createdAt: new Date(clickedAt.getTime() + 60_000),
      },
      {
        id: "ord_cancelled", listingId: "lst_mine", buyerId: "usr_buyer_1",
        status: "cancelled", subtotalGbp: 45, createdAt: new Date(clickedAt.getTime() + 120_000),
      },
    ],
  );
  assert.equal(stats.attribution.attributedOrders, 0);
  assert.equal(stats.attribution.attributedSalesGbpMinor, null);
});

test("attribution: an anonymous click carries no viewer identity and attributes nothing", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const clickedAt = new Date(Date.now() - DAY);
  const { stats } = await statsWithAttribution(
    state,
    [{ viewerId: null, createdAt: clickedAt }],
    [
      {
        id: "ord_anon", listingId: "lst_mine", buyerId: "usr_buyer_1",
        status: "paid", subtotalGbp: 45, createdAt: new Date(clickedAt.getTime() + 60_000),
      },
    ],
  );
  // The click was recorded (metric honesty) but NULL never matches — the
  // sale is not guessed into the numerator.
  assert.equal(stats.clicks, 1);
  assert.equal(stats.attribution.attributedOrders, 0);
});

test("attribution: another buyer's order, or another listing's order, does not attribute", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const clickedAt = new Date(Date.now() - DAY);
  const { stats } = await statsWithAttribution(
    state,
    [{ viewerId: "usr_buyer_1", createdAt: clickedAt }],
    [
      {
        id: "ord_other_buyer", listingId: "lst_mine", buyerId: "usr_buyer_2",
        status: "paid", subtotalGbp: 45, createdAt: new Date(clickedAt.getTime() + 60_000),
      },
      {
        id: "ord_other_listing", listingId: "lst_theirs", buyerId: "usr_buyer_1",
        status: "paid", subtotalGbp: 45, createdAt: new Date(clickedAt.getTime() + 60_000),
      },
    ],
  );
  assert.equal(stats.attribution.attributedOrders, 0);
});

test("attribution: one order counts once however many times its buyer clicked", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const clickedAt = new Date(Date.now() - DAY);
  const { stats } = await statsWithAttribution(
    state,
    [
      { viewerId: "usr_buyer_1", createdAt: clickedAt },
      { viewerId: "usr_buyer_1", createdAt: new Date(clickedAt.getTime() + 3600_000) },
      { viewerId: "usr_buyer_1", createdAt: new Date(clickedAt.getTime() + 7200_000) },
    ],
    [
      {
        id: "ord_once", listingId: "lst_mine", buyerId: "usr_buyer_1",
        status: "delivered", subtotalGbp: 30, createdAt: new Date(clickedAt.getTime() + 2 * DAY),
      },
    ],
  );
  assert.equal(stats.attribution.attributedOrders, 1);
  assert.equal(stats.attribution.attributedSalesGbpMinor, 3000);
});

test("attribution: ROAS is null without posted spend to divide by", async () => {
  // A promotion whose first-day charge has not posted (spend 0) with an
  // attributed order: the sales figure is real, the ratio is not computable.
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);
  const created = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 500, durationDays: 7 },
  });
  const promotionId = (created.json() as { promotion: { id: string } }).promotion.id;
  // Strip the day-1 charge so total spend is zero while the order exists.
  state.charges.length = 0;
  const clickedAt = new Date(Date.now() - DAY);
  state.impressions.push({
    promotion_id: promotionId, listing_id: "lst_mine",
    viewer_id: "usr_buyer_1", event_type: "click", surface: "tap_through",
    created_at: clickedAt.toISOString(),
  });
  state.orders.push({
    id: "ord_nospend", listing_id: "lst_mine", buyer_id: "usr_buyer_1",
    status: "paid", subtotal_gbp: "45.00",
    created_at: new Date(clickedAt.getTime() + DAY).toISOString(),
  });

  const res = await app.inject({ method: "GET", url: `/seller/promotions/${promotionId}/stats` });
  const stats = (res.json() as { stats: { attribution: Record<string, unknown>; totalSpendMinor: number } }).stats;
  assert.equal(stats.totalSpendMinor, 0);
  assert.equal(stats.attribution.attributedOrders, 1);
  assert.equal(stats.attribution.attributedSalesGbpMinor, 4500);
  assert.equal(stats.attribution.roas, null);
});

// ── Serving + blending ───────────────────────────────────────────────────────

test("fetchPromotedListingsForQuery serves only charged, active placements and records impressions", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  const created = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 200, durationDays: 7 },
  });
  const promotionId = (created.json() as { promotion: { id: string } }).promotion.id;
  await app.close();

  const db = fakeDb(state) as unknown as Pool;

  // A third-party viewer sees the charged placement…
  const forViewer = await fetchPromotedListingsForQuery(db, { viewerId: OTHER, limit: 4 });
  assert.equal(forViewer.length, 1);
  assert.equal(forViewer[0].listing.id, "lst_mine");
  assert.equal(forViewer[0].promotionId, promotionId);

  // …the seller never sees their own ad.
  const forSeller = await fetchPromotedListingsForQuery(db, { viewerId: ME, limit: 4 });
  assert.equal(forSeller.length, 0);

  // Impression facts land for stats reporting.
  await recordPromotionImpressions(
    db,
    forViewer.map((p) => ({ promotionId: p.promotionId, listingId: p.listing.id })),
    OTHER,
    "feed_home",
  );
  assert.equal(state.impressions.length, 1);
  assert.equal(state.impressions[0].surface, "feed_home");

  // Pause → stops serving immediately.
  state.promotions.get(promotionId)!.status = "paused";
  const afterPause = await fetchPromotedListingsForQuery(db, { viewerId: OTHER, limit: 4 });
  assert.equal(afterPause.length, 0);
});

test("blendPromotedIntoResults interleaves at the slot rate and never reorders organic items", () => {
  const organic = Array.from({ length: 14 }, (_, i) => ({ id: `o${i + 1}` }));
  const promoted = [{ id: "p1" }, { id: "p2" }, { id: "p3" }];

  const blended = blendPromotedIntoResults(organic, promoted, 6);

  // Organic order is preserved exactly (promoted items filtered out).
  const organicOut = blended.filter((i) => !(i as { promoted?: boolean }).promoted);
  assert.deepEqual(organicOut.map((i) => i.id), organic.map((i) => i.id));

  // One promoted slot after every 6 organic items: positions 6, 13, 20…
  const promotedIndexes = blended
    .map((i, idx) => ((i as { promoted?: boolean }).promoted ? idx : -1))
    .filter((idx) => idx >= 0);
  assert.deepEqual(promotedIndexes, [6, 13, blended.length - 1]);
  assert.equal(blended.length, organic.length + promoted.length);

  // Every promoted unit is stamped with server disclosure — and the stamp
  // reaches into envelope `data` payloads too.
  for (const idx of promotedIndexes) {
    const unit = blended[idx] as unknown as { promoted: boolean; disclosure: string };
    assert.equal(unit.promoted, true);
    assert.equal(unit.disclosure, "Sponsored");
  }

  const envelope = blendPromotedIntoResults(
    [{ id: "o1", data: { title: "a" } }],
    [{ id: "p1", data: { title: "b" } }],
    1,
  );
  assert.equal(
    (envelope[1] as unknown as { data: { promoted: boolean } }).data.promoted,
    true,
  );
});

test("blendPromotedIntoResults never pads a short or empty organic page with ads", () => {
  const isPromoted = (i: unknown) => (i as { promoted?: boolean }).promoted === true;

  // Zero-organic page → unchanged; it must never come back all-ads.
  assert.deepEqual(blendPromotedIntoResults([], [{ id: "p1" }, { id: "p2" }], 6), []);

  // Fewer organics than the slot rate → no slot boundary was reached, so no
  // sponsored tail is appended.
  const five = Array.from({ length: 5 }, (_, i) => ({ id: `o${i + 1}` }));
  const short = blendPromotedIntoResults(five, [{ id: "p1" }, { id: "p2" }], 6);
  assert.deepEqual(short.map((i) => i.id), five.map((i) => i.id));
  assert.equal(short.filter(isPromoted).length, 0);

  // Once a boundary is reached the slot fires and leftover units still trail.
  const seven = Array.from({ length: 7 }, (_, i) => ({ id: `o${i + 1}` }));
  const blended = blendPromotedIntoResults(seven, [{ id: "p1" }, { id: "p2" }], 6);
  assert.equal(blended.filter(isPromoted).length, 2);
  assert.equal(blended.length, 9);
});

// ── Unservable inventory: auto-pause, never billed ──────────────────────────

test("a promotion whose listing sold is auto-paused and never billed again", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  const created = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 200, durationDays: 7 },
  });
  const id = (created.json() as { promotion: { id: string } }).promotion.id;
  await app.close();

  // The listing sells mid-campaign; the next daily settle must not bill it.
  state.listings.get("lst_mine")!.status = "sold";
  state.promotions.get(id)!.spend_day = "2000-01-01";

  const db = fakeDb(state);
  await settlePromotionLifecycle(db as unknown as Pool);

  const promo = state.promotions.get(id)!;
  assert.equal(promo.status, "paused");
  assert.equal(promo.paused_reason, "listing_unservable");
  assert.equal(state.charges.length, 1, "no charge row claimed for an unservable day");
  assert.equal(sellerPayableBalanceMinor(state, ME), 9800, "balance untouched");

  // …and it cannot serve either (serving requires status='active').
  const served = await fetchPromotedListingsForQuery(db as unknown as Pool, {
    viewerId: OTHER,
    limit: 4,
  });
  assert.equal(served.length, 0);
});

test("a sold or risk_pending listing is auto-paused without billing", async () => {
  const state = seedState();
  state.listings.set("lst_mine2", {
    id: "lst_mine2", seller_id: ME, status: "active", title: "Second jacket",
  });
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  const created1 = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 200, durationDays: 7 },
  });
  const created2 = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine2", dailyBudgetMinor: 200, durationDays: 7 },
  });
  const id1 = (created1.json() as { promotion: { id: string } }).promotion.id;
  const id2 = (created2.json() as { promotion: { id: string } }).promotion.id;
  await app.close();

  // lst_mine: sold through checkout → status flips to 'sold' (the listings
  // lifecycle uses status, there is no sold_at column). lst_mine2: held.
  state.listings.get("lst_mine")!.status = "sold";
  state.listings.get("lst_mine2")!.status = "risk_pending";
  state.promotions.get(id1)!.spend_day = "2000-01-01";
  state.promotions.get(id2)!.spend_day = "2000-01-01";

  const db = fakeDb(state);
  await settlePromotionLifecycle(db as unknown as Pool);

  assert.equal(state.promotions.get(id1)!.status, "paused");
  assert.equal(state.promotions.get(id1)!.paused_reason, "listing_unservable");
  assert.equal(state.promotions.get(id2)!.status, "paused");
  assert.equal(state.promotions.get(id2)!.paused_reason, "listing_unservable");
  assert.equal(state.charges.length, 2, "only the two day-1 charges exist");
  assert.equal(sellerPayableBalanceMinor(state, ME), 9600);
});

test("a limited or suspended seller's promotion is auto-paused without billing", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  const created = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 200, durationDays: 7 },
  });
  const id = (created.json() as { promotion: { id: string } }).promotion.id;
  await app.close();
  const db = fakeDb(state);

  for (const reach of ["limited", "suspended"]) {
    state.users.set(ME, { id: ME, reach_state: reach });
    // Re-arm the promotion as if it were still active and due a charge.
    state.promotions.get(id)!.status = "active";
    state.promotions.get(id)!.paused_reason = null;
    state.promotions.get(id)!.spend_day = "2000-01-01";

    await settlePromotionLifecycle(db as unknown as Pool);

    assert.equal(state.promotions.get(id)!.status, "paused", `reach ${reach}`);
    assert.equal(state.promotions.get(id)!.paused_reason, "seller_restricted");
  }
  assert.equal(state.charges.length, 1, "only the day-1 charge exists");
  assert.equal(sellerPayableBalanceMinor(state, ME), 9800);
});

test("insufficient balance still flips to 'exhausted', distinct from auto-pause", async () => {
  const state = seedState();
  creditSeller(state, ME, 5); // exactly one £5 day
  const app = await buildApp(state);

  const created = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 500, durationDays: 7 },
  });
  const id = (created.json() as { promotion: { id: string } }).promotion.id;
  await app.close();
  assert.equal(sellerPayableBalanceMinor(state, ME), 0);

  // Simulate a later UTC day: the day-1 claim row is retired (the fake
  // models charge_day as the current day) and spend_day is moved back.
  state.charges = state.charges.filter((c) => c.promotion_id !== id);
  state.promotions.get(id)!.spend_day = "2000-01-01";
  const db = fakeDb(state);
  await settlePromotionLifecycle(db as unknown as Pool);

  const promo = state.promotions.get(id)!;
  assert.equal(promo.status, "exhausted");
  assert.equal(promo.paused_reason, null, "exhausted is not a pause");
  const failedCharge = state.charges.find(
    (c) => c.promotion_id === id && c.status === "insufficient_balance",
  );
  assert.ok(failedCharge, "the day is claimed as insufficient_balance");
});

test("an exhausted promotion resumes once the balance covers the fee (402 without)", async () => {
  const state = seedState();
  creditSeller(state, ME, 5);
  const app = await buildApp(state);

  const created = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 500, durationDays: 7 },
  });
  const id = (created.json() as { promotion: { id: string } }).promotion.id;

  // Drain → settle a later day → exhausted (the day-1 claim row is retired
  // so today's claim is attempted — the fake models charge_day as today).
  state.charges = state.charges.filter((c) => c.promotion_id !== id);
  state.promotions.get(id)!.spend_day = "2000-01-01";
  await settlePromotionLifecycle(fakeDb(state) as unknown as Pool);
  assert.equal(state.promotions.get(id)!.status, "exhausted");

  // Resume with no funds → 402, promotion stays exhausted.
  const broke = await app.inject({ method: "POST", url: `/seller/promotions/${id}/resume` });
  assert.equal(broke.statusCode, 402);
  assert.equal((broke.json() as { code: string }).code, "INSUFFICIENT_BALANCE");
  assert.equal(state.promotions.get(id)!.status, "exhausted");

  // Fund the wallet → resume succeeds and the promotion is active again.
  creditSeller(state, ME, 10);
  const resumed = await app.inject({ method: "POST", url: `/seller/promotions/${id}/resume` });
  assert.equal(resumed.statusCode, 200);
  const body = resumed.json() as { promotion: { status: string; pausedReason: string | null } };
  assert.equal(body.promotion.status, "active");
  assert.equal(body.promotion.pausedReason, null);
});

test("resuming a promotion whose listing went unservable re-pauses with 409", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  const created = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 200, durationDays: 7 },
  });
  const id = (created.json() as { promotion: { id: string } }).promotion.id;

  await app.inject({ method: "POST", url: `/seller/promotions/${id}/pause` });
  state.listings.get("lst_mine")!.status = "sold";

  const resumed = await app.inject({ method: "POST", url: `/seller/promotions/${id}/resume` });
  assert.equal(resumed.statusCode, 409);
  const body = resumed.json() as {
    code: string;
    promotion: { status: string; pausedReason: string | null };
  };
  assert.equal(body.code, "LISTING_UNSERVABLE");
  assert.equal(body.promotion.status, "paused");
  assert.equal(body.promotion.pausedReason, "listing_unservable");
});

// ── Cross-promotion balance serialization ───────────────────────────────────

test("the payable account is row-locked FOR UPDATE before the balance read", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const db = fakeDb(state);
  const app = await buildApp(state, db);

  await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 200, durationDays: 7 },
  });

  const texts = db.calls.map((c) => c.text);
  const lockIdx = texts.findIndex(
    (t) => t.includes("FROM ledger_accounts") && t.includes("FOR UPDATE"),
  );
  // The create route also reads the balance (pre-insert check), so assert a
  // balance read happens AFTER the lock inside the charge transaction.
  const balanceAfterLock = texts.findIndex(
    (t, i) =>
      i > lockIdx &&
      t.includes("ledger_entries") &&
      t.includes("seller_payable") &&
      t.includes("SUM("),
  );
  assert.ok(lockIdx >= 0, "charge must lock the seller_payable account row");
  assert.ok(balanceAfterLock > lockIdx, "balance read must follow the account lock");
});

test("two promotions of one seller can never overdraw the payable balance", async () => {
  const state = seedState();
  state.listings.set("lst_mine2", {
    id: "lst_mine2", seller_id: ME, status: "active", title: "Second jacket",
  });
  creditSeller(state, ME, 10);
  const app = await buildApp(state);

  const c1 = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 500, durationDays: 7 },
  });
  const c2 = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine2", dailyBudgetMinor: 500, durationDays: 7 },
  });
  const id1 = (c1.json() as { promotion: { id: string } }).promotion.id;
  const id2 = (c2.json() as { promotion: { id: string } }).promotion.id;
  await app.close();
  assert.equal(sellerPayableBalanceMinor(state, ME), 0);

  // Both come due on the same later day with funds for exactly one fee
  // (day-1 claim rows are retired — the fake models charge_day as today).
  state.charges = state.charges.filter(
    (c) => c.promotion_id !== id1 && c.promotion_id !== id2,
  );
  state.promotions.get(id1)!.spend_day = "2000-01-01";
  state.promotions.get(id2)!.spend_day = "2000-01-01";
  creditSeller(state, ME, 5);

  const db = fakeDb(state) as unknown as Pool;
  const first = await chargePromotionForToday(db, id1);
  const second = await chargePromotionForToday(db, id2);

  assert.equal(first, "charged");
  assert.equal(second, "insufficient_balance");
  assert.equal(state.promotions.get(id2)!.status, "exhausted");
  assert.equal(
    sellerPayableBalanceMinor(state, ME),
    0,
    "the account is never driven negative",
  );
});

// ── Explicit buyer filters apply to sponsored units ─────────────────────────

test("fetchPromotedListingsForQuery honours the buyer's explicit filter set", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  // lst_mine: £45.00, brand Levi's, condition 'good', size null, no grade.
  await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 200, durationDays: 7 },
  });
  await app.close();
  const db = fakeDb(state) as unknown as Pool & ReturnType<typeof fakeDb>;

  const fetch = (filters: FetchPromotedOptions["filters"]) =>
    fetchPromotedListingsForQuery(db, { viewerId: OTHER, limit: 4, filters });

  assert.equal((await fetch(undefined)).length, 1, "unfiltered context serves the placement");

  assert.equal((await fetch({ priceMax: 10 })).length, 0, "priceMax excludes the £45 unit");
  assert.equal((await fetch({ priceMin: 10, priceMax: 100 })).length, 1);
  assert.equal((await fetch({ condition: "new" })).length, 0);
  assert.equal((await fetch({ condition: "good" })).length, 1);
  assert.equal((await fetch({ brands: ["Nike"] })).length, 0);
  assert.equal((await fetch({ brands: ["Levi's", "Nike"] })).length, 1);
  assert.equal((await fetch({ sizes: ["M"] })).length, 0, "listing has no size");
  assert.equal((await fetch({ size: "M" })).length, 0);
  assert.equal((await fetch({ sustainableOnly: true })).length, 0, "no sustainability grade");

  state.listings.get("lst_mine")!.sustainability_grade = "A";
  assert.equal((await fetch({ sustainableOnly: true })).length, 1);

  // The serving SQL itself carries the clauses (params, not literals).
  const withPriceBound = db.calls.find(
    (c) => c.text.includes("FROM listing_promotions p") && c.text.includes("l.price_gbp <="),
  );
  assert.ok(withPriceBound, "serving query should carry the price bound");
  assert.ok(
    db.calls.some(
      (c) => c.text.includes("FROM listing_promotions p") && /l\.brand = ANY\(\$\d+\)/.test(c.text),
    ),
    "serving query should carry the brands[] clause",
  );
});


// ── Click recording ──────────────────────────────────────────────────────────
// The Sponsored-unit tap path: POST /promotions/:id/click writes a 'click'
// event the stats aggregate already counts, and dedupes per viewer so a
// double-tap can't inflate the metric.

test("POST /promotions/:id/click records a click, deduped per viewer", async () => {
  const state = seedState();
  state.promotions.set("pr_1", {
    id: "pr_1", listing_id: "lst_mine", seller_id: OTHER,
    daily_budget_minor: 500, daily_spend_minor: 0,
    spend_day: TODAY, status: "active", paused_reason: null,
    starts_at: TODAY, ends_at: "2999-01-01",
    created_at: TODAY, idempotency_key: "k1",
  });
  const app = await buildApp(state);

  const res = await app.inject({ method: "POST", url: "/promotions/pr_1/click" });
  assert.equal(res.statusCode, 200);
  const clicks = state.impressions.filter(
    (i) => i.event_type === "click" && i.promotion_id === "pr_1",
  );
  assert.equal(clicks.length, 1);
  assert.equal(clicks[0]!.viewer_id, ME);
  assert.equal(clicks[0]!.listing_id, "lst_mine");

  // Same viewer again → deduped.
  const res2 = await app.inject({ method: "POST", url: "/promotions/pr_1/click" });
  assert.equal(res2.statusCode, 200);
  assert.equal(
    state.impressions.filter((i) => i.event_type === "click" && i.promotion_id === "pr_1").length,
    1,
    "repeat click from the same viewer must not inflate the stat",
  );
});

test("POST /promotions/:id/click 404s on an unknown promotion", async () => {
  const app = await buildApp(seedState());
  const res = await app.inject({ method: "POST", url: "/promotions/pr_nope/click" });
  assert.equal(res.statusCode, 404);
});

// ── Boost shop (migration 350) ───────────────────────────────────────────────
// Whole-shop promotion scope. The billing model is unchanged — each enrolled
// listing is its own open-ended promotion row at the boost's per-listing
// daily budget, so a boosted day's cost is budget × boosted listings.

test("POST /seller/shop-boost enrols every live listing and bills day 1 per listing", async () => {
  const state = seedState();
  state.listings.set("lst_mine2", {
    id: "lst_mine2", seller_id: ME, status: "active", title: "Second jacket",
  });
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  const res = await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 200 },
  });
  assert.equal(res.statusCode, 201);
  const body = res.json() as {
    shopBoost: Record<string, unknown>;
    enrolment: { enrolled: number; chargedToday: number };
  };

  // lst_mine + lst_mine2 enrol; lst_sold (unservable) and lst_theirs
  // (another seller's) do not.
  assert.equal(body.enrolment.enrolled, 2);
  assert.equal(body.enrolment.chargedToday, 2);
  assert.equal(body.shopBoost.boostedListings, 2);
  assert.equal(body.shopBoost.perListingDailyBudgetMinor, 200);
  // Honest rollup: committed per-day = budget × boosted listings.
  assert.equal(body.shopBoost.dailyTotalMinor, 400);
  assert.equal(body.shopBoost.chargedTodayMinor, 400);

  // Two real debits posted — £2 × 2 listings, ledger-backed.
  assert.equal(state.charges.filter((c) => c.status === "charged").length, 2);
  assert.equal(sellerPayableBalanceMinor(state, ME), 9600);

  // Enrolments are open-ended and carry the boost provenance.
  for (const p of state.promotions.values()) {
    assert.equal(p.ends_at, null);
    assert.equal(p.shop_boost_id, body.shopBoost.id);
  }
});

test("GET /seller/shop-boost reports the honest rollup, or null when off", async () => {
  const state = seedState();
  const app = await buildApp(state);

  const off = await app.inject({ method: "GET", url: "/seller/shop-boost" });
  assert.equal((off.json() as { shopBoost: unknown }).shopBoost, null);

  creditSeller(state, ME, 100);
  await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 300 },
  });

  const on = await app.inject({ method: "GET", url: "/seller/shop-boost" });
  const boost = (on.json() as { shopBoost: Record<string, unknown> }).shopBoost;
  assert.equal(boost.status, "active");
  assert.equal(boost.boostedListings, 1);
  assert.equal(boost.dailyTotalMinor, 300);
  assert.equal(boost.totalSpendMinor, 300, "day-1 charge already posted");
});

test("a listing activated while Boost shop is on is auto-enrolled by the sweep", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);
  await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 200 },
  });
  await app.close();

  // A new listing goes live (any create path — the sweep in
  // settlePromotionLifecycle enrols it durably).
  state.listings.set("lst_new", {
    id: "lst_new", seller_id: ME, status: "active", title: "Fresh drop",
  });
  const db = fakeDb(state);
  await settlePromotionLifecycle(db as unknown as Pool);

  const enrolment = [...state.promotions.values()].find(
    (p) => p.listing_id === "lst_new",
  );
  assert.ok(enrolment, "new live listing must be enrolled");
  assert.equal(enrolment!.status, "active");
  assert.equal(enrolment!.ends_at, null);
  assert.equal(enrolment!.daily_budget_minor, 200);
  assert.equal(
    state.charges.filter((c) => c.promotion_id === enrolment!.id && c.status === "charged").length,
    1,
    "day-1 fee posts on enrolment",
  );

  // …and it actually serves as a Sponsored unit to other viewers.
  const served = await fetchPromotedListingsForQuery(db as unknown as Pool, {
    viewerId: OTHER,
    limit: 4,
  });
  assert.ok(served.some((p) => p.listing.id === "lst_new"));
});

test("ending Boost shop ends every enrolment; a listing opted out stays out", async () => {
  const state = seedState();
  state.listings.set("lst_mine2", {
    id: "lst_mine2", seller_id: ME, status: "active", title: "Second jacket",
  });
  creditSeller(state, ME, 100);
  const app = await buildApp(state);
  await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 200 },
  });

  // Seller pulls one listing out of the boost — the sweep must respect it.
  const optedOut = [...state.promotions.values()].find(
    (p) => p.listing_id === "lst_mine",
  )!;
  await app.inject({ method: "POST", url: `/seller/promotions/${optedOut.id}/end` });

  const db = fakeDb(state);
  await settlePromotionLifecycle(db as unknown as Pool);
  assert.equal(
    [...state.promotions.values()].filter(
      (p) => p.listing_id === "lst_mine" && p.status === "active",
    ).length,
    0,
    "a listing the seller ended must not be silently re-enrolled",
  );

  // Turn the boost off → every remaining enrolment ends, billing stops.
  const ended = await app.inject({ method: "POST", url: "/seller/shop-boost/end" });
  assert.equal(ended.statusCode, 200);
  const endBody = ended.json() as { endedListings: number; shopBoost: { status: string } };
  assert.equal(endBody.shopBoost.status, "ended");
  assert.equal(endBody.endedListings, 1, "only lst_mine2 was still enrolled");
  for (const p of state.promotions.values()) {
    assert.equal(p.status, "ended");
  }

  const after = await app.inject({ method: "GET", url: "/seller/shop-boost" });
  assert.equal((after.json() as { shopBoost: unknown }).shopBoost, null);
});

test("Boost shop gates: insufficient balance, duplicate enable, end when off", async () => {
  const state = seedState();
  const app = await buildApp(state);

  // No balance → 402, nothing created.
  const broke = await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 200 },
  });
  assert.equal(broke.statusCode, 402);
  assert.equal(state.shopBoosts.size, 0);

  // End while off → 404.
  const endOff = await app.inject({ method: "POST", url: "/seller/shop-boost/end" });
  assert.equal(endOff.statusCode, 404);

  // Enable → second enable is a 409, not a second boost.
  creditSeller(state, ME, 100);
  const first = await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 200 },
  });
  assert.equal(first.statusCode, 201);
  const second = await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 500 },
  });
  assert.equal(second.statusCode, 409);
  assert.equal((second.json() as { code: string }).code, "SHOP_BOOST_ALREADY_ACTIVE");
  assert.equal(
    [...state.shopBoosts.values()].filter((b) => b.status === "active").length,
    1,
  );
});

// ── Repair coverage: final-review M2 / M3 / M5 ──────────────────────────────

test("resume returns 409 (not 500) when a boost enrolment took the listing's active slot", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  const created = await app.inject({
    method: "POST",
    url: "/seller/promotions",
    payload: { listingId: "lst_mine", dailyBudgetMinor: 200, durationDays: 7 },
  });
  const id = (created.json() as { promotion: { id: string } }).promotion.id;
  await app.inject({ method: "POST", url: `/seller/promotions/${id}/pause` });

  // Boost enrolment claims the listing's active slot while the standalone
  // promotion is paused — resuming it must report the conflict, not 500.
  await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 200 },
  });

  const resumed = await app.inject({ method: "POST", url: `/seller/promotions/${id}/resume` });
  assert.equal(resumed.statusCode, 409);
  const body = resumed.json() as { code: string; ok: boolean };
  assert.equal(body.code, "PROMOTION_ALREADY_ACTIVE");
  assert.equal(state.promotions.get(id)!.status, "paused", "the losing resume leaves the row paused");
});

test("ending and re-enabling Boost shop the same UTC day never rebills a listing", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);

  await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 200 },
  });
  assert.equal(
    state.charges.filter((c) => c.status === "charged").length,
    1,
    "day-1 fee posted once",
  );
  const balanceAfterFirst = sellerPayableBalanceMinor(state, ME);

  await app.inject({ method: "POST", url: "/seller/shop-boost/end" });
  const re = await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 200 },
  });
  assert.equal(re.statusCode, 201);
  const body = re.json() as {
    enrolment: { enrolled: number; chargedToday: number; coveredToday?: number };
  };
  assert.equal(body.enrolment.enrolled, 1, "a fresh boost re-enrols the listing");
  assert.equal(body.enrolment.chargedToday ?? 0, 0);
  assert.equal(body.enrolment.coveredToday, 1, "the rebill is reported as covered, not charged");
  assert.equal(
    state.charges.filter((c) => c.status === "charged").length,
    1,
    "same-day coverage is billed once across promotions",
  );
  assert.equal(
    sellerPayableBalanceMinor(state, ME),
    balanceAfterFirst,
    "the seller's balance is not debited twice",
  );

  // The new enrolment is active but its day is marked settled at £0 — it
  // does not serve until tomorrow's fee actually posts.
  const enrolment = [...state.promotions.values()].find(
    (p) => p.listing_id === "lst_mine" && p.status === "active",
  );
  assert.ok(enrolment);
  assert.equal(enrolment!.spend_day, TODAY);
  assert.equal(enrolment!.daily_spend_minor, 0);

  const db = fakeDb(state);
  const served = await fetchPromotedListingsForQuery(db as unknown as Pool, {
    viewerId: OTHER,
    limit: 4,
  });
  assert.equal(served.length, 0, "no unbilled serving for a covered day");
});

test("a concurrent enroller's active-slot claim is absorbed by ON CONFLICT, not raised", async () => {
  const state = seedState();
  creditSeller(state, ME, 100);
  const app = await buildApp(state);
  await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 200 },
  });
  await app.close();
  const db = fakeDb(state);

  // A listing goes live; simulate a second enroller claiming its active
  // slot between this statement's NOT EXISTS check and the INSERT — the
  // loser must skip the row, not propagate a 23505 to the settle/sweep or
  // the create-hook fast path.
  state.listings.set("lst_new", {
    id: "lst_new", seller_id: ME, status: "active", title: "Fresh drop",
  });
  state.enrolRaceListingId = "lst_new";

  await settlePromotionLifecycle(db as unknown as Pool);
  assert.equal(
    [...state.promotions.values()].filter((p) => p.listing_id === "lst_new").length,
    0,
    "the losing enroller skips the row instead of erroring",
  );

  const sweepCall = db.calls.find(
    (c) =>
      c.text.includes("INSERT INTO listing_promotions") &&
      c.text.includes("FROM shop_boosts") &&
      !c.text.includes("sb.seller_id = $1"),
  );
  assert.ok(
    sweepCall?.text.includes("ON CONFLICT DO NOTHING"),
    "the sweep insert carries the durable race absorber",
  );

  // The single-listing fast path absorbs the same race and reports no row.
  const enrolId = await enrolListingInActiveShopBoost(
    db as unknown as Pool,
    ME,
    "lst_new",
  );
  assert.equal(enrolId, null);
});

test("GET /seller/shop-boost enrolments[] — per-listing fields, owner-scope, cap, spend order", async () => {
  const state = seedState();
  state.listings.set("lst_mine2", {
    id: "lst_mine2", seller_id: ME, status: "active",
    title: "Second jacket", image_url: "https://cdn.example.com/lst2.jpg",
  });
  // Another seller's live boost + enrolment must never leak into this
  // payload — the read is scoped to the caller's own boost row.
  state.shopBoosts.set("sboost_theirs", {
    id: "sboost_theirs", seller_id: OTHER,
    per_listing_daily_budget_minor: 500, status: "active",
    created_at: new Date().toISOString(), ended_at: null,
  });
  state.promotions.set("prm_theirs", {
    id: "prm_theirs", listing_id: "lst_theirs", seller_id: OTHER,
    daily_budget_minor: 500, daily_spend_minor: 0, spend_day: null,
    status: "active", paused_reason: null, starts_at: new Date().toISOString(),
    ends_at: null, created_at: new Date().toISOString(),
    idempotency_key: null, shop_boost_id: "sboost_theirs",
  });
  creditSeller(state, ME, 100);
  const db = fakeDb(state);
  const app = await buildApp(state, db);
  await app.inject({
    method: "POST",
    url: "/seller/shop-boost",
    payload: { perListingDailyBudgetMinor: 200 },
  });

  // lst_mine2 has a prior-day charge on top of today's — it must sort
  // ahead of lst_mine in the spend-desc rollup.
  const promo2 = [...state.promotions.values()].find(
    (p) => p.listing_id === "lst_mine2",
  )!;
  state.charges.push({
    id: "ch_prior", promotion_id: promo2.id, seller_id: ME,
    listing_id: "lst_mine2", charge_day: "2026-01-01",
    amount_minor: 1000, status: "charged", ledger_source_id: null,
  });

  const res = await app.inject({ method: "GET", url: "/seller/shop-boost" });
  const boost = (
    res.json() as { shopBoost: { enrolments: Array<Record<string, unknown>> } }
  ).shopBoost;

  assert.ok(Array.isArray(boost.enrolments), "payload carries enrolments[]");
  assert.ok(boost.enrolments.length <= 500, "bounded at 500 rows");
  assert.equal(boost.enrolments.length, 2);
  assert.deepEqual(
    boost.enrolments.map((e) => e.listingId).sort(),
    ["lst_mine", "lst_mine2"],
    "owner-scoped — only this seller's boost enrolments",
  );

  // Field contract: listingId/title/thumb/dailyBudgetMinor/spendTodayMinor/
  // totalSpendMinor/status on every row.
  for (const e of boost.enrolments) {
    assert.equal(typeof e.listingId, "string");
    assert.equal(typeof e.title, "string");
    assert.equal(e.dailyBudgetMinor, 200);
    assert.equal(e.spendTodayMinor, 200, "today's posted fee per enrolment");
    assert.equal(typeof e.totalSpendMinor, "number");
    assert.equal(e.status, "active");
  }
  const first = boost.enrolments[0];
  assert.equal(first.listingId, "lst_mine2", "top spender leads the rollup");
  assert.equal(first.totalSpendMinor, 1200);
  const mine = boost.enrolments.find((e) => e.listingId === "lst_mine")!;
  assert.equal(mine.title, "Vintage denim jacket");
  assert.equal(mine.thumb, "https://cdn.example.com/lst.jpg");

  // The bound + ordering live in the query itself, not in memory.
  const enrolQuery = db.calls.find(
    (c) => c.text.includes("p.shop_boost_id = $1") && c.text.includes("LIMIT 500"),
  );
  assert.ok(enrolQuery, "the enrolments read is capped in SQL");
  assert.match(enrolQuery!.text, /ORDER BY[\s\S]+DESC,\s*p\.id/, "spend desc, id tiebreak");

  // A row the seller ended leaves the live rollup — it is boost history,
  // not a currently-boosted listing, and the sweep never re-enrols it.
  const promo1 = [...state.promotions.values()].find(
    (p) => p.listing_id === "lst_mine",
  )!;
  await app.inject({ method: "POST", url: `/seller/promotions/${promo1.id}/end` });
  const after = await app.inject({ method: "GET", url: "/seller/shop-boost" });
  const afterBoost = (
    after.json() as { shopBoost: { enrolments: Array<Record<string, unknown>> } }
  ).shopBoost;
  assert.deepEqual(
    afterBoost.enrolments.map((e) => e.listingId),
    ["lst_mine2"],
    "ended enrolments stay out of the live list",
  );
});
