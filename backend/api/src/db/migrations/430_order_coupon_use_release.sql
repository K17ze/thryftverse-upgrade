-- 430_order_coupon_use_release.sql
--
-- Coupon use release on unpaid cancellation — the accounting half of the
-- coupon feature (migrations 428/429). A coupon's use is counted INSIDE the
-- order-create transaction (guarded atomic increment); without a matching
-- release, every cancelled unpaid order would keep its counted use forever —
-- and a buyer could exhaust a capped coupon by repeatedly creating and
-- cancelling orders, burning the seller's marketing slots with no sale.
--
-- Why a trigger:
--   * created → cancelled is reached from several paths (the buyer cancel
--     route, the reservation-expiry sweep, the lazy expiry cancel on the
--     re-bind/pay paths, stale-order cancellation) and any future one. The
--     use-release belongs to the order's lifecycle, not to any single
--     caller — one trigger is the only guarantee that no path forgets it.
--   * It fires INSIDE the cancelling transaction, so the release is atomic
--     with the status change (the same discipline migration 076 applies to
--     the lifecycle timestamps).
--   * GREATEST(0, …) keeps the counter honest even if a row was touched by
--     hand — it can never go negative.
--
-- Scope, deliberately narrow:
--   * OLD.status = 'created' AND NEW.status = 'cancelled' — the UNPAID churn
--     vector only. A paid order cannot be cancelled at all (the cancel route
--     answers 409 and points at the refund workflow); a sale that happened
--     consumed the coupon legitimately, and a refund is a separate money
--     event that reverses the ledger, not the coupon's marketing use.
--   * OLD.coupon_id IS NOT NULL — coupon-less orders are a no-op, so every
--     pre-coupon cancellation is byte-identical to today's behaviour.

CREATE OR REPLACE FUNCTION release_coupon_use_on_cancel()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status = 'created'
     AND NEW.status = 'cancelled'
     AND OLD.coupon_id IS NOT NULL THEN
    UPDATE seller_coupons
       SET uses_count = GREATEST(0, uses_count - 1),
           updated_at = NOW()
     WHERE id = OLD.coupon_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS orders_coupon_release_on_cancel_trigger ON orders;
CREATE TRIGGER orders_coupon_release_on_cancel_trigger
  BEFORE UPDATE OF status ON orders
  FOR EACH ROW
  EXECUTE FUNCTION release_coupon_use_on_cancel();