-- 435 down: drop the status-transition trigger and function.
DROP TRIGGER IF EXISTS orders_status_transition_trigger ON orders;
DROP FUNCTION IF EXISTS record_order_status_transition();