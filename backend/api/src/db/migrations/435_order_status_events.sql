-- 435_order_status_events.sql
--
-- Order status transition events — Robinhood's prev_order_state /
-- current_order_state grammar (OBSERVED via REA: OrderState.kt, the
-- `prev_order_state` field beside `current_order_state` — transitions are
-- recorded, not just the current state).
--
-- ThryftVerse's order_events already carries the SEMANTIC events
-- (order.created / order.paid / order.cancelled / order.completed), but the
-- lifecycle steps themselves were invisible: the carrier webhook moves an
-- order to shipped / delivered / delivery_failed without writing any audit
-- row, so the trail could not answer "when did this ship?" — the first
-- question a dispute asks.
--
-- Why a trigger and not explicit INSERTs at each transition site:
--   * created → paid → shipped → delivered → cancelled is reached from
--     several paths (the seller ship route, the carrier webhook, the
--     delivery-failed recovery, reservation-expiry cancels, admin actions),
--     and any future one would have to remember the write. Migration 430
--     made the same argument for coupon release: the lifecycle write belongs
--     to the order's lifecycle, not to any single caller — one trigger is the
--     only guarantee that no path forgets.
--   * It fires INSIDE the same transaction as the status UPDATE, so the
--     audit row is atomic with the transition (the migration 076 discipline).
--   * The IS DISTINCT FROM guard means a no-op rewrite (an UPDATE re-stamping
--     the same status) records nothing — only genuine transitions earn a row.
--   * deduplication_key stays NULL: the partial unique index does not apply,
--     so a legitimate A→B→…→A→B cycle records BOTH transitions instead of
--     silently dropping the second one.
--
-- The semantic events keep their meaning; this adds the generic transition
-- record beside them. Consumers that need the exact lifecycle read
-- metadata.from / metadata.to.
CREATE OR REPLACE FUNCTION record_order_status_transition()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO order_events (order_id, event_type, actor_id, source, deduplication_key, metadata)
    VALUES (
      NEW.id,
      'order.status_changed',
      NULL,
      'status_trigger',
      NULL,
      jsonb_build_object('from', OLD.status, 'to', NEW.status)
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS orders_status_transition_trigger ON orders;
CREATE TRIGGER orders_status_transition_trigger
  AFTER UPDATE OF status ON orders
  FOR EACH ROW
  EXECUTE FUNCTION record_order_status_transition();